// Pure scheduling rules for automatic soloQ monitoring (used by src/server/scheduler.ts).

export interface LastJob {
  status: string; // queued | running | done | error
  createdAt: Date;
  finishedAt: Date | null;
  error?: string | null;
}

/**
 * A team is due when it has players, nothing is queued/running, and the last job ended ≥ interval ago.
 * A job cut off by a server restart is resumed right away.
 */
export function isSyncDue(team: { memberCount: number; lastJob: LastJob | null }, now: Date, intervalMs: number): boolean {
  if (team.memberCount === 0) return false;
  const j = team.lastJob;
  if (!j) return true;
  if (j.status === "queued" || j.status === "running") return false;
  if (j.error === "INTERRUPTED") return true;
  return now.getTime() - (j.finishedAt ?? j.createdAt).getTime() >= intervalMs;
}

/** Players whose Riot ID should be re-read via account-v1 by-puuid (renames). */
export function needsNameRefresh(nameCheckedAt: Date | null, now: Date, everyMs: number): boolean {
  return !nameCheckedAt || now.getTime() - nameCheckedAt.getTime() >= everyMs;
}
