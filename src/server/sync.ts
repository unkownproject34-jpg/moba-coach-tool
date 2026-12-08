import "server-only";
// Background sync jobs (in-process for now). Jobs run one at a time (they share the Riot rate limit),
// progress is stored in SyncJob rows and polled by the dashboard. Jobs are started by the scheduler
// (src/server/scheduler.ts, trigger "auto") or by the coach's optional "sync now" (trigger "manual").

import { db } from "./db";
import { RiotAuthError, RiotNotFoundError, getAccountByPuuid } from "@/games/lol/riot/client";
import { FIXTURE_PREFIX, ingestMatch, ingestTimeline, linkTrackedPlayers, partitionStored, recentMatchIds } from "@/games/lol/ingest";
import { analysisConfig } from "@/core/config";
import { needsNameRefresh } from "@/core/schedule";

export type SyncTrigger = "manual" | "auto";

const g = globalThis as unknown as {
  __syncChain?: Promise<void>;
  __syncActive?: Set<string>;
  /** Set after a 401/403: the scheduler stops until a manual sync succeeds (dev keys expire every 24h). */
  __riotAuthBlocked?: boolean;
};
g.__syncChain ??= Promise.resolve();
g.__syncActive ??= new Set();

export function isRiotAuthBlocked() {
  return Boolean(g.__riotAuthBlocked);
}

export async function startSync(teamId: string, matchCount: number, trigger: SyncTrigger = "manual") {
  const running = await latestJob(teamId);
  if (running && (running.status === "queued" || running.status === "running")) return running;

  const job = await db.syncJob.create({ data: { teamId, status: "queued", matchCount, trigger } });
  g.__syncActive!.add(job.id);
  g.__syncChain = g.__syncChain!.then(() =>
    runJob(job.id).finally(() => g.__syncActive!.delete(job.id)),
  );
  return job;
}

/** Latest job; jobs left "running" by a previous server process are marked as interrupted. */
export async function latestJob(teamId: string) {
  const job = await db.syncJob.findFirst({ where: { teamId }, orderBy: { createdAt: "desc" } });
  if (job && (job.status === "queued" || job.status === "running") && !g.__syncActive!.has(job.id)) {
    return db.syncJob.update({
      where: { id: job.id },
      data: { status: "error", error: "INTERRUPTED", finishedAt: new Date() },
    });
  }
  return job;
}

async function progress(jobId: string, data: { totalSteps?: number; doneSteps?: number; message?: string }) {
  await db.syncJob.update({ where: { id: jobId }, data });
}

/** Players are tracked by PUUID; re-read the Riot ID now and then so renames show up. */
async function refreshNames(platform: string, players: { id: string; externalId: string; displayName: string; nameCheckedAt: Date | null }[]) {
  const now = new Date();
  const every = analysisConfig.autoSync.nameRefreshHours * 3_600_000;
  for (const p of players) {
    if (!needsNameRefresh(p.nameCheckedAt, now, every)) continue;
    try {
      const acc = await getAccountByPuuid(platform, p.externalId);
      const name = acc.gameName && acc.tagLine ? `${acc.gameName}#${acc.tagLine}` : p.displayName;
      await db.player.update({ where: { id: p.id }, data: { displayName: name, nameCheckedAt: now } });
      p.displayName = name;
    } catch (e) {
      if (!(e instanceof RiotNotFoundError)) throw e;
      await db.player.update({ where: { id: p.id }, data: { nameCheckedAt: now } });
    }
  }
}

async function runJob(jobId: string) {
  const job = await db.syncJob.findUniqueOrThrow({
    where: { id: jobId },
    include: { team: { include: { members: { include: { player: true }, orderBy: { slot: "asc" } } } } },
  });
  const { team } = job;
  const players = team.members.map((m) => m.player).filter((p) => !p.externalId.startsWith(FIXTURE_PREFIX));
  try {
    await db.syncJob.update({ where: { id: jobId }, data: { status: "running", totalSteps: players.length } });

    // 0) Riot ID renames (account-v1 by-puuid, at most every few hours per player)
    await refreshNames(team.platform, players);

    // 1) match id lists (cheap: 2 calls per player)
    const ids = new Set<string>();
    let done = 0;
    for (const p of players) {
      for (const id of await recentMatchIds(team.platform, p.externalId, job.matchCount)) ids.add(id);
      await progress(jobId, { doneSteps: ++done, message: `ids:${p.displayName}` });
    }

    // 2) only fetch what is not stored yet (shared games across teammates are fetched once)
    const { missing, needTimeline } = await partitionStored([...ids]);
    const total = players.length + missing.length * 2 + needTimeline.length;
    await progress(jobId, { totalSteps: total });

    const timelineQueue = [...needTimeline];
    for (const id of missing) {
      if (await ingestMatch(team.platform, id)) timelineQueue.push(id);
      else done++; // remake: no timeline step
      await progress(jobId, { doneSteps: ++done, message: `match:${id}` });
    }
    for (const id of timelineQueue) {
      await ingestTimeline(team.platform, id);
      await progress(jobId, { doneSteps: ++done, message: `timeline:${id}` });
    }

    await linkTrackedPlayers(players);
    await db.player.updateMany({ where: { id: { in: players.map((p) => p.id) } }, data: { lastSyncedAt: new Date() } });
    await db.syncJob.update({
      where: { id: jobId },
      data: { status: "done", doneSteps: total, totalSteps: total, finishedAt: new Date(), message: null },
    });
    if (job.trigger === "manual") g.__riotAuthBlocked = false;
  } catch (e) {
    if (e instanceof RiotAuthError) g.__riotAuthBlocked = true;
    const code = e instanceof RiotAuthError ? "RIOT_AUTH" : (e as Error).message.slice(0, 300);
    console.error(`[sync] job ${jobId} failed:`, e instanceof Error ? e.message : e);
    await db.syncJob.update({ where: { id: jobId }, data: { status: "error", error: code, finishedAt: new Date() } });
  }
}
