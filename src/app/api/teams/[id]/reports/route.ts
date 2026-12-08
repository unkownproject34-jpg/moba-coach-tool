import { connection } from "next/server";
import { guardTeam } from "@/server/auth/guard";
import { db } from "@/server/db";
import { handleError } from "@/server/http";

/** Weekly reports of the team, newest first (history). */
export async function GET(req: Request, ctx: RouteContext<"/api/teams/[id]/reports">) {
  await connection();
  const { id } = await ctx.params;
  const g = await guardTeam(req, id, "view");
  if (!g.ok) return g.response;
  try {
    const reports = await db.weeklyReport.findMany({
      where: { teamId: id },
      orderBy: { weekStart: "desc" },
      select: { id: true, weekStart: true, generatedAt: true, summary: true, summarySource: true },
    });
    return Response.json(reports);
  } catch (e) {
    return handleError(e);
  }
}
