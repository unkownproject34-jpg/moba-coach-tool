import "server-only";
// One Prisma client for the app. DATABASE_URL picks the database: postgres:// / postgresql:// run on Postgres,
// anything else on local SQLite. Both generated clients come from schemas that the sync check keeps identical
// (prisma/schema.prisma and prisma/postgres/schema.prisma), so the app code is the same either way.
import { PrismaClient as SqliteClient } from "@/generated/prisma/client";
import { PrismaClient as PostgresClient } from "@/generated/prisma-pg/client";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaPg } from "@prisma/adapter-pg";
import { databaseKind, type DatabaseKind } from "@/core/database";

const g = globalThis as unknown as { __prisma?: SqliteClient };

export const dbKind: DatabaseKind = databaseKind(process.env.DATABASE_URL);

function create(): SqliteClient {
  if (dbKind === "postgres") {
    const adapter = new PrismaPg(process.env.DATABASE_URL!.trim());
    // Same models as the SQLite client (checked by tests/schema-sync.test.ts); typed as one client for the app code.
    return new PostgresClient({ adapter }) as unknown as SqliteClient;
  }
  const adapter = new PrismaBetterSqlite3({ url: process.env.DATABASE_URL ?? "file:./dev.db" });
  return new SqliteClient({ adapter });
}

export const db: SqliteClient = g.__prisma ?? create();
if (process.env.NODE_ENV !== "production") g.__prisma = db;

/** Ensure static rows exist (one per supported game). */
let seeded: Promise<unknown> | null = null;
export function ensureSeed() {
  seeded ??= db.game.upsert({ where: { id: "lol" }, update: {}, create: { id: "lol", name: "League of Legends" } });
  return seeded;
}
