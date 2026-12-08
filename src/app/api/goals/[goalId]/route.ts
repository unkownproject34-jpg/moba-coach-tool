import { db } from "@/server/db";
import { handleError } from "@/server/http";

/** Coach removes one of their own weekly goals from the dashboard. */
export async function DELETE(_req: Request, ctx: RouteContext<"/api/goals/[goalId]">) {
  const { goalId } = await ctx.params;
  try {
    await db.goal.delete({ where: { id: goalId } });
    return new Response(null, { status: 204 });
  } catch (e) {
    return handleError(e);
  }
}
