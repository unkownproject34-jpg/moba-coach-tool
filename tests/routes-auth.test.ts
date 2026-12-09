// Route-level auth sweep: every API route handler is called directly.
// - Anonymous requests must get 401 on every guarded route.
// - A signed-in PLAYER (too low a role for coach/analyst work) must get 403 on team routes.
// Public routes (auth handler, icon proxy, Data Dragon meta, status, token share links) are listed explicitly.
import { describe, it, expect, vi, beforeEach } from "vitest";

const state = vi.hoisted(() => ({
  session: null as null | { user: { id: string; name: string; email: string } },
  role: null as null | string,
}));

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/server/auth/config", () => ({ auth: { api: { getSession: async () => state.session } } }));
vi.mock("@/server/db", () => {
  const anyTable = () => new Proxy({}, { get: () => async () => null });
  const tables: Record<string, unknown> = {
    membership: {
      findUnique: async () => (state.role ? { role: state.role } : null),
      findFirst: async () => null,
      // Players are not owner/coach/analyst, so the team list only includes orgs where they can view.
      findMany: async ({ where }: { where: { role: { in: string[] } } }) => (state.role && where.role.in.includes(state.role) ? [{ organizationId: "o1" }] : []),
    },
    team: {
      findMany: async () => [],
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === "t1"
          ? {
              id: "t1",
              organizationId: "o1",
              name: "T",
              platform: "TR1",
              gameId: "lol",
              timezone: "Europe/Istanbul",
              poolMinGames: 10,
              poolMinWinRate: 0.5,
              poolDays: 30,
              inactiveDays: 3,
              members: [],
              goals: [],
            }
          : null,
    },
  };
  return { db: new Proxy(tables, { get: (t, k: string) => (k in t ? t[k] : anyTable()) }) };
});

const modules = import.meta.glob("../src/app/api/**/route.ts", { eager: true }) as Record<string, Record<string, unknown>>;

// /api/health is the host probe: it returns only { ok } and never team data.
const PUBLIC = ["/api/auth/", "/api/icon/", "/api/meta/", "/api/status/", "/api/share/", "/api/health"];
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

function ctxFor(id = "t1") {
  // Every dynamic segment resolves to a value; `id` is the team/org id used by the team routes.
  return { params: Promise.resolve(new Proxy({} as Record<string, string>, { get: (_t, k) => (k === "id" ? id : "x") })) };
}

function requestFor(method: string) {
  return new Request("http://localhost/api/x", {
    method,
    headers: { "content-type": "application/json" },
    body: method === "GET" || method === "DELETE" ? undefined : "{}",
  });
}

type Handler = (req: Request, ctx: unknown) => Promise<Response>;

const guardedRoutes = Object.entries(modules)
  .filter(([path]) => !PUBLIC.some((p) => path.includes(p)))
  .flatMap(([path, mod]) => METHODS.filter((m) => typeof mod[m] === "function").map((m) => ({ path, method: m, handler: mod[m] as Handler })));

beforeEach(() => {
  state.session = null;
  state.role = null;
});

describe("anonymous requests are refused on every guarded route", () => {
  it("found the guarded route set", () => {
    expect(guardedRoutes.length).toBeGreaterThan(30);
  });

  for (const r of guardedRoutes) {
    it(`${r.method} ${r.path} → 401`, async () => {
      const res = await r.handler(requestFor(r.method), ctxFor());
      expect(res.status).toBe(401);
    });
  }
});

describe("a signed-in player cannot use coach or analyst routes", () => {
  beforeEach(() => {
    state.session = { user: { id: "u1", name: "Player", email: "p@x.io" } };
    state.role = "player";
  });

  const teamRoutes = guardedRoutes.filter((r) => r.path.includes("/api/teams/[id]"));

  for (const r of teamRoutes) {
    it(`${r.method} ${r.path} → 403`, async () => {
      const res = await r.handler(requestFor(r.method), ctxFor());
      expect(res.status).toBe(403);
    });
  }

  it("the team list shows a player no teams (200, empty)", async () => {
    const handler = modules["../src/app/api/teams/route.ts"].GET as Handler;
    const res = await handler(requestFor("GET"), {});
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });
});
