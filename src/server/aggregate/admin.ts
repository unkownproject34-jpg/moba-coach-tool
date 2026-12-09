import "server-only";
// Admin side of the aggregate dataset: status for the owner page, pause/resume, and the owner guard.

import { db } from "@/server/db";
import { analysisConfig } from "@/core/config";
import { utcDay } from "@/server/auth/limits";
import { getViewer, type Viewer } from "@/server/auth/guard";
import { loadCollectorState } from "./collector";

/** Owner of at least one organization: the dataset is global, so any owner may see and pause it. */
export async function requireDatasetOwner(req: Request): Promise<{ ok: true; viewer: Viewer } | { ok: false; status: 401 | 403 }> {
  const viewer = await getViewer(req);
  if (!viewer) return { ok: false, status: 401 };
  const owner = await db.membership.findFirst({ where: { userId: viewer.userId, role: "owner" }, select: { id: true } });
  if (!owner) return { ok: false, status: 403 };
  return { ok: true, viewer };
}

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
