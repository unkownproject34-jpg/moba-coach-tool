import "server-only";
import { PrismaClient } from "@/generated/prisma/client";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

const g = globalThis as unknown as { __prisma?: PrismaClient };

function create() {
  const adapter = new PrismaBetterSqlite3({ url: process.env.DATABASE_URL ?? "file:./dev.db" });
  return new PrismaClient({ adapter });
}

export const db: PrismaClient = g.__prisma ?? create();
if (process.env.NODE_ENV !== "production") g.__prisma = db;

/** Ensure static rows exist (one per supported game). */
let seeded: Promise<unknown> | null = null;
export function ensureSeed() {
  seeded ??= db.game.upsert({ where: { id: "lol" }, update: {}, create: { id: "lol", name: "League of Legends" } });
  return seeded;
}
