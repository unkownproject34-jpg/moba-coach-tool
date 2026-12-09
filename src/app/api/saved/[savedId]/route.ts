import { getViewer, guardTeam } from "@/server/auth/guard";
import { db } from "@/server/db";
import { handleError, jsonError } from "@/server/http";

export async function PATCH(req: Request, ctx: RouteContext<"/api/saved/[savedId]">) {
  // Authenticate before touching the database, so anonymous callers cannot probe which ids exist.
  if (!(await getViewer(req))) return jsonError("UNAUTHORIZED", 401);
  const { savedId } = await ctx.params;
  const row = await db.savedComp.findUnique({ where: { id: savedId }, select: { teamId: true } });
  if (!row) return jsonError("NOT_FOUND", 404);
  const g = await guardTeam(req, row.teamId, "edit");
  if (!g.ok) return g.response;
  const b = (await req.json().catch(() => null)) as { name?: string; notes?: string; tags?: string[]; state?: unknown } | null;
  if (!b) return jsonError("BAD_REQUEST", 400);
  try {
    const row = await db.savedComp.update({
      where: { id: savedId },
      data: {
        ...(b.name?.trim() ? { name: b.name.trim().slice(0, 120) } : {}),
        ...(b.notes !== undefined ? { notes: b.notes?.trim() || null } : {}),
        ...(b.tags ? { tags: b.tags.map((t) => t.trim().replace(/,/g, "")).filter(Boolean).join(",") } : {}),
        ...(b.state !== undefined ? { stateJson: JSON.stringify(b.state) } : {}),
      },
    });
    return Response.json(row);
  } catch (e) {
    return handleError(e);
  }
}

/** Coach deletes one of their saved comps/drafts from the list. */
export async function DELETE(_req: Request, ctx: RouteContext<"/api/saved/[savedId]">) {
  // Authenticate before touching the database, so anonymous callers cannot probe which ids exist.
  if (!(await getViewer(_req))) return jsonError("UNAUTHORIZED", 401);
  const { savedId } = await ctx.params;
  const row = await db.savedComp.findUnique({ where: { id: savedId }, select: { teamId: true } });
  if (!row) return jsonError("NOT_FOUND", 404);
  const g = await guardTeam(_req, row.teamId, "edit");
  if (!g.ok) return g.response;
  try {
    await db.savedComp.delete({ where: { id: savedId } });
    return new Response(null, { status: 204 });
  } catch (e) {
    return handleError(e);
  }
}
