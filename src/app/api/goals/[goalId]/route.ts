import { jsonError } from "@/server/http";
import { guardTeam } from "@/server/auth/guard";
import { db } from "@/server/db";
import { handleError } from "@/server/http";

/** Coach removes one of their own weekly goals from the dashboard. */
export async function DELETE(_req: Request, ctx: RouteContext<"/api/goals/[goalId]">) {
  const { goalId } = await ctx.params;
  const row = await db.goal.findUnique({ where: { id: goalId }, select: { teamId: true } });
  if (!row) return jsonError("NOT_FOUND", 404);
  const g = await guardTeam(_req, row.teamId, "edit");
  if (!g.ok) return g.response;
  try {
    await db.goal.delete({ where: { id: goalId } });
    return new Response(null, { status: 204 });
  } catch (e) {
    return handleError(e);
  }
}
