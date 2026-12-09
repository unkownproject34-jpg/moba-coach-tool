import { connection } from "next/server";
import { handleError, jsonError } from "@/server/http";
import { buildSharePayload, resolveShare } from "@/server/share";

/** Public: the read-only payload of a share link. No account; unknown and revoked links both return 404. */
export async function GET(_req: Request, ctx: RouteContext<"/api/share/[token]">) {
  await connection();
  const { token } = await ctx.params;
  try {
    const link = await resolveShare(token);
    if (link === "PLAYER_LINKS_DISABLED") return jsonError("PLAYER_LINKS_DISABLED", 403);
    if (!link) return jsonError("NOT_FOUND", 404);
    const payload = await buildSharePayload(link);
    if (!payload) return jsonError("NOT_FOUND", 404);
    return Response.json(payload, { headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" } });
  } catch (e) {
    return handleError(e);
  }
}
