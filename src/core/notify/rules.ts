// Alert kinds and pure rules (no I/O). Delivery lives in src/server/notify.

export const ALERT_KINDS = ["FORM_DROP", "GOAL_ACHIEVED", "NEW_CHAMPION", "INACTIVE", "EARLY_SPIKE", "COMP_UNLOCKED"] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

const DAY = 86_400_000;

/** An alert before it is stored: text is a message key with variables, translated when shown. */
export interface AlertPayload {
  kind: AlertKind;
  /** Player alerts only; team-level alerts (COMP_UNLOCKED) have no player. */
  playerId?: string;
  messageKey: string;
  vars: Record<string, string | number>;
  /** Unique per event: the same event is never stored twice for one user. */
  dedupeKey: string;
}

/** Inactive = at least `days` full days since the last counted game. Players with no games are not flagged. */
export function isInactive(lastGameAt: Date | null, now: Date, days: number): boolean {
  if (!lastGameAt) return false;
  return now.getTime() - lastGameAt.getTime() >= days * DAY;
}

/** Local calendar day (team time) used to make day-scoped alerts fire once per day. */
export function localDayKey(at: Date, utcOffsetMinutes: number): string {
  return new Date(at.getTime() + utcOffsetMinutes * 60_000).toISOString().slice(0, 10);
}

/** Enabled kinds: a kind without a stored preference is on. */
export function enabledKinds(prefs: { kind: string; enabled: boolean }[]): Set<AlertKind> {
  const off = new Set(prefs.filter((p) => !p.enabled).map((p) => p.kind));
  return new Set(ALERT_KINDS.filter((k) => !off.has(k)));
}
