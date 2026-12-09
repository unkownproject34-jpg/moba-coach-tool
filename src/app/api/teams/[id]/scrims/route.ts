import { connection } from "next/server";
import { guardTeam } from "@/server/auth/guard";
import { db } from "@/server/db";
import { jsonError } from "@/server/http";
import { scrimRecord } from "@/core/playbook/playbook";
const SCRIM_MIN_SAMPLE = 5;

const MAX_OPPONENT = 60;
const MAX_NOTES = 500;

/** Scrim results for one saved comp, with the coach's own record. Viewing needs view rights, recording needs edit. */
export async function GET(req: Request, ctx: RouteContext<"/api/teams/[id]/scrims">) {
  await connection();
  const { id } = await ctx.params;
  const g = await guardTeam(req, id, "view");
  if (!g.ok) return g.response;
  const savedCompId = new URL(req.url).searchParams.get("savedCompId");
  if (!savedCompId) return jsonError("BAD_REQUEST", 400);
  const rows = await db.scrimResult.findMany({
    where: { teamId: id, savedCompId },
    orderBy: { playedAt: "desc" },
    select: { id: true, playedAt: true, opponent: true, won: true, notes: true },
  });
  const record = scrimRecord(rows, SCRIM_MIN_SAMPLE);
  return Response.json({
    scrims: rows.map((r) => ({ ...r, playedAt: r.playedAt.toISOString() })),
    record: { n: record.n, wins: record.wins, rate: record.stat.rate, low: record.stat.low, high: record.stat.high, hidden: record.stat.hidden },
  });
}

export async function POST(req: Request, ctx: RouteContext<"/api/teams/[id]/scrims">) {
  await connection();
  const { id } = await ctx.params;
  const g = await guardTeam(req, id, "edit");
  if (!g.ok) return g.response;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return jsonError("BAD_REQUEST", 400);
  const playedAt = typeof b.playedAt === "string" ? new Date(b.playedAt) : null;
  const opponent = typeof b.opponent === "string" ? b.opponent.trim() : "";
  const notes = typeof b.notes === "string" ? b.notes.trim() : "";
  if (!playedAt || Number.isNaN(playedAt.getTime()) || !opponent || opponent.length > MAX_OPPONENT || notes.length > MAX_NOTES || typeof b.won !== "boolean") {
    return jsonError("BAD_REQUEST", 400);
  }
  if (typeof b.savedCompId !== "string") return jsonError("BAD_REQUEST", 400);
  const comp = await db.savedComp.findFirst({ where: { id: b.savedCompId, teamId: id, kind: "comp" }, select: { id: true } });
  if (!comp) return jsonError("NOT_FOUND", 404);
  const row = await db.scrimResult.create({
    data: { teamId: id, savedCompId: comp.id, playedAt, opponent, won: b.won, notes: notes || null },
    select: { id: true },
  });
  return Response.json({ id: row.id }, { status: 201 });
}
