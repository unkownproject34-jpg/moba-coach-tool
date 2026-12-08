// Per-team time zones (IANA names, e.g. "Europe/Istanbul"). Pure functions, no I/O.
// Weekly goals, weekly reports, inactivity "per local day" and Monday report timing all use the team's zone.

import { weekStart } from "@/core/analytics";

export const DEFAULT_TIMEZONE = "Europe/Istanbul";

export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** UTC offset of `timeZone` at the instant `at`, in minutes (DST-aware). Unknown zones fall back to the default. */
export function utcOffsetMinutes(timeZone: string, at: Date): number {
  const zone = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const wallClockAsUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  const epochSeconds = Math.floor(at.getTime() / 1000) * 1000;
  return Math.round((wallClockAsUtc - epochSeconds) / 60_000);
}

/** Monday 00:00 in the team's zone at the instant `at`, as a UTC instant. */
export function teamWeekStart(timeZone: string, at: Date): Date {
  return weekStart(at, utcOffsetMinutes(timeZone, at));
}
