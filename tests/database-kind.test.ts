// Database selection by URL scheme.
import { describe, it, expect } from "vitest";
import { databaseKind } from "@/core/database";

describe("databaseKind", () => {
  it("uses Postgres for postgres:// and postgresql:// URLs, in any case", () => {
    expect(databaseKind("postgres://u:p@host/db")).toBe("postgres");
    expect(databaseKind("postgresql://u:p@host/db?sslmode=require")).toBe("postgres");
    expect(databaseKind("  POSTGRESQL://u@h/db ")).toBe("postgres");
  });

  it("keeps SQLite for file URLs and when unset", () => {
    expect(databaseKind("file:./dev.db")).toBe("sqlite");
    expect(databaseKind(undefined)).toBe("sqlite");
    expect(databaseKind("")).toBe("sqlite");
    expect(databaseKind("mysql://h/db")).toBe("sqlite");
  });
});
