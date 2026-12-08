import { describe, it, expect, vi, beforeEach } from "vitest";
import bcrypt from "bcryptjs";
import { allows, isOrgRole } from "@/core/auth/roles";

// --- hoisted mocks for the server-side guard and limits -------------------------------------

const state = vi.hoisted(() => ({
  session: null as null | { user: { id: string; name: string; email: string } },
  memberships: new Map<string, string>(), // `${orgId}:${userId}` -> role
  teams: new Map<string, { id: string; organizationId: string | null }>(),
  usage: new Map<string, number>(),
}));

vi.mock("@/server/auth/config", () => ({
  auth: { api: { getSession: async () => state.session } },
}));

vi.mock("@/server/db", () => ({
  db: {
    membership: {
      findUnique: async ({ where }: { where: { organizationId_userId: { organizationId: string; userId: string } } }) => {
        const k = `${where.organizationId_userId.organizationId}:${where.organizationId_userId.userId}`;
        const role = state.memberships.get(k);
        return role ? { role } : null;
      },
      findFirst: async () => null,
    },
    team: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const t = state.teams.get(where.id);
        return t ? { ...t, name: "T", platform: "TR1", poolMinGames: 10, poolMinWinRate: 50, poolDays: 30, gameId: "lol" } : null;
      },
    },
    dailyUsage: {
      upsert: async ({ where }: { where: { userId_day_kind: { userId: string; day: string; kind: string } } }) => {
        const k = JSON.stringify(where.userId_day_kind);
        const count = (state.usage.get(k) ?? 0) + 1;
        state.usage.set(k, count);
        return { id: k, count };
      },
      update: async ({ where }: { where: { id: string } }) => {
        const count = (state.usage.get(where.id) ?? 1) - 1;
        state.usage.set(where.id, count);
        return { id: where.id, count };
      },
    },
  },
}));

import { guardOrg, guardTeam } from "@/server/auth/guard";
import { claimDaily } from "@/server/auth/limits";

const req = () => new Request("http://localhost/x");

beforeEach(() => {
  state.session = null;
  state.memberships.clear();
  state.teams.clear();
  state.usage.clear();
});

describe("org roles", () => {
  it("view needs analyst or higher", () => {
    expect(allows("owner", "view")).toBe(true);
    expect(allows("coach", "view")).toBe(true);
    expect(allows("analyst", "view")).toBe(true);
    expect(allows("player", "view")).toBe(false);
    expect(allows(null, "view")).toBe(false);
  });

  it("edit needs coach or higher, owner needs owner", () => {
    expect(allows("analyst", "edit")).toBe(false);
    expect(allows("coach", "edit")).toBe(true);
    expect(allows("coach", "owner")).toBe(false);
    expect(allows("owner", "owner")).toBe(true);
  });

  it("recognises only the four known roles", () => {
    expect(isOrgRole("coach")).toBe(true);
    expect(isOrgRole("admin")).toBe(false);
    expect(isOrgRole(undefined)).toBe(false);
  });
});

describe("route guards", () => {
  it("unauthenticated requests get 401 on org and team routes", async () => {
    state.teams.set("t1", { id: "t1", organizationId: "o1" });
    const org = await guardOrg(req(), "o1", "view");
    const team = await guardTeam(req(), "t1", "view");
    expect(org.ok).toBe(false);
    expect(team.ok).toBe(false);
    if (!org.ok) expect(org.response.status).toBe(401);
    if (!team.ok) expect(team.response.status).toBe(401);
  });

  it("a member of another organization gets 403", async () => {
    state.session = { user: { id: "u1", name: "A", email: "a@x.io" } };
    state.memberships.set("o2:u1", "owner");
    state.teams.set("t1", { id: "t1", organizationId: "o1" });
    const org = await guardOrg(req(), "o1", "view");
    const team = await guardTeam(req(), "t1", "view");
    expect(org.ok).toBe(false);
    expect(team.ok).toBe(false);
    if (!team.ok) expect(team.response.status).toBe(403);
  });

  it("a player (too low a role) is refused edit with 403 but a coach passes", async () => {
    state.session = { user: { id: "u1", name: "A", email: "a@x.io" } };
    state.memberships.set("o1:u1", "player");
    state.teams.set("t1", { id: "t1", organizationId: "o1" });
    const low = await guardTeam(req(), "t1", "edit");
    expect(low.ok).toBe(false);
    if (!low.ok) expect(low.response.status).toBe(403);

    state.memberships.set("o1:u1", "coach");
    const ok = await guardTeam(req(), "t1", "edit");
    expect(ok.ok).toBe(true);
  });

  it("unknown team returns 404 for a signed-in user", async () => {
    state.session = { user: { id: "u1", name: "A", email: "a@x.io" } };
    const team = await guardTeam(req(), "missing", "view");
    expect(team.ok).toBe(false);
    if (!team.ok) expect(team.response.status).toBe(404);
  });

  it("an unowned team (no organization yet) is refused with 403", async () => {
    state.session = { user: { id: "u1", name: "A", email: "a@x.io" } };
    state.teams.set("t1", { id: "t1", organizationId: null });
    const team = await guardTeam(req(), "t1", "view");
    expect(team.ok).toBe(false);
    if (!team.ok) expect(team.response.status).toBe(403);
  });
});

describe("password hashing", () => {
  it("bcrypt round trip accepts the right password and rejects others", async () => {
    const hash = await bcrypt.hash("correct horse", 12);
    expect(hash).not.toContain("correct horse");
    expect(await bcrypt.compare("correct horse", hash)).toBe(true);
    expect(await bcrypt.compare("wrong password", hash)).toBe(false);
  });
});

describe("daily limits", () => {
  it("allows up to the limit and then refuses without leaving the counter over", async () => {
    const now = new Date("2026-12-09T10:00:00Z");
    const results = [];
    for (let i = 0; i < 3; i++) results.push(await claimDaily("u1", "explain", 2, now));
    expect(results.map((r) => r.ok)).toEqual([true, true, false]);
    // the refused call was rolled back, so the stored count is back at the limit
    const stored = [...state.usage.values()][0];
    expect(stored).toBe(2);
  });

  it("counts per UTC day", async () => {
    const a = await claimDaily("u1", "explain", 1, new Date("2026-12-09T23:00:00Z"));
    const b = await claimDaily("u1", "explain", 1, new Date("2026-12-10T01:00:00Z"));
    expect(a.ok && b.ok).toBe(true);
  });
});
