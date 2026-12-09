// Invite codes: format, hashing, the sign-up gate (every outcome) and what the admin list may expose.
import { describe, it, expect, vi, beforeEach } from "vitest";

const s = vi.hoisted(() => ({
  invite: null as null | { expiresAt: Date; usedAt: Date | null },
  claimCount: 1,
  userExists: false,
  created: null as null | Record<string, unknown>,
  listSelect: null as null | Record<string, unknown>,
  claimCalls: 0,
}));

vi.mock("@/server/db", () => ({
  db: {
    inviteCode: {
      findUnique: async () => s.invite,
      updateMany: async () => {
        s.claimCalls++;
        return { count: s.claimCount };
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        s.created = data;
        return { id: "i1" };
      },
      findMany: async ({ select }: { select: Record<string, unknown> }) => {
        s.listSelect = select;
        return [];
      },
    },
    user: { findUnique: async () => (s.userExists ? { id: "u9" } : null) },
  },
}));

import { createInvite, generateInviteCode, gateSignup, hashInviteCode, listInvites, normalizeInviteCode } from "../src/server/auth/invites";

const NOW = new Date("2026-12-09T12:00:00Z");
const LATER = new Date("2026-12-12T12:00:00Z");
const GOOD = { email: "new@example.test", password: "longenough", inviteCode: "ABCD-EFGH-JKMN-PQRS" };

beforeEach(() => {
  s.invite = { expiresAt: LATER, usedAt: null };
  s.claimCount = 1;
  s.userExists = false;
  s.claimCalls = 0;
  s.created = null;
});

describe("codes and hashes", () => {
  it("generates four groups of four characters with no ambiguous letters", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const c = generateInviteCode();
      expect(c).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}(-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}){3}$/);
      seen.add(c);
    }
    expect(seen.size).toBe(200);
  });

  it("ignores case, dashes and spaces when hashing", () => {
    expect(normalizeInviteCode(" abcd-efgh jkmn ")).toBe("ABCDEFGHJKMN");
    expect(hashInviteCode("abcd-efgh")).toBe(hashInviteCode("ABCD EFGH"));
    expect(hashInviteCode("ABCDEFGH")).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("gateSignup", () => {
  it("refuses a sign-up without a code", async () => {
    expect(await gateSignup({ ...GOOD, inviteCode: "" }, NOW)).toEqual({ ok: false, reason: "INVITE_REQUIRED" });
  });

  it("refuses unknown, expired and used codes without claiming anything", async () => {
    s.invite = null;
    expect(await gateSignup(GOOD, NOW)).toEqual({ ok: false, reason: "INVITE_INVALID" });
    s.invite = { expiresAt: NOW, usedAt: null };
    expect(await gateSignup(GOOD, NOW)).toEqual({ ok: false, reason: "INVITE_INVALID" });
    s.invite = { expiresAt: LATER, usedAt: NOW };
    expect(await gateSignup(GOOD, NOW)).toEqual({ ok: false, reason: "INVITE_INVALID" });
    expect(s.claimCalls).toBe(0);
  });

  it("lets a short password reach Better Auth without using the code", async () => {
    expect(await gateSignup({ ...GOOD, password: "short" }, NOW)).toEqual({ ok: true, claimed: false });
    expect(s.claimCalls).toBe(0);
  });

  it("lets a taken email reach Better Auth without using the code", async () => {
    s.userExists = true;
    expect(await gateSignup(GOOD, NOW)).toEqual({ ok: true, claimed: false });
    expect(s.claimCalls).toBe(0);
  });

  it("claims the code and allows a valid new sign-up", async () => {
    expect(await gateSignup(GOOD, NOW)).toEqual({ ok: true, claimed: true });
    expect(s.claimCalls).toBe(1);
  });

  it("refuses when another sign-up won the race for the same code", async () => {
    s.claimCount = 0;
    expect(await gateSignup(GOOD, NOW)).toEqual({ ok: false, reason: "INVITE_INVALID" });
  });
});

describe("admin invite list and creation", () => {
  it("stores only the hash and returns the code once", async () => {
    const res = await createInvite({ createdById: "admin1", days: 7, note: "coach", now: NOW });
    expect(res.code).toMatch(/^[A-Z0-9-]+$/);
    expect(s.created).toMatchObject({ createdById: "admin1", note: "coach" });
    expect(s.created?.codeHash).toBe(hashInviteCode(res.code));
    expect(JSON.stringify(s.created)).not.toContain(res.code);
    expect((res.expiresAt.getTime() - NOW.getTime()) / 86_400_000).toBe(7);
  });

  it("lists invites without the code or its hash", async () => {
    await listInvites();
    expect(Object.keys(s.listSelect ?? {}).sort()).toEqual(["createdAt", "expiresAt", "id", "note", "usedAt", "usedByUserId"]);
  });
});
