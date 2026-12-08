import { connection } from "next/server";
import { db } from "@/server/db";
import { handleError, jsonError } from "@/server/http";
import { guardOrg } from "@/server/auth/guard";
import { createMember } from "@/server/auth/members";
import { isOrgRole } from "@/core/auth/roles";

type Ctx = { params: Promise<{ id: string }> };

/** Members of an organization (owners and coaches). */
export async function GET(req: Request, ctx: Ctx) {
  await connection();
  const { id } = await ctx.params;
  const g = await guardOrg(req, id, "edit");
  if (!g.ok) return g.response;
  const rows = await db.membership.findMany({
    where: { organizationId: id },
    include: { user: { select: { id: true, name: true, email: true } } },
    orderBy: { createdAt: "asc" },
  });
  return Response.json(rows.map((m) => ({ userId: m.user.id, name: m.user.name, email: m.user.email, role: m.role })));
}

/** Owner adds a member: creates the account with a temporary password (or links an existing account). */
export async function POST(req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const g = await guardOrg(req, id, "owner");
  if (!g.ok) return g.response;
  const b = (await req.json().catch(() => null)) as { email?: string; name?: string; password?: string; role?: string } | null;
  if (!b?.email || !isOrgRole(b.role)) return jsonError("BAD_REQUEST", 400);
  try {
    const existing = await db.user.findUnique({ where: { email: b.email.trim().toLowerCase() } });
    if (!existing && (!b.password || b.password.length < 8)) return jsonError("PASSWORD_TOO_SHORT", 400);
    const { userId } = existing
      ? { userId: existing.id }
      : await createMember({ email: b.email, name: b.name ?? "", password: b.password! });
    await db.membership.upsert({
      where: { organizationId_userId: { organizationId: id, userId } },
      update: { role: b.role },
      create: { organizationId: id, userId, role: b.role },
    });
    return Response.json({ userId, role: b.role }, { status: 201 });
  } catch (e) {
    return handleError(e);
  }
}
