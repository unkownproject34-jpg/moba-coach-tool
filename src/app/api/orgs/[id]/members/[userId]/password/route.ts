import { handleError, jsonError } from "@/server/http";
import { guardOrg } from "@/server/auth/guard";
import { resetPassword } from "@/server/auth/members";
import { db } from "@/server/db";

type Ctx = { params: Promise<{ id: string; userId: string }> };

/** Owner resets a member's password (signs them out everywhere). Members change their own in settings. */
export async function POST(req: Request, ctx: Ctx) {
  const { id, userId } = await ctx.params;
  const g = await guardOrg(req, id, "owner");
  if (!g.ok) return g.response;
  const b = (await req.json().catch(() => null)) as { password?: string } | null;
  if (!b?.password || b.password.length < 8) return jsonError("PASSWORD_TOO_SHORT", 400);
  const member = await db.membership.findUnique({ where: { organizationId_userId: { organizationId: id, userId } } });
  if (!member) return jsonError("NOT_FOUND", 404);
  try {
    const ok = await resetPassword(userId, b.password);
    return ok ? new Response(null, { status: 204 }) : jsonError("NOT_FOUND", 404);
  } catch (e) {
    return handleError(e);
  }
}
