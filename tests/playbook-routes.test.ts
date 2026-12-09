// Playbook and scrim routes: anonymous 401, players can read but not write, coaches write, and a shared comp
// never carries player notes.
import { describe, it, expect, vi, beforeEach } from "vitest";

const s = vi.hoisted(() => ({
  role: null as null | string,
  comps: {} as Record<string, { id: string; kind: string; stateJson: string }>,
  scrims: [] as { id: string; teamId: string; savedCompId: string; playedAt: Date; opponent: string; won: boolean; notes: string | null }[],
  created: [] as unknown[],
}));

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/server/auth/guard", () => ({
  guardTeam: async (_req: Request, teamId: string, need: string) => {
    if (!s.role) return { ok: false as const, response: new Response(null, { status: 401 }) };
    const editable = ["coach", "owner"].includes(s.role);
    if (need === "edit" && !editable) return { ok: false as const, response: new Response(null, { status: 403 }) };
    return { ok: true as const, value: { viewer: { userId: "u1" }, role: s.role, team: { organizationId: "o1", id: teamId } } };
  },
}));
vi.mock("@/server/db", () => ({
  db: {
    savedComp: {
      findFirst: async ({ where }: { where: { id: string; kind?: string } }) => {
        const c = s.comps[where.id];
        if (!c) return null;
        if (where.kind && c.kind !== where.kind) return null;
        return c;
      },
      update: async ({ where, data }: { where: { id: string }; data: { stateJson: string } }) => {
        s.comps[where.id].stateJson = data.stateJson;
        return s.comps[where.id];
      },
    },
    scrimResult: {
      findMany: async ({ where }: { where: { savedCompId: string } }) => s.scrims.filter((x) => x.savedCompId === where.savedCompId),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        s.created.push(data);
        return { id: "new" };
      },
      findFirst: async ({ where }: { where: { id: string; teamId: string } }) => s.scrims.find((x) => x.id === where.id && x.teamId === where.teamId) ?? null,
      delete: async () => ({}),
    },
  },
}));

import * as playbookRoute from "../src/app/api/teams/[id]/saved/[savedId]/route";
import * as scrimsRoute from "../src/app/api/teams/[id]/scrims/route";
import * as scrimRoute from "../src/app/api/teams/[id]/scrims/[scrimId]/route";

const ctx = (id = "t1", extra: Record<string, string> = {}) => ({ params: Promise.resolve({ id, ...extra }) }) as never;
const send = (method: string, body?: unknown, url = "http://x") =>
  new Request(url, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json" } });

beforeEach(() => {
  s.role = "coach";
  s.comps = {
    c1: { id: "c1", kind: "comp", stateJson: JSON.stringify({ picks: [{ role: "MID", key: "Ahri" }] }) },
    d1: { id: "d1", kind: "draft", stateJson: "{}" },
  };
  s.scrims = [{ id: "s1", teamId: "t1", savedCompId: "c1", playedAt: new Date("2026-12-01T10:00:00Z"), opponent: "Rival", won: true, notes: "private note" }];
  s.created = [];
});

describe("PATCH /api/teams/[id]/saved/[savedId] (playbook)", () => {
  it("anonymous 401, player 403, coach 200", async () => {
    s.role = null;
    expect((await playbookRoute.PATCH(send("PATCH", { playbook: {} }), ctx("t1", { savedId: "c1" }))).status).toBe(401);
    s.role = "player";
    expect((await playbookRoute.PATCH(send("PATCH", { playbook: {} }), ctx("t1", { savedId: "c1" }))).status).toBe(403);
    s.role = "coach";
    expect((await playbookRoute.PATCH(send("PATCH", { playbook: { level1Plan: "Gank bot" } }), ctx("t1", { savedId: "c1" }))).status).toBe(200);
  });
  it("stores the normalised playbook and keeps the comp picks", async () => {
    await playbookRoute.PATCH(send("PATCH", { playbook: { level1Plan: "  Gank bot ", playerNotes: { p1: "tilts" }, junk: 1 } }), ctx("t1", { savedId: "c1" }));
    const stored = JSON.parse(s.comps.c1.stateJson);
    expect(stored.picks).toEqual([{ role: "MID", key: "Ahri" }]);
    expect(stored.playbook).toMatchObject({ level1Plan: "Gank bot", playerNotes: { p1: "tilts" } });
    expect(stored.playbook).not.toHaveProperty("junk");
  });
  it("only comps carry a playbook, and the comp must belong to the team", async () => {
    expect((await playbookRoute.PATCH(send("PATCH", { playbook: {} }), ctx("t1", { savedId: "d1" }))).status).toBe(400);
    expect((await playbookRoute.PATCH(send("PATCH", { playbook: {} }), ctx("t1", { savedId: "nope" }))).status).toBe(404);
  });
  it("a body without a playbook is refused", async () => {
    expect((await playbookRoute.PATCH(send("PATCH", {}), ctx("t1", { savedId: "c1" }))).status).toBe(400);
  });
});

describe("scrims", () => {
  const good = { savedCompId: "c1", playedAt: "2026-12-05T18:00:00Z", opponent: "Rival", won: false, notes: "bad fights" };

  it("a player can read the record but cannot record a scrim", async () => {
    s.role = "player";
    const res = await scrimsRoute.GET(send("GET", undefined, "http://x/api/teams/t1/scrims?savedCompId=c1"), ctx());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { record: { n: number; hidden: boolean } };
    expect(body.record).toMatchObject({ n: 1, hidden: true });
    expect((await scrimsRoute.POST(send("POST", good), ctx())).status).toBe(403);
  });

  it("a coach records a scrim; bad input is refused", async () => {
    expect((await scrimsRoute.POST(send("POST", good), ctx())).status).toBe(201);
    expect(s.created[0]).toMatchObject({ teamId: "t1", savedCompId: "c1", opponent: "Rival", won: false });
    expect((await scrimsRoute.POST(send("POST", { ...good, playedAt: "not a date" }), ctx())).status).toBe(400);
    expect((await scrimsRoute.POST(send("POST", { ...good, won: "yes" }), ctx())).status).toBe(400);
    expect((await scrimsRoute.POST(send("POST", { ...good, opponent: "x".repeat(61) }), ctx())).status).toBe(400);
    expect((await scrimsRoute.POST(send("POST", { ...good, savedCompId: "d1" }), ctx())).status).toBe(404);
  });

  it("a coach deletes only scrims of this team; a player cannot delete", async () => {
    s.role = "player";
    expect((await scrimRoute.DELETE(send("DELETE"), ctx("t1", { scrimId: "s1" }))).status).toBe(403);
    s.role = "coach";
    expect((await scrimRoute.DELETE(send("DELETE"), ctx("t1", { scrimId: "s1" }))).status).toBe(204);
    expect((await scrimRoute.DELETE(send("DELETE"), ctx("t1", { scrimId: "other" }))).status).toBe(404);
  });

  it("anonymous requests get 401 on every scrim route", async () => {
    s.role = null;
    expect((await scrimsRoute.GET(send("GET", undefined, "http://x/api/teams/t1/scrims?savedCompId=c1"), ctx())).status).toBe(401);
    expect((await scrimsRoute.POST(send("POST", good), ctx())).status).toBe(401);
    expect((await scrimRoute.DELETE(send("DELETE"), ctx("t1", { scrimId: "s1" }))).status).toBe(401);
  });
});
