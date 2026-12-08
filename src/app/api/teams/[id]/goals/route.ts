import { guardTeam } from "@/server/auth/guard";
import { db } from "@/server/db";
import { jsonError, handleError } from "@/server/http";
import { weekStart } from "@/core/analytics";
import { analysisConfig } from "@/core/config";
import { GOAL_METRICS, type GoalMetric } from "@/core/types";

export async function POST(req: Request, ctx: RouteContext<"/api/teams/[id]/goals">) {
  const { id } = await ctx.params;
  const g = await guardTeam(req, id, "edit");
  if (!g.ok) return g.response;
  const b = (await req.json().catch(() => ({}))) as {
    playerId?: string;
    metric?: string;
    characterKey?: string;
    target?: number;
    week?: string;
    note?: string;
  };
  if (!b.metric || !GOAL_METRICS.includes(b.metric as GoalMetric)) return jsonError("BAD_METRIC", 400);
  if (typeof b.target !== "number" || !(b.target >= 0)) return jsonError("BAD_TARGET", 400);
  if (b.metric === "GAMES_ON_CHARACTER" && !b.characterKey?.trim()) return jsonError("CHARACTER_REQUIRED", 400);
  const member = await db.teamMember.findFirst({ where: { teamId: id, playerId: b.playerId ?? "" } });
  if (!member) return jsonError("NOT_FOUND", 404);
  const at = b.week ? new Date(b.week) : new Date();
  try {
    const goal = await db.goal.create({
      data: {
        teamId: id,
        playerId: member.playerId,
        metric: b.metric,
        characterKey: b.metric === "GAMES_ON_CHARACTER" ? b.characterKey!.trim() : null,
        target: b.target,
        weekStart: weekStart(isNaN(+at) ? new Date() : at, analysisConfig.weekUtcOffsetMinutes),
        note: b.note?.trim() || null,
      },
    });
    return Response.json(goal, { status: 201 });
  } catch (e) {
    return handleError(e);
  }
}
