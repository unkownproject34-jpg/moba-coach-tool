import { connection } from "next/server";
import { db } from "@/server/db";
import { handleError, jsonError } from "@/server/http";
import { getViewer } from "@/server/auth/guard";

/** The viewer's organizations with their role. */
export async function GET(req: Request) {
  await connection();
  const viewer = await getViewer(req);
  if (!viewer) return jsonError("UNAUTHORIZED", 401);
  const rows = await db.membership.findMany({
    where: { userId: viewer.userId },
    include: { organization: { select: { id: true, name: true } } },
    orderBy: { createdAt: "asc" },
  });
  return Response.json(rows.map((m) => ({ id: m.organization.id, name: m.organization.name, role: m.role })));
}

/**
 * Create an organization; the creator becomes its owner. The very first organization of an install
 * also takes over teams that predate accounts (organizationId null).
 */
export async function POST(req: Request) {
  const viewer = await getViewer(req);
  if (!viewer) return jsonError("UNAUTHORIZED", 401);
  const body = (await req.json().catch(() => null)) as { name?: string } | null;
  const name = body?.name?.trim().slice(0, 120);
  if (!name) return jsonError("BAD_REQUEST", 400);
  try {
    const org = await db.$transaction(async (tx) => {
      const count = await tx.organization.count();
      const o = await tx.organization.create({ data: { name } });
      await tx.membership.create({ data: { organizationId: o.id, userId: viewer.userId, role: "owner" } });
      if (count === 0) await tx.team.updateMany({ where: { organizationId: null }, data: { organizationId: o.id } });
      return o;
    });
    return Response.json({ id: org.id, name: org.name, role: "owner" }, { status: 201 });
  } catch (e) {
    return handleError(e);
  }
}
