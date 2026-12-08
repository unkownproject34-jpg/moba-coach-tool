import { describe, expect, it } from "vitest";
import { DEFAULT_TIMEZONE, isValidTimeZone, teamWeekStart, utcOffsetMinutes } from "@/core/time";

describe("team time zones", () => {
  it("Istanbul is UTC+3 all year (no DST)", () => {
    expect(utcOffsetMinutes("Europe/Istanbul", new Date("2026-01-15T12:00:00Z"))).toBe(180);
    expect(utcOffsetMinutes("Europe/Istanbul", new Date("2026-07-15T12:00:00Z"))).toBe(180);
  });

  it("DST-aware zones change offset with the season", () => {
    expect(utcOffsetMinutes("America/New_York", new Date("2026-01-15T12:00:00Z"))).toBe(-300);
    expect(utcOffsetMinutes("America/New_York", new Date("2026-07-15T12:00:00Z"))).toBe(-240);
  });

  it("unknown zones fall back to the default zone", () => {
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    expect(utcOffsetMinutes("Mars/Olympus", new Date("2026-01-15T12:00:00Z"))).toBe(utcOffsetMinutes(DEFAULT_TIMEZONE, new Date("2026-01-15T12:00:00Z")));
  });

  it("accepts valid IANA names only", () => {
    expect(isValidTimeZone("Europe/Istanbul")).toBe(true);
    expect(isValidTimeZone("")).toBe(false);
    expect(isValidTimeZone(undefined)).toBe(false);
  });

  it("week boundary follows the team's local Monday 00:00", () => {
    // Monday 2026-12-07 00:30 in Istanbul is Sunday 2026-12-06 21:30 UTC: the new week starts that Monday.
    const at = new Date("2026-12-06T21:30:00Z");
    expect(teamWeekStart("Europe/Istanbul", at).toISOString()).toBe("2026-12-06T21:00:00.000Z");
    // The same instant in New York (UTC-5 in December) is still Sunday 16:30, so the week started Monday 30 Nov.
    expect(teamWeekStart("America/New_York", at).toISOString()).toBe("2026-11-30T05:00:00.000Z");
  });
});
