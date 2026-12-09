import { connection } from "next/server";
import { guardTeam } from "@/server/auth/guard";
import { db } from "@/server/db";
import { handleError, jsonError } from "@/server/http";
import { createShare, SHARE_KINDS, type ShareKind } from "@/server/share";

/** Active share links of the team (no tokens: they are shown only once, at creation). */
export async function GET(req: Request, ctx: RouteContext<"/api/teams/[id]/shares">) {
  await connection();
  const { id } = await ctx.params;
  const g = await guardTeam(req, id, "view");
  if (!g.ok) return g.response;
  const links = await db.shareLink.findMany({ where: { teamId: id, revokedAt: null }, orderBy: { createdAt: "desc" } });
  return Response.json(
    links.map((l) => ({
      id: l.id,
      kind: l.kind,
      targetId: l.targetId,
      createdAt: l.createdAt,
      lastViewedAt: l.lastViewedAt,
      viewCount: l.viewCount,
    })),
  );
}

/** Body: { kind, targetId, consent }. A player link needs consent = true (the player agreed). */
export async function POST(req: Request, ctx: RouteContext<"/api/teams/[id]/shares">) {
  await connection();
  const { id } = await ctx.params;
  const g = await guardTeam(req, id, "edit");
  if (!g.ok) return g.response;
  const body = (await req.json().catch(() => ({}))) as { kind?: unknown; targetId?: unknown; consent?: unknown };
  const kind = SHARE_KINDS.find((k) => k === body.kind) as ShareKind | undefined;
  if (!kind || typeof body.targetId !== "string") return jsonError("INVALID_SHARE", 400);
  if (kind === "PLAYER" && body.consent !== true) return jsonError("CONSENT_REQUIRED", 400);
  try {
    const res = await createShare({
      teamId: id,
      kind,
      targetId: body.targetId,
      createdById: g.value.viewer.userId,
      consentConfirmed: kind === "PLAYER" ? true : false,
    });
    if ("error" in res) {
      return res.error === "NOT_FOUND" ? jsonError("NOT_FOUND", 404) : jsonError("PLAYER_LINKS_DISABLED", 403);
    }
    return Response.json({ id: res.id, token: res.token }, { status: 201 });
  } catch (e) {
    return handleError(e);
  }
}
