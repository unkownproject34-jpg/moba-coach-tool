import "server-only";
// In-process background sync jobs. Jobs run one at a time (they share the Riot rate limit),
// progress is stored in SyncJob rows and polled by the dashboard.

import { db } from "./db";
import { RiotAuthError } from "@/games/lol/riot/client";
import { ingestMatch, ingestTimeline, linkTrackedPlayers, partitionStored, recentMatchIds } from "@/games/lol/ingest";

const g = globalThis as unknown as { __syncChain?: Promise<void>; __syncActive?: Set<string> };
g.__syncChain ??= Promise.resolve();
g.__syncActive ??= new Set();

export async function startSync(teamId: string, matchCount: number) {
  const running = await latestJob(teamId);
  if (running && (running.status === "queued" || running.status === "running")) return running;

  const job = await db.syncJob.create({ data: { teamId, status: "queued", matchCount } });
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

async function runJob(jobId: string) {
  const job = await db.syncJob.findUniqueOrThrow({
    where: { id: jobId },
    include: { team: { include: { members: { include: { player: true }, orderBy: { slot: "asc" } } } } },
  });
  const { team } = job;
  const players = team.members.map((m) => m.player);
  try {
    await db.syncJob.update({ where: { id: jobId }, data: { status: "running", totalSteps: players.length } });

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
  } catch (e) {
    const code = e instanceof RiotAuthError ? "RIOT_AUTH" : (e as Error).message.slice(0, 300);
    console.error(`[sync] job ${jobId} failed:`, e instanceof Error ? e.message : e);
    await db.syncJob.update({ where: { id: jobId }, data: { status: "error", error: code, finishedAt: new Date() } });
  }
}
