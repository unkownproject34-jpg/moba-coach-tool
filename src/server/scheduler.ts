import "server-only";
// Automatic soloQ monitoring: every tick, queue an incremental sync for each team that is due.
// Runs in-process (started from src/instrumentation.ts) — fine for a long-lived Node server.
// To move to a real worker/queue later, call `runSchedulerTick()` from a cron/queue consumer instead;
// the rules are pure (src/core/schedule.ts) and jobs are rows in SyncJob.

import { db } from "./db";
import { isRiotAuthBlocked, latestJob, startSync } from "./sync";
import { hasApiKey } from "@/games/lol/riot/client";
import { analysisConfig } from "@/core/config";
import { isSyncDue } from "@/core/schedule";
import { FIXTURE_PREFIX } from "@/games/lol/ingest";
import { checkInactive } from "./notify/alerts";
import { runWeeklyReports } from "./reports";
import { runAggregateTick } from "./aggregate/collector";

/** Stored-data tasks that need no Riot call: inactivity alerts and the Monday weekly reports. */
const INACTIVE_CHECK_EVERY_MS = 30 * 60_000;
let lastInactiveCheck = 0;

export async function runNotificationTick(now = new Date()) {
  if (now.getTime() - lastInactiveCheck >= INACTIVE_CHECK_EVERY_MS) {
    lastInactiveCheck = now.getTime();
    const teams = await db.team.findMany({ select: { id: true } });
    for (const t of teams) await checkInactive(t.id, now).catch((e) => console.error("[alerts] inactive check failed:", e instanceof Error ? e.message : e));
  }
  await runWeeklyReports(now).catch((e) => console.error("[report] weekly reports failed:", e instanceof Error ? e.message : e));
}

const g = globalThis as unknown as { __schedulerTimer?: ReturnType<typeof setInterval>; __schedulerBusy?: boolean };

/** One scheduling pass. Returns the ids of teams that got a sync queued. */
export async function runSchedulerTick(now = new Date()): Promise<string[]> {
  if (!hasApiKey() || isRiotAuthBlocked()) return [];
  const intervalMs = analysisConfig.autoSync.intervalMinutes * 60_000;
  // Demo fixture players (externalId "fixture-*", scripts/demo-fixture.ts) are synthetic: never sent to Riot.
  const teams = await db.team.findMany({
    select: { id: true, _count: { select: { members: { where: { player: { NOT: { externalId: { startsWith: FIXTURE_PREFIX } } } } } } } },
  });
  const queued: string[] = [];
  for (const t of teams) {
    const lastJob = await latestJob(t.id);
    if (!isSyncDue({ memberCount: t._count.members, lastJob }, now, intervalMs)) continue;
    // Incremental: match ids are listed, then only unseen matches/timelines are fetched.
    await startSync(t.id, analysisConfig.defaultMatchCount, "auto");
    queued.push(t.id);
  }
  return queued;
}

/** Sync scheduling + notifications in one pass. Never overlaps with itself (per process). */
export async function runTick(now = new Date()): Promise<void> {
  if (g.__schedulerBusy) return;
  g.__schedulerBusy = true;
  try {
    const queued = await runSchedulerTick(now);
    if (queued.length) console.log(`[scheduler] queued auto sync for ${queued.length} team(s)`);
    await runNotificationTick(now);
    // Aggregate dataset (Phase 2.6): off unless AGGREGATE_COLLECT=true; yields to team syncs.
    await runAggregateTick(now);
  } catch (e) {
    console.error("[scheduler] tick failed:", e instanceof Error ? e.message : e);
  } finally {
    g.__schedulerBusy = false;
  }
}

/**
 * Starts the in-process scheduler (dev and single-process deploys). Set EMBEDDED_SCHEDULER=off when a
 * separate worker process runs `npm run worker`, so the same work is not done twice.
 */
export function startScheduler() {
  if (!analysisConfig.autoSync.enabled || process.env.EMBEDDED_SCHEDULER === "off" || g.__schedulerTimer) return;
  const tick = () => runTick();
  g.__schedulerTimer = setInterval(tick, analysisConfig.autoSync.tickSeconds * 1000);
  g.__schedulerTimer.unref?.();
  setTimeout(tick, 10_000).unref?.();
  console.log(`[scheduler] automatic sync every ${analysisConfig.autoSync.intervalMinutes} min`);
}
