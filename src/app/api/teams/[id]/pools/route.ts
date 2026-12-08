import { guardTeam } from "@/server/auth/guard";
import { connection } from "next/server";
import { teamPools } from "@/server/pools";
import { listChampions } from "@/server/champions";
import { handleError, jsonError } from "@/server/http";
import { explanationsEnabled } from "@/server/explain";

/** Everything the Comp Lab / draft board needs in one call. */
export async function GET(req: Request, ctx: RouteContext<"/api/teams/[id]/pools">) {
  await connection();
  const { id } = await ctx.params;
  const g = await guardTeam(req, id, "view");
  if (!g.ok) return g.response;
  try {
    const champions = await listChampions(g.value.team.organizationId);
    const data = await teamPools(id, champions.map((c) => c.key));
    if (!data) return jsonError("NOT_FOUND", 404);
    return Response.json({ ...data, champions, aiExplanations: explanationsEnabled() });
  } catch (e) {
    return handleError(e);
  }
}
