import { db } from "@/server/db";
import { handleError, jsonError } from "@/server/http";
import { guardOrg } from "@/server/auth/guard";
import { isOrgRole } from "@/core/auth/roles";

type Ctx = { params: Promise<{ id: string; userId: string }> };

async function ownersLeftWithout(orgId: string, userId: string) {
  const owners = await db.membership.count({ where: { organizationId: orgId, role: "owner", NOT: { userId } } });
  return owners === 0;
}

/** Owner changes a member's role. The last owner cannot be demoted. */
export async function PATCH(req: Request, ctx: Ctx) {
  const { id, userId } = await ctx.params;
  const g = await guardOrg(req, id, "owner");
  if (!g.ok) return g.response;
  const b = (await req.json().catch(() => null)) as { role?: string } | null;
  if (!isOrgRole(b?.role)) return jsonError("BAD_REQUEST", 400);
  if (b.role !== "owner" && (await ownersLeftWithout(id, userId)) && (await db.membership.findFirst({ where: { organizationId: id, userId, role: "owner" } }))) {
    return jsonError("LAST_OWNER", 409);
  }
  try {
    await db.membership.update({ where: { organizationId_userId: { organizationId: id, userId } }, data: { role: b.role } });
    return Response.json({ userId, role: b.role });
  } catch (e) {
    return handleError(e);
  }
}

/** Owner removes a member. The last owner cannot be removed. */
export async function DELETE(req: Request, ctx: Ctx) {
  const { id, userId } = await ctx.params;
  const g = await guardOrg(req, id, "owner");
  if (!g.ok) return g.response;
  if ((await db.membership.findFirst({ where: { organizationId: id, userId, role: "owner" } })) && (await ownersLeftWithout(id, userId))) {
    return jsonError("LAST_OWNER", 409);
  }
  await db.membership.deleteMany({ where: { organizationId: id, userId } });
  return new Response(null, { status: 204 });
}
