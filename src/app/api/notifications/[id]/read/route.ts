import { connection } from "next/server";
import { getViewer } from "@/server/auth/guard";
import { db } from "@/server/db";
import { handleError, jsonError } from "@/server/http";

export async function POST(req: Request, ctx: RouteContext<"/api/notifications/[id]/read">) {
  await connection();
  const { id } = await ctx.params;
  const viewer = await getViewer(req);
  if (!viewer) return jsonError("UNAUTHORIZED", 401);
  try {
    // Only the recipient can mark a notification read.
    const res = await db.notification.updateMany({ where: { id, userId: viewer.userId }, data: { readAt: new Date() } });
    if (res.count === 0) return jsonError("NOT_FOUND", 404);
    return new Response(null, { status: 204 });
  } catch (e) {
    return handleError(e);
  }
}
