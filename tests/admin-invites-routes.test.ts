// Platform-admin routes for invites and organizations: 401 anonymous, 403 for everyone else (including owners), 2xx for admins.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const s = vi.hoisted(() => ({ user: null as null | { id: string; email: string }, memberCreated: true }));

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/server/auth/guard", () => ({
  getViewer: async () => (s.user ? { userId: s.user.id, name: "x", email: s.user.email } : null),
}));
vi.mock("@/server/auth/members", () => ({
  createMember: async () => ({ userId: "owner1", created: s.memberCreated }),
}));
vi.mock("@/server/db", () => {
  const tx = {
    organization: { count: async () => 1, create: async () => ({ id: "org1", name: "Takım A" }) },
    membership: { create: async () => ({}) },
    team: { updateMany: async () => ({ count: 0 }) },
  };
  return {
    db: {
      ...tx,
      $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx),
      inviteCode: {
        create: async () => ({ id: "i1" }),
        findMany: async () => [
          { id: "i1", createdAt: new Date(), expiresAt: new Date(), usedAt: null, usedByUserId: null, note: null, codeHash: "SECRET" },
        ],
      },
    },
  };
});

import * as invites from "../src/app/api/admin/invites/route";
import * as orgs from "../src/app/api/admin/orgs/route";

const ADMIN = "platform.admin@example.test";

beforeEach(() => {
  process.env.PLATFORM_ADMIN_EMAILS = ADMIN;
  s.user = { id: "u1", email: ADMIN };
  s.memberCreated = true;
});
afterEach(() => {
  delete process.env.PLATFORM_ADMIN_EMAILS;
});

const req = (body?: unknown) =>
  new Request("http://x/api", { method: body === undefined ? "GET" : "POST", body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json" } });

describe("/api/admin/invites", () => {
  it("anonymous is 401 and an organization owner (not a platform admin) is 403", async () => {
    s.user = null;
    expect((await invites.GET(req())).status).toBe(401);
    expect((await invites.POST(req({ days: 7 }))).status).toBe(401);
    s.user = { id: "u2", email: "owner@example.test" };
    expect((await invites.GET(req())).status).toBe(403);
    expect((await invites.POST(req({ days: 7 }))).status).toBe(403);
  });

  it("an admin creates a code, returned once with its expiry", async () => {
    const res = await invites.POST(req({ days: 3, note: "  coach  " }));
    expect(res.status).toBe(201);
    const body = (await res.json()) as { code: string; expiresAt: string };
    expect(body.code).toMatch(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$/);
    expect(Date.parse(body.expiresAt)).toBeGreaterThan(Date.now());
  });

  it("refuses an invalid lifetime", async () => {
    expect((await invites.POST(req({ days: 0 }))).status).toBe(400);
    expect((await invites.POST(req({ days: 31 }))).status).toBe(400);
  });

  it("the admin list never includes the code hash", async () => {
    const res = await invites.GET(req());
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain("codeHash");
    expect(text).not.toContain("SECRET");
  });
});

describe("/api/admin/orgs", () => {
  const body = { name: "Takım A", ownerEmail: "owner@example.test", ownerPassword: "longenough" };

  it("is admin-only", async () => {
    s.user = null;
    expect((await orgs.POST(req(body))).status).toBe(401);
    s.user = { id: "u2", email: "owner@example.test" };
    expect((await orgs.POST(req(body))).status).toBe(403);
  });

  it("an admin creates the organization and its owner", async () => {
    const res = await orgs.POST(req(body));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: "org1", name: "Takım A", ownerCreated: true });
  });

  it("reports an existing owner account without changing its password", async () => {
    s.memberCreated = false;
    const res = await orgs.POST(req(body));
    expect(((await res.json()) as { ownerCreated: boolean }).ownerCreated).toBe(false);
  });

  it("validates the owner email, the password length and the name", async () => {
    expect((await orgs.POST(req({ ...body, ownerEmail: "nope" }))).status).toBe(400);
    expect((await orgs.POST(req({ ...body, ownerPassword: "short" }))).status).toBe(400);
    expect((await orgs.POST(req({ ...body, name: "  " }))).status).toBe(400);
  });
});
