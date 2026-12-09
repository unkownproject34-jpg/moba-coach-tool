// Owner-only dataset route: anonymous 401, player and coach 403, owner allowed.
import { describe, it, expect, vi, beforeEach } from "vitest";

const s = vi.hoisted(() => ({ user: null as null | { id: string }, role: null as null | string, paused: false }));

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/server/auth/guard", () => ({
  getViewer: async () => (s.user ? { userId: s.user.id, name: "x", email: "x@x" } : null),
}));
vi.mock("@/server/db", () => ({
  db: {
    membership: { findFirst: async () => (s.role === "owner" ? { id: "m1" } : null) },
    aggregateCollector: {
      upsert: async () => ({ id: "singleton", paused: s.paused, dayKey: "", requestsToday: 0, cursorJson: "{}", lastRunAt: null, lastError: null }),
      update: async () => ({}),
    },
    aggregateMatch: {
      groupBy: async () => [],
    },
    aggregateQueue: { groupBy: async () => [] },
  },
}));
vi.mock("@/server/aggregate/collector", () => ({
  loadCollectorState: async () => ({ paused: s.paused, dayKey: "", requestsToday: 0, lastRunAt: null, lastError: null, cursorJson: "{}" }),
}));

import * as route from "../src/app/api/admin/aggregate/route";

beforeEach(() => {
  s.user = { id: "u1" };
  s.role = "owner";
  s.paused = false;
});

const req = (method: string, body?: unknown) =>
  new Request("http://x/api/admin/aggregate", { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json" } });

describe("/api/admin/aggregate", () => {
  it("anonymous requests get 401", async () => {
    s.user = null;
    expect((await route.GET(req("GET"))).status).toBe(401);
    expect((await route.POST(req("POST", { paused: true }))).status).toBe(401);
  });

  it("a signed-in user with no owner membership gets 403 (coach or player)", async () => {
    s.role = "coach";
    expect((await route.GET(req("GET"))).status).toBe(403);
    s.role = null;
    expect((await route.POST(req("POST", { paused: true }))).status).toBe(403);
  });

  it("an owner sees the status", async () => {
    const res = await route.GET(req("GET"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { paused: boolean; platforms: string[] };
    expect(body.paused).toBe(false);
    expect(Array.isArray(body.platforms)).toBe(true);
  });

  it("an owner pauses with a boolean and a bad body is refused", async () => {
    expect((await route.POST(req("POST", { paused: "yes" }))).status).toBe(400);
    expect((await route.POST(req("POST", { paused: true }))).status).toBe(200);
  });
});
