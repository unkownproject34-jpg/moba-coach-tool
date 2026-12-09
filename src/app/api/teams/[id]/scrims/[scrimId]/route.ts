import { connection } from "next/server";
import { guardTeam } from "@/server/auth/guard";
import { db } from "@/server/db";
import { jsonError } from "@/server/http";

export async function DELETE(req: Request, ctx: RouteContext<"/api/teams/[id]/scrims/[scrimId]">) {
  await connection();
  const { id, scrimId } = await ctx.params;
  const g = await guardTeam(req, id, "edit");
  if (!g.ok) return g.response;
  const row = await db.scrimResult.findFirst({ where: { id: scrimId, teamId: id }, select: { id: true } });
  if (!row) return jsonError("NOT_FOUND", 404);
  await db.scrimResult.delete({ where: { id: scrimId } });
  return new Response(null, { status: 204 });
}
