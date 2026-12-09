// One-time copy of the local SQLite data into an empty Postgres database.
//   1. Apply the Postgres migrations to the target first:
//      npx prisma migrate deploy --config prisma/postgres/prisma.config.ts   (with DATABASE_URL = the target)
//   2. Run: TARGET_DATABASE_URL=postgresql://... npm run db:copy-to-postgres
// SOURCE_DATABASE_URL defaults to file:./dev.db. The script refuses a target that already has rows, copies parents
// before children, and checks every table's row count afterwards. Nothing is deleted on either side.
import { readFileSync } from "node:fs";
import { PrismaClient as SqliteClient } from "../src/generated/prisma/client";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient as PostgresClient } from "../src/generated/prisma-pg/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { databaseKind } from "../src/core/database";
import { dependencyOrder } from "./lib/schema-sync.mjs";

const BATCH = 100; // rows per insert; match rows can be large

async function main() {
  const sourceUrl = process.env.SOURCE_DATABASE_URL ?? "file:./dev.db";
  const targetUrl = (process.env.TARGET_DATABASE_URL ?? "").trim();
  if (databaseKind(targetUrl) !== "postgres") throw new Error("Set TARGET_DATABASE_URL to a postgres:// or postgresql:// URL.");
  if (databaseKind(sourceUrl) !== "sqlite") throw new Error("SOURCE_DATABASE_URL must be a SQLite file URL.");

  const source = new SqliteClient({ adapter: new PrismaBetterSqlite3({ url: sourceUrl }) });
  const target = new PostgresClient({ adapter: new PrismaPg(targetUrl) });
  const order = dependencyOrder(readFileSync("prisma/schema.prisma", "utf8"));
  // Prisma's delegate names: the model name with a lower-case first letter.
  const delegate = (client: unknown, model: string) => (client as Record<string, { count(): Promise<number>; findMany(): Promise<unknown[]>; createMany(a: { data: unknown[] }): Promise<unknown> }>)[model.charAt(0).toLowerCase() + model.slice(1)];

  for (const model of order) {
    const existing = await delegate(target, model).count();
    if (existing > 0) throw new Error(`Target table ${model} already has ${existing} rows. Copy only into an empty database.`);
  }

  for (const model of order) {
    const rows = await delegate(source, model).findMany();
    for (let i = 0; i < rows.length; i += BATCH) {
      await delegate(target, model).createMany({ data: rows.slice(i, i + BATCH) });
    }
    const copied = await delegate(target, model).count();
    console.log(`${model}: ${rows.length} rows read, ${copied} in target`);
    if (copied !== rows.length) throw new Error(`${model}: expected ${rows.length} rows in the target, found ${copied}.`);
  }
  console.log("Copy complete. Counts match for every table.");
  await source.$disconnect();
  await target.$disconnect();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
