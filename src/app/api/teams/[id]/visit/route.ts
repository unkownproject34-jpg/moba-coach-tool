import { db } from "@/server/db";
import { handleError, jsonError } from "@/server/http";
import { analysisConfig } from "@/core/config";
import { rollVisit } from "@/core/analytics/whatsNew";

/**
 * Record a dashboard visit. Body `{ markSeen: true }` moves the "what's new" baseline to now.
 * Called once when the dashboard opens, before it loads.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/teams/[id]/visit">) {
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { markSeen?: boolean };
  try {
    const team = await db.team.findUnique({ where: { id }, select: { lastVisitAt: true, seenAt: true } });
    if (!team) return jsonError("NOT_FOUND", 404);
    const now = new Date();
    const wn = analysisConfig.whatsNew;
    const next = body.markSeen
      ? { lastVisitAt: now, seenAt: now }
      : rollVisit(team, now, wn.visitGapMinutes * 60_000, wn.firstVisitDays * 86_400_000);
    await db.team.update({ where: { id }, data: next });
    return Response.json(next);
  } catch (e) {
    return handleError(e);
  }
}
