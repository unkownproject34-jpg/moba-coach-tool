import { connection } from "next/server";
import { getViewer } from "@/server/auth/guard";
import { db } from "@/server/db";
import { handleError, jsonError } from "@/server/http";

export async function POST(req: Request) {
  await connection();
  const viewer = await getViewer(req);
  if (!viewer) return jsonError("UNAUTHORIZED", 401);
  try {
    await db.notification.updateMany({ where: { userId: viewer.userId, readAt: null }, data: { readAt: new Date() } });
    return new Response(null, { status: 204 });
  } catch (e) {
    return handleError(e);
  }
}
