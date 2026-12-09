// Platform-admin dataset route: anonymous 401; signed in but not a platform admin (including organization owners) 403;
// platform admin allowed.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const s = vi.hoisted(() => ({ user: null as null | { id: string; email: string }, paused: false }));

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/server/auth/guard", () => ({
  getViewer: async () => (s.user ? { userId: s.user.id, name: "x", email: s.user.email } : null),
}));
vi.mock("@/server/db", () => ({
  db: {
    // Owner membership exists in the mock on purpose: it must not grant access any more.
    membership: { findFirst: async () => ({ id: "m1" }) },
    aggregateCollector: {
      upsert: async () => ({ id: "singleton", paused: s.paused, dayKey: "", requestsToday: 0, cursorJson: "{}", lastRunAt: null, lastError: null }),
      update: async () => ({}),
    },
    aggregateMatch: { groupBy: async () => [] },
    aggregateQueue: { groupBy: async () => [] },
  },
}));
vi.mock("@/server/aggregate/collector", () => ({
  loadCollectorState: async () => ({ paused: s.paused, dayKey: "", requestsToday: 0, lastRunAt: null, lastError: null, cursorJson: "{}" }),
}));

import * as route from "../src/app/api/admin/aggregate/route";

const ADMIN = "platform.admin@example.test";
const OWNER = "org.owner@example.test";

beforeEach(() => {
  process.env.PLATFORM_ADMIN_EMAILS = ` ${ADMIN.toUpperCase()} , other@example.test`;
  s.user = { id: "u1", email: ADMIN };
  s.paused = false;
});
afterEach(() => {
  delete process.env.PLATFORM_ADMIN_EMAILS;
});

const req = (method: string, body?: unknown) =>
  new Request("http://x/api/admin/aggregate", { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json" } });

describe("/api/admin/aggregate (platform admins only)", () => {
  it("anonymous requests get 401", async () => {
    s.user = null;
    expect((await route.GET(req("GET"))).status).toBe(401);
    expect((await route.POST(req("POST", { paused: true }))).status).toBe(401);
  });

  it("an organization owner who is not a platform admin gets 403", async () => {
    s.user = { id: "u2", email: OWNER };
    expect((await route.GET(req("GET"))).status).toBe(403);
    expect((await route.POST(req("POST", { paused: true }))).status).toBe(403);
  });

  it("nobody is a platform admin when PLATFORM_ADMIN_EMAILS is unset", async () => {
    delete process.env.PLATFORM_ADMIN_EMAILS;
    expect((await route.GET(req("GET"))).status).toBe(403);
  });

  it("a platform admin sees the status (email matched case-insensitively)", async () => {
    const res = await route.GET(req("GET"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { paused: boolean; platforms: string[] };
    expect(body.paused).toBe(false);
    expect(Array.isArray(body.platforms)).toBe(true);
  });

  it("a platform admin pauses with a boolean; a bad body is refused", async () => {
    expect((await route.POST(req("POST", { paused: "yes" }))).status).toBe(400);
    expect((await route.POST(req("POST", { paused: true }))).status).toBe(200);
  });
});
