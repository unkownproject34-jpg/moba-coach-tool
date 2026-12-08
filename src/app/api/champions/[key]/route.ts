import { resetChampion, updateChampion } from "@/server/champions";
import { handleError, jsonError } from "@/server/http";

/** Coach edits a champion's attributes (source becomes "coach"). */
export async function PATCH(req: Request, ctx: RouteContext<"/api/champions/[key]">) {
  const { key } = await ctx.params;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return jsonError("BAD_REQUEST", 400);
  try {
    if (body.reset === true) {
      const r = await resetChampion(key);
      return r ? Response.json(r) : jsonError("NOT_FOUND", 404);
    }
    return Response.json(await updateChampion(key, body));
  } catch (e) {
    return handleError(e);
  }
}
