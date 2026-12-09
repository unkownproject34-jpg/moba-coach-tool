import "server-only";
// Admin side of the aggregate dataset: status for the platform admin page, and pause/resume.

import { db } from "@/server/db";
import { analysisConfig } from "@/core/config";
import { utcDay } from "@/server/auth/limits";
import { loadCollectorState } from "./collector";

export async function aggregateStatus(now = new Date()) {
  const cfg = analysisConfig.aggregate;
  const state = await loadCollectorState();
  const [byPlatformPatch, queue, bySource] = await Promise.all([
    db.aggregateMatch.groupBy({ by: ["platform", "patch"], _count: { _all: true }, orderBy: [{ platform: "asc" }, { patch: "desc" }] }),
    db.aggregateQueue.groupBy({ by: ["platform"], _count: { _all: true } }),
    db.aggregateMatch.groupBy({ by: ["source"], _count: { _all: true } }),
  ]);
  return {
    enabled: cfg.enabled,
    paused: state.paused,
    platforms: cfg.platforms,
    dailyRequestBudget: cfg.dailyRequestBudget,
    requestsToday: state.dayKey === utcDay(now) ? state.requestsToday : 0,
    lastRunAt: state.lastRunAt?.toISOString() ?? null,
    lastError: state.lastError,
    cursor: state.cursorJson,
    games: byPlatformPatch.map((r) => ({ platform: r.platform, patch: r.patch, count: r._count._all })),
    queued: queue.map((r) => ({ platform: r.platform, count: r._count._all })),
    bySource: bySource.map((r) => ({ source: r.source, count: r._count._all })),
  };
}

export async function setAggregatePaused(paused: boolean) {
  await db.aggregateCollector.upsert({ where: { id: "singleton" }, update: { paused }, create: { id: "singleton", paused } });
}
