import { connection } from "next/server";
import { guardTeam } from "@/server/auth/guard";
import { jsonError } from "@/server/http";
import { listChampions } from "@/server/champions";
import { loadSimilarGames, resolvePatches } from "@/server/aggregate/similar";
import { similarReport, type SimQuery } from "@/core/aggregate/similar";
import { sourceLine } from "@/core/aggregate/stats";
import { analysisConfig } from "@/core/config";
import { ROLES } from "@/core/types";

type Roles = Record<string, string | undefined>;

/** Validated request: roles must be known role names and champion keys non-empty strings. */
function parseRoles(v: unknown): Roles | null {
  if (v === undefined) return {};
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const out: Roles = {};
  for (const [role, champ] of Object.entries(v as Record<string, unknown>)) {
    if (!(ROLES as readonly string[]).includes(role)) return null;
    if (champ === undefined || champ === null || champ === "") continue;
    if (typeof champ !== "string" || champ.length > 40) return null;
    out[role] = champ;
  }
  return out;
}

/**
 * "What happened in similar games": aggregated stats only (Riot policy: no per-player data). Read-only, so view
 * rights are enough for any team member.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/teams/[id]/similar">) {
  await connection();
  const { id } = await ctx.params;
  const g = await guardTeam(req, id, "view");
  if (!g.ok) return g.response;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return jsonError("BAD_REQUEST", 400);
  const roles = parseRoles(body.roles);
  if (!roles) return jsonError("BAD_REQUEST", 400);
  const archetype = typeof body.archetype === "string" && body.archetype ? body.archetype : null;
  let enemy: SimQuery["enemy"];
  if (body.enemy !== undefined && body.enemy !== null) {
    const e = body.enemy as Record<string, unknown>;
    const enemyRoles = parseRoles(e.roles);
    if (!enemyRoles) return jsonError("BAD_REQUEST", 400);
    enemy = { roles: enemyRoles, archetype: typeof e.archetype === "string" && e.archetype ? e.archetype : null };
  }
  const patches = Array.isArray(body.patches) && body.patches.every((p) => typeof p === "string") ? (body.patches as string[]) : undefined;
  const chosen = await resolvePatches(patches);
  const attrs = Object.fromEntries((await listChampions(g.value.team.organizationId)).map((c) => [c.key, c]));
  const games = await loadSimilarGames(chosen, attrs);
  const report = similarReport(games, { roles, archetype, enemy }, {
    minSample: analysisConfig.aggregate.minSample,
    minSampleDuo: analysisConfig.aggregate.minSampleDuo,
  });
  return Response.json({ ...report, patches: chosen, source: sourceLine(report.gamesInDataset, chosen) });
}
