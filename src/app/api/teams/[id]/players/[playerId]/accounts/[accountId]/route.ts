import { connection } from "next/server";
import { guardTeam } from "@/server/auth/guard";
import { db } from "@/server/db";
import { AccountError, removeAccount } from "@/server/accounts";
import { handleError, jsonError } from "@/server/http";

/** Remove an alt account (the main account cannot be removed). */
export async function DELETE(req: Request, ctx: RouteContext<"/api/teams/[id]/players/[playerId]/accounts/[accountId]">) {
  await connection();
  const { id, playerId, accountId } = await ctx.params;
  const g = await guardTeam(req, id, "edit");
  if (!g.ok) return g.response;
  if (!(await db.teamMember.findUnique({ where: { teamId_playerId: { teamId: id, playerId } } }))) return jsonError("NOT_FOUND", 404);
  try {
    await removeAccount(playerId, accountId);
    return new Response(null, { status: 204 });
  } catch (e) {
    if (e instanceof AccountError) return jsonError(e.code, e.status);
    return handleError(e);
  }
}
