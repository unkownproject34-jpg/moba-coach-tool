// Platform admin list parsing and matching (pure).
import { describe, it, expect } from "vitest";
import { isPlatformAdmin, parseAdminEmails } from "@/core/auth/platform";

describe("parseAdminEmails", () => {
  it("splits, trims, lower-cases and drops empty entries", () => {
    expect(parseAdminEmails(" A@x.test ,, b@X.test ,")).toEqual(["a@x.test", "b@x.test"]);
  });

  it("is empty when unset or blank", () => {
    expect(parseAdminEmails(undefined)).toEqual([]);
    expect(parseAdminEmails("  ")).toEqual([]);
  });
});

describe("isPlatformAdmin", () => {
  const list = parseAdminEmails("admin@x.test");

  it("matches a listed email regardless of case and spaces", () => {
    expect(isPlatformAdmin("Admin@X.test", list)).toBe(true);
    expect(isPlatformAdmin(" admin@x.test ", list)).toBe(true);
  });

  it("refuses everyone else, and everyone when the list is empty", () => {
    expect(isPlatformAdmin("coach@x.test", list)).toBe(false);
    expect(isPlatformAdmin("", list)).toBe(false);
    expect(isPlatformAdmin("admin@x.test", [])).toBe(false);
  });
});
