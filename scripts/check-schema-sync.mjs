// Usage: npm run check:schema. Exits 1 when the Postgres schema drifts from the SQLite schema.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { syncProblems } from "./lib/schema-sync.mjs";

const migrationsDir = "prisma/postgres/migrations";
const migrationSql = existsSync(migrationsDir)
  ? readdirSync(migrationsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => readFileSync(join(migrationsDir, d.name, "migration.sql"), "utf8"))
      .join("\n")
  : "";
const problems = syncProblems({
  sqlite: readFileSync("prisma/schema.prisma", "utf8"),
  postgres: readFileSync("prisma/postgres/schema.prisma", "utf8"),
  migrationSql,
});
if (problems.length) {
  console.error("Schema drift:\n- " + problems.join("\n- "));
  process.exit(1);
}
console.log("Schemas in sync: prisma/schema.prisma and prisma/postgres/schema.prisma");
