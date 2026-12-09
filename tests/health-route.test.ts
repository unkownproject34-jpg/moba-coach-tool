// Health probe: 200 when the database answers, 503 without internal detail when it does not.
import { describe, it, expect, vi } from "vitest";

const s = vi.hoisted(() => ({ fail: false }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/server/db", () => ({
  db: {
    $queryRaw: async () => {
      if (s.fail) throw new Error("connect ECONNREFUSED 10.0.0.5:5432 password=secret");
      return [{ "?column?": 1 }];
    },
  },
}));

import { GET } from "../src/app/api/health/route";

describe("/api/health", () => {
  it("answers 200 while the database is reachable, never cached", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("answers 503 with no internal detail when the database fails", async () => {
    s.fail = true;
    const res = await GET();
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(text).toBe('{"ok":false}');
    expect(text).not.toContain("5432");
    s.fail = false;
  });
});
