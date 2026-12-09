import { connection } from "next/server";
import { db } from "@/server/db";
import { jsonError, handleError } from "@/server/http";
import { requirePlatformAdmin } from "@/server/auth/platform";
import { createMember } from "@/server/auth/members";
import { MIN_PASSWORD_LENGTH } from "@/core/auth/signup";

// Platform admins create an organization and its owner account directly (invite-only installs).
// The owner gets a temporary password from the admin and should change it under Settings.

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: Request) {
  await connection();
  const guard = await requirePlatformAdmin(req);
  if (!guard.ok) return jsonError(guard.status === 401 ? "UNAUTHORIZED" : "FORBIDDEN", guard.status);
  const body = (await req.json().catch(() => null)) as
    | { name?: unknown; ownerName?: unknown; ownerEmail?: unknown; ownerPassword?: unknown }
    | null;
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 120) : "";
  const ownerEmail = typeof body?.ownerEmail === "string" ? body.ownerEmail.trim().toLowerCase() : "";
  const ownerPassword = typeof body?.ownerPassword === "string" ? body.ownerPassword : "";
  const ownerName = typeof body?.ownerName === "string" ? body.ownerName.trim().slice(0, 120) : "";
  if (!name || !EMAIL.test(ownerEmail) || ownerPassword.length < MIN_PASSWORD_LENGTH) return jsonError("BAD_REQUEST", 400);
  try {
    const member = await createMember({ email: ownerEmail, name: ownerName, password: ownerPassword });
    const org = await db.$transaction(async (tx) => {
      const count = await tx.organization.count();
      const o = await tx.organization.create({ data: { name } });
      await tx.membership.create({ data: { organizationId: o.id, userId: member.userId, role: "owner" } });
      // Same rule as POST /api/orgs: the first organization of an install takes over teams that predate accounts.
      if (count === 0) await tx.team.updateMany({ where: { organizationId: null }, data: { organizationId: o.id } });
      return o;
    });
    return Response.json({ id: org.id, name: org.name, ownerCreated: member.created }, { status: 201 });
  } catch (e) {
    return handleError(e);
  }
}
