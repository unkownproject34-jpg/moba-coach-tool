import { guardTeam } from "@/server/auth/guard";
import { connection } from "next/server";
import { db } from "@/server/db";
import { latestJob, startSync } from "@/server/sync";
import { hasApiKey } from "@/games/lol/riot/client";
import { jsonError, handleError } from "@/server/http";
import { analysisConfig } from "@/core/config";

export async function GET(req: Request, ctx: RouteContext<"/api/teams/[id]/sync">) {
  await connection();
  const { id } = await ctx.params;
  const g = await guardTeam(req, id, "view");
  if (!g.ok) return g.response;
  return Response.json(await latestJob(id));
}

export async function POST(req: Request, ctx: RouteContext<"/api/teams/[id]/sync">) {
  const { id } = await ctx.params;
  const g = await guardTeam(req, id, "edit");
  if (!g.ok) return g.response;
  if (!hasApiKey()) return jsonError("RIOT_AUTH", 503);
  const body = (await req.json().catch(() => ({}))) as { matchCount?: number };
  const n = Number(body.matchCount) || analysisConfig.defaultMatchCount;
  const matchCount = Math.max(5, Math.min(100, n));
  try {
    if (!(await db.team.findUnique({ where: { id }, select: { id: true } }))) return jsonError("NOT_FOUND", 404);
    return Response.json(await startSync(id, matchCount), { status: 202 });
  } catch (e) {
    return handleError(e);
  }
}
