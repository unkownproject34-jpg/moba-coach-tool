import { connection } from "next/server";
import { db } from "@/server/db";
import { handleError } from "@/server/http";
import { analysisConfig } from "@/core/config";
import { rollVisit } from "@/core/analytics/whatsNew";
import { guardTeam } from "@/server/auth/guard";

/**
 * Record a dashboard visit for the signed-in user. Body `{ markSeen: true }` moves that user's
 * "what's new" baseline to now. Called once when the dashboard opens, before it loads.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/teams/[id]/visit">) {
  await connection();
  const { id } = await ctx.params;
  const g = await guardTeam(req, id, "view");
  if (!g.ok) return g.response;
  const body = (await req.json().catch(() => ({}))) as { markSeen?: boolean };
  try {
    const userId = g.value.viewer.userId;
    const current = await db.userTeamView.findUnique({ where: { userId_teamId: { userId, teamId: id } } });
    const now = new Date();
    const wn = analysisConfig.whatsNew;
    const next = body.markSeen
      ? { lastVisitAt: now, seenAt: now }
      : rollVisit(current ?? { lastVisitAt: null, seenAt: null }, now, wn.visitGapMinutes * 60_000, wn.firstVisitDays * 86_400_000);
    await db.userTeamView.upsert({
      where: { userId_teamId: { userId, teamId: id } },
      update: next,
      create: { userId, teamId: id, ...next },
    });
    return Response.json(next);
  } catch (e) {
    return handleError(e);
  }
}
