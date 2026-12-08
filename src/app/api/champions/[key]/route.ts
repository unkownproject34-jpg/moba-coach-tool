import { resetChampion, updateChampion } from "@/server/champions";
import { handleError, jsonError } from "@/server/http";
import { getViewer, primaryOrg } from "@/server/auth/guard";
import { allows } from "@/core/auth/roles";

/** Coach edits a champion for their organization (override; reset removes it). */
export async function PATCH(req: Request, ctx: RouteContext<"/api/champions/[key]">) {
  const { key } = await ctx.params;
  const viewer = await getViewer(req);
  if (!viewer) return jsonError("UNAUTHORIZED", 401);
  const org = await primaryOrg(viewer.userId);
  if (!org || !allows(org.role, "edit")) return jsonError("FORBIDDEN", 403);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return jsonError("BAD_REQUEST", 400);
  try {
    if (body.reset === true) {
      const r = await resetChampion(org.organizationId, key);
      return r ? Response.json(r) : jsonError("NOT_FOUND", 404);
    }
    return Response.json(await updateChampion(org.organizationId, key, body));
  } catch (e) {
    return handleError(e);
  }
}
