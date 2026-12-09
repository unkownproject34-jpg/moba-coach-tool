import { describe, it, expect } from "vitest";
import { BCRYPT_ROUNDS, hashPassword, LOGIN_RATE_LIMIT, verifyPassword } from "@/server/auth/policy";

describe("password hashing policy", () => {
  it("uses bcrypt with cost 12 and never stores the plain password", async () => {
    expect(BCRYPT_ROUNDS).toBe(12);
    const hash = await hashPassword("correct horse battery");
    expect(hash).toMatch(/^\$2[aby]\$12\$/);
    expect(hash).not.toContain("correct horse");
  });

  it("accepts the right password and rejects others", async () => {
    const hash = await hashPassword("correct horse battery");
    expect(await verifyPassword("correct horse battery", hash)).toBe(true);
    expect(await verifyPassword("Correct horse battery", hash)).toBe(false);
    expect(await verifyPassword("", hash)).toBe(false);
  });

  it("salts each hash, so equal passwords give different hashes", async () => {
    const a = await hashPassword("same password");
    const b = await hashPassword("same password");
    expect(a).not.toBe(b);
  });
});

describe("login rate limit policy", () => {
  it("allows 10 attempts per 10 minutes (as documented in CLAUDE.md)", () => {
    expect(LOGIN_RATE_LIMIT).toEqual({ window: 600, max: 10 });
  });
});
