import { connection } from "next/server";
import { guardTeam } from "@/server/auth/guard";
import { jsonError } from "@/server/http";
import { db } from "@/server/db";
import { listChampions } from "@/server/champions";
import { resolvePatches } from "@/server/aggregate/similar";
import { happensConfig, loadHappensSides, loadTeamInternal } from "@/server/aggregate/happens";
import { comebackThrow, firstObjectives, goldCurve, objectiveOrderInWins, winByLength } from "@/core/aggregate/happens";
import { sourceLine } from "@/core/aggregate/stats";
import { analysisConfig } from "@/core/config";
import { ROLES } from "@/core/types";

/**
 * "What happens" in similar games for one comp (Phase 2.6 Part 3). Read-only: view rights are enough. The
 * aggregate half names no player; the team-internal half counts only our own tracked players' games.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/teams/[id]/happens">) {
  await connection();
  const { id } = await ctx.params;
  const g = await guardTeam(req, id, "view");
  if (!g.ok) return g.response;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.roles !== "object" || body.roles === null || Array.isArray(body.roles)) return jsonError("BAD_REQUEST", 400);
  const roles: Record<string, string | undefined> = {};
  for (const [role, champ] of Object.entries(body.roles as Record<string, unknown>)) {
    if (!(ROLES as readonly string[]).includes(role)) return jsonError("BAD_REQUEST", 400);
    if (champ === undefined || champ === null || champ === "") continue;
    if (typeof champ !== "string" || champ.length > 40) return jsonError("BAD_REQUEST", 400);
    roles[role] = champ;
  }
  const archetype = typeof body.archetype === "string" && body.archetype ? body.archetype : null;
  const requested = Array.isArray(body.patches) && body.patches.every((p) => typeof p === "string") ? (body.patches as string[]) : undefined;
  const chosen = await resolvePatches(requested);
  const attrs = Object.fromEntries((await listChampions(g.value.team.organizationId)).map((c) => [c.key, c]));
  const input = { roles, archetype };
  const { sides, games } = await loadHappensSides(chosen, input, attrs);
  const members = await db.teamMember.findMany({ where: { teamId: id }, select: { playerId: true } });
  const internal = await loadTeamInternal(members.map((m) => m.playerId), input);
  const cfg = happensConfig();
  return Response.json({
    similarGames: games,
    sides: sides.length,
    patches: chosen,
    source: sourceLine(games, chosen),
    goldCurve: goldCurve(sides, cfg),
    winByLength: winByLength(sides, cfg),
    firstObjectives: firstObjectives(sides, cfg),
    comebackThrow: comebackThrow(sides, cfg),
    objectiveOrder: objectiveOrderInWins(sides, cfg),
    teamInternal: internal.stat,
    minSample: cfg.minSample,
    minSampleDuo: analysisConfig.aggregate.minSampleDuo,
  });
}
