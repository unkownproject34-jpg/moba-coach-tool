import { connection } from "next/server";
import { guardTeam } from "@/server/auth/guard";
import { db } from "@/server/db";
import { handleError, jsonError } from "@/server/http";

/** Revokes a link: the URL stops working immediately. */
export async function DELETE(req: Request, ctx: RouteContext<"/api/teams/[id]/shares/[shareId]">) {
  await connection();
  const { id, shareId } = await ctx.params;
  const g = await guardTeam(req, id, "edit");
  if (!g.ok) return g.response;
  try {
    const res = await db.shareLink.updateMany({ where: { id: shareId, teamId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (res.count === 0) return jsonError("NOT_FOUND", 404);
    return new Response(null, { status: 204 });
  } catch (e) {
    return handleError(e);
  }
}
