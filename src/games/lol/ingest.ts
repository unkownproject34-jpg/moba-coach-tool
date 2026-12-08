import "server-only";
// LoL ingest: resolve Riot IDs, fetch new matches/timelines once, store them.

import { db } from "@/server/db";
import { COUNTED_QUEUES, PLATFORMS, parseRiotId } from "./routing";
import { getAccountByRiotId, getMatch, getMatchIds, getTimeline } from "./riot/client";
import { mapMatch, mapParticipant, mapTimeline } from "./mapping";

export const GAME_ID = "lol";
/** Synthetic demo players (scripts/demo-fixture.ts); never sent to the Riot API. */
export const FIXTURE_PREFIX = "fixture-";

export async function resolveRiotId(platform: string, riotId: string) {
  const parsed = parseRiotId(riotId);
  if (!parsed) return null;
  const acc = await getAccountByRiotId(platform, parsed.gameName, parsed.tagLine);
  return {
    puuid: acc.puuid,
    displayName: `${acc.gameName ?? parsed.gameName}#${acc.tagLine ?? parsed.tagLine}`,
  };
}

/** Most recent `count` counted-queue match ids for a player (newest first). */
export async function recentMatchIds(platform: string, puuid: string, count: number): Promise<string[]> {
  const lists = [];
  for (const queue of COUNTED_QUEUES) lists.push(await getMatchIds(platform, puuid, { count, queue }));
  const all = [...new Set(lists.flat())];
  // Match ids are "<PLATFORM>_<increasing number>" — sort by the numeric part.
  all.sort((a, b) => Number(b.split("_")[1] ?? 0) - Number(a.split("_")[1] ?? 0));
  return all.slice(0, count);
}

/** Which of these match ids are already stored / need a timeline. */
export async function partitionStored(matchIds: string[]) {
  const stored = await db.match.findMany({
    where: { gameId: GAME_ID, externalId: { in: matchIds } },
    select: { externalId: true, timelineFetched: true, isRemake: true },
  });
  const byId = new Map(stored.map((m) => [m.externalId, m]));
  return {
    missing: matchIds.filter((id) => !byId.has(id)),
    needTimeline: stored.filter((m) => !m.timelineFetched && !m.isRemake).map((m) => m.externalId),
  };
}

/** Fetch & store a match (no-op if it already exists). Returns whether a timeline is needed. */
export async function ingestMatch(platform: string, matchId: string): Promise<boolean> {
  const existing = await db.match.findUnique({
    where: { gameId_externalId: { gameId: GAME_ID, externalId: matchId } },
    select: { timelineFetched: true, isRemake: true },
  });
  if (existing) return !existing.timelineFetched && !existing.isRemake;

  const dto = await getMatch(platformFromMatchId(matchId, platform), matchId);
  const m = mapMatch(dto);
  const puuids = dto.info.participants.map((p) => p.puuid);
  // Any tracked account (main or alt) links the participant to its player.
  const tracked = await db.playerAccount.findMany({
    where: { gameId: GAME_ID, puuid: { in: puuids } },
    select: { playerId: true, puuid: true },
  });
  const trackedId = new Map(tracked.map((a) => [a.puuid, a.playerId]));

  await db.$transaction(async (tx) => {
    const match = await tx.match.create({
      data: { ...m, gameId: GAME_ID, rawJson: JSON.stringify(dto) },
    });
    for (const p of dto.info.participants) {
      const { generic, lol } = mapParticipant(p);
      await tx.playerMatchStats.create({
        data: {
          ...generic,
          matchId: match.id,
          playerId: trackedId.get(p.puuid) ?? null,
          lol: { create: lol },
        },
      });
    }
  });
  return !m.isRemake;
}

export async function ingestTimeline(platform: string, matchId: string) {
  const match = await db.match.findUnique({
    where: { gameId_externalId: { gameId: GAME_ID, externalId: matchId } },
    select: { id: true, timelineFetched: true },
  });
  if (!match || match.timelineFetched) return;
  const t = await getTimeline(platformFromMatchId(matchId, platform), matchId);
  const rows = mapTimeline(t);
  await db.$transaction([
    db.matchEvent.deleteMany({ where: { matchId: match.id } }),
    db.matchEvent.createMany({ data: rows.map((r) => ({ ...r, matchId: match.id })) }),
    db.match.update({ where: { id: match.id }, data: { timelineFetched: true } }),
  ]);
}

/** Attach already-stored participant rows to tracked players (e.g. an account added after matches were stored). */
export async function linkTrackedAccounts(accounts: { playerId: string; puuid: string }[]) {
  for (const a of accounts) {
    await db.playerMatchStats.updateMany({
      where: { playerExternalId: a.puuid, playerId: null },
      data: { playerId: a.playerId },
    });
  }
}

/** Match ids look like "TR1_123456": the prefix is the platform the match was played on. */
export function platformFromMatchId(matchId: string, fallback: string): string {
  const prefix = matchId.split("_")[0];
  return PLATFORMS[prefix] ? prefix : fallback;
}
