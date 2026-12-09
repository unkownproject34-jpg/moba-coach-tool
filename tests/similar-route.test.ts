// /api/teams/[id]/similar: anonymous 401, bad input 400, and a report with its source line.
import { describe, it, expect, vi, beforeEach } from "vitest";

const s = vi.hoisted(() => ({ ok: true, rows: [] as unknown[], patches: ["16.23", "16.22"] }));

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
      groupBy: async () => s.patches.map((p) => ({ patch: p, _count: { _all: 1 } })),
      findMany: async () => s.rows,
    },
  },
}));

import * as route from "../src/app/api/teams/[id]/similar/route";

const ctx = { params: Promise.resolve({ id: "t1" }) };
const post = (body: unknown) =>
  route.POST(new Request("http://x", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }), ctx as never);

beforeEach(() => {
  s.ok = true;
  s.rows = [];
});

describe("POST /api/teams/[id]/similar", () => {
  it("anonymous requests get 401", async () => {
    s.ok = false;
    expect((await post({ roles: {} })).status).toBe(401);
  });

  it("rejects unknown roles and non-object bodies", async () => {
    expect((await post({ roles: { ADC: "Jinx" } })).status).toBe(400);
    expect((await post({ roles: "Jinx" })).status).toBe(400);
    expect((await route.POST(new Request("http://x", { method: "POST", body: "nope" }), ctx as never)).status).toBe(400);
  });

  it("returns levels, the patches used and a source line; hides small samples", async () => {
    s.rows = [];
    const res = await post({ roles: { MID: "Ahri" }, archetype: "engage" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { levels: { level: string; notEnoughData: boolean }[]; patches: string[]; source: string };
    expect(body.patches).toEqual(["16.23", "16.22"]);
    expect(body.levels.map((l) => l.level)).toEqual(["archetype", "duo", "matchup", "champion"]);
    expect(body.levels.every((l) => l.notEnoughData || l.level === "matchup")).toBe(true);
    expect(body.source).toBe("Based on 0 high-elo games, patch 16.22–16.23");
  });
});
