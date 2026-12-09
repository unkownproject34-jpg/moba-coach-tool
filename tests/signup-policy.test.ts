// Sign-up policy (pure): mode default, invite lifetime, invite status.
import { describe, it, expect } from "vitest";
import { inviteStatus, parseInviteDays, parseSignupMode } from "@/core/auth/signup";

describe("parseSignupMode", () => {
  it("is invite-only unless SIGNUP_MODE is exactly open", () => {
    expect(parseSignupMode(undefined)).toBe("invite");
    expect(parseSignupMode("")).toBe("invite");
    expect(parseSignupMode("invite")).toBe("invite");
    expect(parseSignupMode("anything else")).toBe("invite");
    expect(parseSignupMode(" Open ")).toBe("open");
  });
});

describe("parseInviteDays", () => {
  it("accepts whole days from 1 to 30 only", () => {
    expect(parseInviteDays(1)).toBe(1);
    expect(parseInviteDays(30)).toBe(30);
    expect(parseInviteDays(0)).toBeNull();
    expect(parseInviteDays(31)).toBeNull();
    expect(parseInviteDays(2.5)).toBeNull();
    expect(parseInviteDays("7")).toBeNull();
  });
});

describe("inviteStatus", () => {
  const now = new Date("2026-12-09T12:00:00Z");
  const future = new Date("2026-12-10T12:00:00Z");
  const past = new Date("2026-12-08T12:00:00Z");

  it("reports unknown, ok, expired and used", () => {
    expect(inviteStatus(null, now)).toBe("unknown");
    expect(inviteStatus({ expiresAt: future, usedAt: null }, now)).toBe("ok");
    expect(inviteStatus({ expiresAt: past, usedAt: null }, now)).toBe("expired");
    expect(inviteStatus({ expiresAt: future, usedAt: past }, now)).toBe("used");
  });

  it("an invite that is both used and expired is reported as used", () => {
    expect(inviteStatus({ expiresAt: past, usedAt: past }, now)).toBe("used");
  });

  it("treats the expiry instant itself as expired", () => {
    expect(inviteStatus({ expiresAt: now, usedAt: null }, now)).toBe("expired");
  });
});
