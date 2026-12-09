// The SQLite and Postgres schemas must stay in sync, and every Postgres model must have a migration.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { dependencyOrder, modelNames, syncProblems } from "../scripts/lib/schema-sync.mjs";

const sqlite = readFileSync("prisma/schema.prisma", "utf8");
const postgres = readFileSync("prisma/postgres/schema.prisma", "utf8");
const migrationsDir = "prisma/postgres/migrations";
const migrationSql = readdirSync(migrationsDir, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => readFileSync(join(migrationsDir, d.name, "migration.sql"), "utf8"))
  .join("\n");

describe("schema sync (SQLite and Postgres)", () => {
  it("the repository's two schemas and migrations are in sync", () => {
    expect(syncProblems({ sqlite, postgres, migrationSql })).toEqual([]);
  });

  it("reports a model that exists only in SQLite", () => {
    const drift = sqlite + "\nmodel Extra {\n  id String @id\n}\n";
    const problems = syncProblems({ sqlite: drift, postgres, migrationSql });
    expect(problems.some((p) => p.startsWith("models differ"))).toBe(true);
  });

  it("reports a Postgres model with no migration", () => {
    const problems = syncProblems({ sqlite, postgres, migrationSql: migrationSql.replace('CREATE TABLE "ScrimResult"', "CREATE TABLE \"Other\"") });
    expect(problems).toContain('no CREATE TABLE "ScrimResult" in the Postgres migrations');
  });

  it("lists every model once", () => {
    const names = modelNames(sqlite);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain("InviteCode");
  });
});

describe("dependencyOrder", () => {
  it("puts parents before children, so a copy never breaks a foreign key", () => {
    const order = dependencyOrder(sqlite);
    const at = (n: string) => order.indexOf(n);
    expect(order).toHaveLength(modelNames(sqlite).length);
    expect(at("Organization")).toBeLessThan(at("Membership"));
    expect(at("User")).toBeLessThan(at("Membership"));
    expect(at("Team")).toBeLessThan(at("ScrimResult"));
    expect(at("SavedComp")).toBeLessThan(at("ScrimResult"));
    expect(at("AggregateMatch")).toBeLessThan(at("AggregateFrame"));
  });

  it("works on a small synthetic schema", () => {
    const src = `model B {\n  id String @id\n  aId String\n  a A @relation(fields: [aId], references: [id])\n}\nmodel A {\n  id String @id\n}\n`;
    expect(dependencyOrder(src)).toEqual(["A", "B"]);
  });
});
