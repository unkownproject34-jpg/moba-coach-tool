// /api/teams/[id]/happens: anonymous 401, validation, the report shape, and what counts as a similar side.
import { describe, it, expect, vi, beforeEach } from "vitest";

const s = vi.hoisted(() => ({ ok: true }));

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/server/auth/guard", () => ({
  guardTeam: async () =>
    s.ok
      ? { ok: true as const, value: { viewer: { userId: "u1" }, role: "player", team: { organizationId: "o1" } } }
      : { ok: false as const, response: new Response(null, { status: 401 }) },
}));
vi.mock("@/server/champions", () => ({ listChampions: async () => [] }));
vi.mock("@/server/db", () => ({
  db: {
    aggregateMatch: {
      groupBy: async () => [{ patch: "16.23", _count: { _all: 1 } }],
      findMany: async () => [],
    },
    teamMember: { findMany: async () => [{ playerId: "p1" }] },
    playerMatchStats: { findMany: async () => [] },
    match: { findMany: async () => [] },
  },
}));

import * as route from "../src/app/api/teams/[id]/happens/route";
import { sideIsSimilar } from "../src/server/aggregate/happens";

const ctx = { params: Promise.resolve({ id: "t1" }) };
const post = (body: unknown) =>
  route.POST(new Request("http://x", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), ctx as never);

beforeEach(() => {
  s.ok = true;
});

describe("POST /api/teams/[id]/happens", () => {
  it("anonymous requests get 401", async () => {
    s.ok = false;
    expect((await post({ roles: {} })).status).toBe(401);
  });
  it("rejects unknown roles and bad champion names", async () => {
    expect((await post({ roles: { ADC: "Jinx" } })).status).toBe(400);
    expect((await post({ roles: { BOT: 5 } })).status).toBe(400);
    expect((await post({ roles: "Jinx" })).status).toBe(400);
  });
  it("returns the report with its source line and the sample minimums", async () => {
    const res = await post({ roles: { BOT: "Jinx", SUPPORT: "Rell" }, archetype: "engage" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ similarGames: 0, sides: 0, source: "Based on 0 high-elo games, patch 16.23", minSample: 30, minSampleDuo: 15 });
    expect(Object.keys(body)).toEqual(expect.arrayContaining(["goldCurve", "winByLength", "firstObjectives", "comebackThrow", "objectiveOrder", "teamInternal"]));
    // Aggregate numbers never identify a player (Riot policy).
    expect(JSON.stringify(body)).not.toMatch(/playerId|puuid|displayName|summonerName/i);
  });
});

describe("sideIsSimilar", () => {
  const sideOf = (champs: Record<string, string>, side = 100) =>
    Object.entries(champs).map(([role, champion]) => ({ side, role, champion, win: true }));
  it("needs enough of the comp's champions in their roles", () => {
    const input = { roles: { TOP: "Malphite", JUNGLE: "Sejuani", MID: "Ahri", BOT: "Jinx" }, archetype: null };
    const parts = sideOf({ TOP: "Malphite", JUNGLE: "Sejuani", MID: "Ahri" });
    expect(sideIsSimilar(parts, 100, input, null, 3)).toBe(true);
    expect(sideIsSimilar(sideOf({ TOP: "Malphite", MID: "Zed" }), 100, input, null, 3)).toBe(false);
  });
  it("a comp with fewer champions than the minimum needs all of them", () => {
    const input = { roles: { BOT: "Jinx", SUPPORT: "Rell" }, archetype: null };
    expect(sideIsSimilar(sideOf({ BOT: "Jinx", SUPPORT: "Rell" }), 100, input, null, 3)).toBe(true);
    expect(sideIsSimilar(sideOf({ BOT: "Jinx" }), 100, input, null, 3)).toBe(false);
  });
  it("the archetype must match when given", () => {
    const input = { roles: { BOT: "Jinx", SUPPORT: "Rell" }, archetype: "engage" };
    expect(sideIsSimilar(sideOf({ BOT: "Jinx", SUPPORT: "Rell" }), 100, input, "poke", 3)).toBe(false);
    expect(sideIsSimilar(sideOf({ BOT: "Jinx", SUPPORT: "Rell" }), 100, input, "engage", 3)).toBe(true);
  });
  it("a side with no comp champions is never similar", () => {
    expect(sideIsSimilar(sideOf({ TOP: "Gwen" }), 100, { roles: {}, archetype: null }, null, 3)).toBe(false);
  });
});
