import { guardTeam } from "@/server/auth/guard";
import { connection } from "next/server";
import { db } from "@/server/db";
import { buildDashboard } from "@/server/dashboard";
import { handleError, jsonError } from "@/server/http";
import { analysisConfig } from "@/core/config";
import { isValidTimeZone } from "@/core/time";

export async function GET(req: Request, ctx: RouteContext<"/api/teams/[id]">) {
  await connection();
  const { id } = await ctx.params;
  const g = await guardTeam(req, id, "view");
  if (!g.ok) return g.response;
  const url = new URL(req.url);
  const n = Number(url.searchParams.get("n")) || analysisConfig.defaultMatchCount;
  const matchCount = Math.max(5, Math.min(100, n));
  const weekParam = url.searchParams.get("week");
  const week = weekParam ? new Date(weekParam) : undefined;
  // account=<puuid> limits to one account (default: all); scope=main|all (default main = planned role only)
  const account = url.searchParams.get("account") ?? undefined;
  const scope = url.searchParams.get("scope") === "all" ? "all" : "main";
  try {
    const dash = await buildDashboard(id, {
      matchCount,
      week: week && !isNaN(+week) ? week : undefined,
      userId: g.value.viewer.userId,
      account,
      scope,
    });
    if (!dash) return jsonError("NOT_FOUND", 404);
    return Response.json(dash);
  } catch (e) {
    return handleError(e);
  }
}

/** Update champion-pool thresholds. */
export async function PATCH(req: Request, ctx: RouteContext<"/api/teams/[id]">) {
  const { id } = await ctx.params;
  const g = await guardTeam(req, id, "edit");
  if (!g.ok) return g.response;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const data: { poolMinGames?: number; poolMinWinRate?: number; poolDays?: number; name?: string; timezone?: string } = {};
  if (body.timezone !== undefined) {
    if (!isValidTimeZone(body.timezone)) return jsonError("BAD_TIMEZONE", 400);
    data.timezone = body.timezone;
  }
  if (typeof body.poolMinGames === "number" && body.poolMinGames >= 1 && body.poolMinGames <= 100)
    data.poolMinGames = Math.round(body.poolMinGames);
  if (typeof body.poolMinWinRate === "number" && body.poolMinWinRate >= 0 && body.poolMinWinRate <= 1)
    data.poolMinWinRate = body.poolMinWinRate;
  if (typeof body.poolDays === "number" && body.poolDays >= 1 && body.poolDays <= 365) data.poolDays = Math.round(body.poolDays);
  if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim();
  try {
    const t = await db.team.update({ where: { id }, data });
    return Response.json({ id: t.id });
  } catch (e) {
    return handleError(e);
  }
}
