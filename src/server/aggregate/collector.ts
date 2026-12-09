import "server-only";
// Aggregate collector (Phase 2.6). Each scheduler tick walks the challenger, grandmaster and master ladders
// (solo queue), queues their recent games and stores the new ones anonymously.
// - Resumable: the queue and the discovery cursor live in the database.
// - Budgeted: at most dailyRequestBudget Riot requests per UTC day; a tick stops when it is spent.
// - Yields to team syncs: does nothing while a sync is queued or running.
// - Stops like the scheduler on 401/403 (shared auth-block flag).
// - A team match already stored is derived from the database, never fetched again.
// Every Riot call goes through src/games/lol/riot/client.ts.

import { db } from "@/server/db";
import { analysisConfig } from "@/core/config";
import { utcDay } from "@/server/auth/limits";
import { getApexLeague, getMatch, getMatchIds, getTimeline, hasApiKey, RiotAuthError, RiotNotFoundError, type ApexTier } from "@/games/lol/riot/client";
import { isRiotAuthBlocked, markRiotAuthBlocked } from "@/server/sync";
import { fromRiot } from "@/games/lol/aggregateMapping";
import { isRemake, normaliseRole } from "@/games/lol/mapping";
import { GAME_ID, platformFromMatchId } from "@/games/lol/ingest";
import { storeAggregateGame } from "./store";
import { loadStoredGame } from "./stored";

const SOLO_QUEUE = 420;
const TIERS: ApexTier[] = ["CHALLENGER", "GRANDMASTER", "MASTER"];

export type AggregateTick = "off" | "no-key" | "auth-blocked" | "paused" | "yielded" | "budget" | "ran";

class BudgetExhausted extends Error {}
interface Run {
  remaining: number;
  used: number;
}
type Cursor = Record<string, { tier: ApexTier; index: number }>;

/** Every Riot call of the collector goes through here, so the daily budget covers all of them. */
async function riot<T>(run: Run, call: () => Promise<T>): Promise<T> {
  if (run.remaining <= 0) throw new BudgetExhausted("daily request budget used");
  run.remaining--;
  run.used++;
  return call();
}

function parseCursor(json: string): Cursor {
  try {
    const v = JSON.parse(json) as unknown;
    return typeof v === "object" && v !== null ? (v as Cursor) : {};
  } catch {
    return {};
  }
}

export async function loadCollectorState() {
  return db.aggregateCollector.upsert({ where: { id: "singleton" }, update: {}, create: { id: "singleton" } });
}

/** One collector pass. Safe to call from every scheduler tick: it returns at once when there is nothing to do. */
export async function runAggregateTick(now = new Date()): Promise<AggregateTick> {
  const cfg = analysisConfig.aggregate;
  if (!cfg.enabled) return "off";
  if (!hasApiKey()) return "no-key";
  if (isRiotAuthBlocked()) return "auth-blocked";
  const state = await loadCollectorState();
  if (state.paused) return "paused";
  const busy = await db.syncJob.count({ where: { status: { in: ["queued", "running"] } } });
  if (busy > 0) return "yielded";

  const today = utcDay(now);
  const usedToday = state.dayKey === today ? state.requestsToday : 0;
  const run: Run = { remaining: cfg.dailyRequestBudget - usedToday, used: 0 };
  if (run.remaining <= 0) return "budget";

  let cursor = parseCursor(state.cursorJson);
  let result: AggregateTick = "ran";
  let lastError: string | null = null;
  try {
    for (const platform of cfg.platforms) {
      if (run.remaining <= 0) break;
      cursor = await discover(platform, cursor, run);
    }
    await processQueue(run);
  } catch (e) {
    if (e instanceof RiotAuthError) {
      markRiotAuthBlocked();
      lastError = "RIOT_AUTH";
      result = "auth-blocked";
    } else if (!(e instanceof BudgetExhausted)) {
      lastError = (e as Error).message.slice(0, 300);
      console.error("[aggregate] tick failed:", lastError);
    }
  } finally {
    await db.aggregateCollector.update({
      where: { id: "singleton" },
      data: {
        dayKey: today,
        requestsToday: usedToday + run.used,
        cursorJson: JSON.stringify(cursor),
        lastRunAt: now,
        lastError,
      },
    });
  }
  return result;
}

/** Reads recent solo-queue ids of the next few ladder players and queues the ones not stored yet. */
async function discover(platform: string, cursor: Cursor, run: Run): Promise<Cursor> {
  const cfg = analysisConfig.aggregate;
  const queued = await db.aggregateQueue.count({ where: { platform } });
  if (queued >= cfg.matchesPerTick * 3) return cursor; // enough waiting for now
  let pos = cursor[platform] ?? { tier: TIERS[0], index: 0 };
  const league = await riot(run, () => getApexLeague(platform, pos.tier));
  const puuids = league.entries.map((e) => e.puuid).filter((p): p is string => Boolean(p));
  if (pos.index >= puuids.length) {
    // This ladder is done: next tier, starting from the top again after the last one.
    const next = TIERS[(TIERS.indexOf(pos.tier) + 1) % TIERS.length];
    return { ...cursor, [platform]: { tier: next, index: 0 } };
  }
  const slice = puuids.slice(pos.index, pos.index + cfg.playersPerTick);
  const ids: { matchId: string; tier: string }[] = [];
  let consumed = 0;
  for (const puuid of slice) {
    if (run.remaining <= 0) break;
    try {
      const list = await riot(run, () => getMatchIds(platform, puuid, { count: cfg.matchIdsPerPlayer, queue: SOLO_QUEUE }));
      for (const id of list) ids.push({ matchId: id, tier: pos.tier });
    } catch (e) {
      if (!(e instanceof RiotNotFoundError)) throw e;
    }
    consumed++;
  }
  pos = { tier: pos.tier, index: pos.index + consumed };

  const unique = [...new Map(ids.map((i) => [i.matchId, i])).values()];
  const [stored, waiting] = await Promise.all([
    db.aggregateMatch.findMany({ where: { externalId: { in: unique.map((i) => i.matchId) } }, select: { externalId: true } }),
    db.aggregateQueue.findMany({ where: { matchId: { in: unique.map((i) => i.matchId) } }, select: { matchId: true } }),
  ]);
  const skip = new Set([...stored.map((s) => s.externalId), ...waiting.map((w) => w.matchId)]);
  const fresh = unique.filter((i) => !skip.has(i.matchId));
  if (fresh.length) {
    await db.aggregateQueue.createMany({ data: fresh.map((i) => ({ matchId: i.matchId, platform, tier: i.tier })) });
  }
  return { ...cursor, [platform]: pos };
}

/** Works through the queue oldest first. Team matches are derived from the database; the rest are fetched. */
async function processQueue(run: Run): Promise<number> {
  const rows = await db.aggregateQueue.findMany({ orderBy: { addedAt: "asc" }, take: analysisConfig.aggregate.matchesPerTick });
  let done = 0;
  for (const row of rows) {
    const id = row.matchId;
    const alreadyAggregated = await db.aggregateMatch.findUnique({ where: { externalId: id }, select: { id: true } });
    if (alreadyAggregated) {
      await db.aggregateQueue.delete({ where: { matchId: id } });
      continue;
    }
    const team = await db.match.findUnique({
      where: { gameId_externalId: { gameId: GAME_ID, externalId: id } },
      select: { id: true, isRemake: true, queueId: true },
    });
    if (team) {
      if (!team.isRemake && team.queueId === SOLO_QUEUE) {
        const game = await loadStoredGame(team.id);
        if (game) await storeAggregateGame(game, { externalId: id, platform: row.platform, tier: row.tier, queueId: SOLO_QUEUE }, "team");
      }
      await db.aggregateQueue.delete({ where: { matchId: id } });
      done++;
      continue;
    }
    // A fetched game needs its timeline too, so both calls must fit in the budget or the row waits.
    if (run.remaining < 2) break;
    const platform = platformFromMatchId(id, row.platform);
    let dto;
    try {
      dto = await riot(run, () => getMatch(platform, id));
    } catch (e) {
      if (e instanceof RiotNotFoundError) {
        await db.aggregateQueue.delete({ where: { matchId: id } });
        continue;
      }
      throw e;
    }
    if (dto.info.queueId !== SOLO_QUEUE || isRemake(dto)) {
      await db.aggregateQueue.delete({ where: { matchId: id } });
      continue;
    }
    let timeline;
    try {
      timeline = await riot(run, () => getTimeline(platform, id));
    } catch (e) {
      if (!(e instanceof RiotNotFoundError)) throw e;
    }
    const game = fromRiot({
      gameVersion: dto.info.gameVersion ?? "",
      gameDuration: dto.info.gameDuration,
      queueId: dto.info.queueId,
      participants: dto.info.participants.map((p) => ({ ...p, role: normaliseRole(p.teamPosition, p.individualPosition) })),
      timeline: timeline
        ? {
            events: timeline.info.frames.flatMap((f) => f.events),
            frames: timeline.info.frames.map((f) => ({ timestamp: f.timestamp, participantFrames: Object.values(f.participantFrames)
                .filter((pf) => pf.participantId !== undefined && pf.totalGold !== undefined)
                .map((pf) => ({ participantId: pf.participantId!, totalGold: pf.totalGold! })),
            })),
          }
        : undefined,
    });
    await storeAggregateGame(game, { externalId: id, platform, tier: row.tier, queueId: SOLO_QUEUE }, "collector");
    await db.aggregateQueue.delete({ where: { matchId: id } });
    done++;
  }
  return done;
}
