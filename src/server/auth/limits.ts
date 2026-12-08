import "server-only";
// Per-user daily counters (Claude explanations). Counted per UTC day.

import { db } from "@/server/db";

export function utcDay(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

/** Increments today's counter unless the limit is reached. */
export async function claimDaily(userId: string, kind: string, limit: number, now = new Date()) {
  const day = utcDay(now);
  const row = await db.dailyUsage.upsert({
    where: { userId_day_kind: { userId, day, kind } },
    update: { count: { increment: 1 } },
    create: { userId, day, kind, count: 1 },
  });
  if (row.count > limit) {
    await db.dailyUsage.update({ where: { id: row.id }, data: { count: { decrement: 1 } } });
    return { ok: false as const, limit };
  }
  return { ok: true as const, count: row.count, limit };
}
