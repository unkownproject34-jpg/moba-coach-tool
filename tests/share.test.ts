import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const state = vi.hoisted(() => ({
  members: new Set<string>(), // `${teamId}:${playerId}`
  links: [] as { id: string; teamId: string; kind: string; targetId: string; tokenHash: string; revokedAt: Date | null; viewCount: number }[],
  guardOk: true,
}));

vi.mock("next/server", () => ({ connection: async () => undefined }));

vi.mock("@/server/auth/guard", () => ({
  guardTeam: async () =>
    state.guardOk
      ? { ok: true, value: { viewer: { userId: "u1", name: "A", email: "a@x.io" }, role: "coach", team: {} } }
      : { ok: false, response: Response.json({ error: "UNAUTHORIZED" }, { status: 401 }) },
}));

vi.mock("@/server/db", () => ({
  db: {
    teamMember: {
      findUnique: async ({ where }: { where: { teamId_playerId: { teamId: string; playerId: string } } }) =>
        state.members.has(`${where.teamId_playerId.teamId}:${where.teamId_playerId.playerId}`) ? { role: "MID" } : null,
    },
    savedComp: { findFirst: async () => null },
    weeklyReport: { findFirst: async () => null },
    shareLink: {
      create: async ({ data }: { data: { teamId: string; kind: string; targetId: string; tokenHash: string } }) => {
        const row = { id: `l${state.links.length + 1}`, revokedAt: null, viewCount: 0, ...data };
        state.links.push(row);
        return row;
      },
      findUnique: async ({ where }: { where: { tokenHash: string } }) => state.links.find((l) => l.tokenHash === where.tokenHash) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: { viewCount?: { increment: number } } }) => {
        const l = state.links.find((x) => x.id === where.id)!;
        if (data.viewCount) l.viewCount += data.viewCount.increment;
        return l;
      },
      findMany: async () => state.links,
      updateMany: async () => ({ count: 0 }),
    },
  },
}));

// Payload builders need the full analytics stack; these tests only check access rules, so stub them.
vi.mock("@/server/share", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/share")>();
  return { ...real, buildSharePayload: async () => ({ kind: "PLAYER", player: { displayName: "X" } }) };
});

import { createShare, resolveShare, hashToken } from "@/server/share";
import { POST as createRoute } from "@/app/api/teams/[id]/shares/route";
import { GET as publicGet } from "@/app/api/share/[token]/route";
import { analysisConfig } from "@/core/config";

beforeEach(() => {
  state.members = new Set(["t1:p1"]);
  state.links = [];
  state.guardOk = true;
  // The shared cases below test player links, so the flag is on here; the "flag off" block turns it off.
  analysisConfig.features.publicPlayerLinks = true;
});

describe("share tokens", () => {
  it("stores only a hash, never the token", async () => {
    const res = await createShare({ teamId: "t1", kind: "PLAYER", targetId: "p1", createdById: "u1", consentConfirmed: true });
    if ("error" in res) throw new Error(res.error);
    expect(res.token.length).toBeGreaterThanOrEqual(43);
    expect(state.links[0].tokenHash).toBe(hashToken(res.token));
    expect(JSON.stringify(state.links[0])).not.toContain(res.token);
  });

  it("refuses a player that is not on the team", async () => {
    const res = await createShare({ teamId: "t1", kind: "PLAYER", targetId: "other", createdById: "u1", consentConfirmed: true });
    expect(res).toEqual({ error: "NOT_FOUND" });
  });

  it("opens an active link and counts the view; revoked and unknown links open nothing", async () => {
    const res = await createShare({ teamId: "t1", kind: "PLAYER", targetId: "p1", createdById: "u1", consentConfirmed: true });
    if ("error" in res) throw new Error(res.error);
    expect(await resolveShare(res.token)).not.toBeNull();
    expect(state.links[0].viewCount).toBe(1);
    state.links[0].revokedAt = new Date();
    expect(await resolveShare(res.token)).toBeNull();
    expect(await resolveShare("not-a-token")).toBeNull();
  });
});

describe("share routes", () => {
  const ctx = { params: Promise.resolve({ id: "t1" }) };
  const post = (body: unknown) =>
    new Request("http://localhost/api/teams/t1/shares", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

  it("a player link without the player's consent is refused", async () => {
    const res = await createRoute(post({ kind: "PLAYER", targetId: "p1", consent: false }), ctx);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "CONSENT_REQUIRED" });
    expect(state.links).toHaveLength(0);
  });

  it("a player link with consent is created", async () => {
    const res = await createRoute(post({ kind: "PLAYER", targetId: "p1", consent: true }), ctx);
    expect(res.status).toBe(201);
    expect(state.links).toHaveLength(1);
  });

  it("an unauthenticated request to create a link gets 401", async () => {
    state.guardOk = false;
    const res = await createRoute(post({ kind: "PLAYER", targetId: "p1", consent: true }), ctx);
    expect(res.status).toBe(401);
  });

  it("the public route returns 404 for an unknown token without any account", async () => {
    const res = await publicGet(new Request("http://localhost/api/share/x"), { params: Promise.resolve({ token: "unknown" }) });
    expect(res.status).toBe(404);
  });
});

describe("PUBLIC_PLAYER_LINKS off", () => {
  beforeEach(() => {
    analysisConfig.features.publicPlayerLinks = false;
  });
  afterEach(() => {
    analysisConfig.features.publicPlayerLinks = true;
  });

  it("the flag is off unless the value is exactly 'true'", async () => {
    const { parseFlag } = await import("@/core/config");
    expect(parseFlag("true")).toBe(true);
    expect(parseFlag("TRUE")).toBe(false);
    expect(parseFlag("1")).toBe(false);
    expect(parseFlag(undefined)).toBe(false);
  });

  it("no player link can be created", async () => {
    const res = await createShare({ teamId: "t1", kind: "PLAYER", targetId: "p1", createdById: "u1", consentConfirmed: true });
    expect(res).toEqual({ error: "PLAYER_LINKS_DISABLED" });
    expect(state.links).toHaveLength(0);
  });

  it("an existing player link is not opened and not counted as viewed", async () => {
    analysisConfig.features.publicPlayerLinks = true;
    const res = await createShare({ teamId: "t1", kind: "PLAYER", targetId: "p1", createdById: "u1", consentConfirmed: true });
    if ("error" in res) throw new Error(res.error);
    analysisConfig.features.publicPlayerLinks = false;
    expect(await resolveShare(res.token)).toBe("PLAYER_LINKS_DISABLED");
    expect(state.links[0].viewCount).toBe(0);
  });

  it("the public route answers 403 with a disabled error for a player link", async () => {
    analysisConfig.features.publicPlayerLinks = true;
    const res = await createShare({ teamId: "t1", kind: "PLAYER", targetId: "p1", createdById: "u1", consentConfirmed: true });
    if ("error" in res) throw new Error(res.error);
    analysisConfig.features.publicPlayerLinks = false;
    const out = await publicGet(new Request("http://localhost/api/share/x"), { params: Promise.resolve({ token: res.token }) });
    expect(out.status).toBe(403);
    expect(await out.json()).toEqual({ error: "PLAYER_LINKS_DISABLED" });
  });

  it("comp and report links keep working", async () => {
    state.links.push({ id: "c1", teamId: "t1", kind: "SAVED_COMP", targetId: "s1", tokenHash: hashToken("comp-token"), revokedAt: null, viewCount: 0 });
    expect(await resolveShare("comp-token")).not.toBeNull();
    expect(state.links[0].viewCount).toBe(1);
  });
});
