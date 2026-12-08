import { connection } from "next/server";
import { guardTeam } from "@/server/auth/guard";
import { db } from "@/server/db";
import { handleError, jsonError } from "@/server/http";

export async function GET(req: Request, ctx: RouteContext<"/api/teams/[id]/reports/[reportId]">) {
  await connection();
  const { id, reportId } = await ctx.params;
  const g = await guardTeam(req, id, "view");
  if (!g.ok) return g.response;
  try {
    const r = await db.weeklyReport.findFirst({ where: { id: reportId, teamId: id } });
    if (!r) return jsonError("NOT_FOUND", 404);
    return Response.json({
      id: r.id,
      weekStart: r.weekStart,
      generatedAt: r.generatedAt,
      summary: r.summary,
      summarySource: r.summarySource,
      data: JSON.parse(r.dataJson),
    });
  } catch (e) {
    return handleError(e);
  }
}
