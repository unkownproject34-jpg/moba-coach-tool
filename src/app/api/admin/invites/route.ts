import { connection } from "next/server";
import { jsonError } from "@/server/http";
import { requirePlatformAdmin } from "@/server/auth/platform";
import { createInvite, listInvites } from "@/server/auth/invites";
import { INVITE_DEFAULT_DAYS, inviteStatus, parseInviteDays } from "@/core/auth/signup";

// Platform admins only. The code is returned once, on creation; it is never stored or listed in clear.

export async function GET(req: Request) {
  await connection();
  const guard = await requirePlatformAdmin(req);
  if (!guard.ok) return jsonError(guard.status === 401 ? "UNAUTHORIZED" : "FORBIDDEN", guard.status);
  const rows = await listInvites();
  const now = new Date();
  return Response.json(
    rows.map((r) => ({
      id: r.id,
      createdAt: r.createdAt.toISOString(),
      expiresAt: r.expiresAt.toISOString(),
      usedAt: r.usedAt?.toISOString() ?? null,
      usedByUserId: r.usedByUserId,
      note: r.note,
      status: inviteStatus(r, now),
    })),
  );
}

export async function POST(req: Request) {
  await connection();
  const guard = await requirePlatformAdmin(req);
  if (!guard.ok) return jsonError(guard.status === 401 ? "UNAUTHORIZED" : "FORBIDDEN", guard.status);
  const body = (await req.json().catch(() => null)) as { days?: unknown; note?: unknown } | null;
  const days = body?.days === undefined ? INVITE_DEFAULT_DAYS : parseInviteDays(body.days);
  if (days === null) return jsonError("BAD_REQUEST", 400);
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, 120) || null : null;
  const invite = await createInvite({ createdById: guard.viewer.userId, days, note });
  return Response.json({ code: invite.code, expiresAt: invite.expiresAt.toISOString() }, { status: 201 });
}
