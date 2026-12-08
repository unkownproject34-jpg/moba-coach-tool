import { connection } from "next/server";
import { getViewer } from "@/server/auth/guard";
import { db } from "@/server/db";
import { handleError, jsonError } from "@/server/http";

/** The viewer's latest notifications across teams, with the unread count. */
export async function GET(req: Request) {
  await connection();
  const viewer = await getViewer(req);
  if (!viewer) return jsonError("UNAUTHORIZED", 401);
  try {
    const [items, unread] = await Promise.all([
      db.notification.findMany({
        where: { userId: viewer.userId },
        orderBy: { createdAt: "desc" },
        take: 50,
        include: { team: { select: { name: true } } },
      }),
      db.notification.count({ where: { userId: viewer.userId, readAt: null } }),
    ]);
    return Response.json({
      unread,
      items: items.map((n) => ({
        id: n.id,
        teamId: n.teamId,
        teamName: n.team.name,
        kind: n.kind,
        messageKey: n.messageKey,
        vars: JSON.parse(n.varsJson) as Record<string, string | number>,
        readAt: n.readAt,
        createdAt: n.createdAt,
      })),
    });
  } catch (e) {
    return handleError(e);
  }
}
