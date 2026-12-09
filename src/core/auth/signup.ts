// Sign-up policy (pure). SIGNUP_MODE=open allows public sign-up; anything else (the default) is invite-only.

export type SignupMode = "open" | "invite";

export function parseSignupMode(raw: string | undefined): SignupMode {
  return raw?.trim().toLowerCase() === "open" ? "open" : "invite";
}

export const MIN_PASSWORD_LENGTH = 8;
export const INVITE_DEFAULT_DAYS = 7;
export const INVITE_MAX_DAYS = 30;

/** A valid invite lifetime in whole days, or null when the value is not acceptable. */
export function parseInviteDays(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isInteger(raw)) return null;
  return raw >= 1 && raw <= INVITE_MAX_DAYS ? raw : null;
}

export type InviteStatus = "ok" | "unknown" | "used" | "expired";

/** Status of an invite row (null = no such code). A used invite is reported as used even if it has also expired. */
export function inviteStatus(row: { expiresAt: Date; usedAt: Date | null } | null, now: Date): InviteStatus {
  if (!row) return "unknown";
  if (row.usedAt) return "used";
  if (row.expiresAt.getTime() <= now.getTime()) return "expired";
  return "ok";
}
