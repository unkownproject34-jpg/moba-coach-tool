import { connection } from "next/server";
import { briefEnv } from "@/core/comp/brief";
import { guardTeam } from "@/server/auth/guard";
import { claimDaily } from "@/server/auth/limits";
import { parseBriefText } from "@/server/brief-nl";
import { listChampions } from "@/server/champions";
import { explanationsEnabled } from "@/server/explain";
import { jsonError } from "@/server/http";

const MAX_TEXT = 1000;

/**
 * Coach text -> proposed brief (Claude, optional). Read-only, so view rights are enough. Shares the per-user
 * daily Claude budget with the explanations (kind "explain", EXPLAIN_DAILY_LIMIT).
 */
export async function POST(req: Request, ctx: RouteContext<"/api/teams/[id]/brief/parse">) {
  await connection();
  const { id } = await ctx.params;
  const g = await guardTeam(req, id, "view");
  if (!g.ok) return g.response;
  const body = (await req.json().catch(() => null)) as { text?: unknown; locale?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text || text.length > MAX_TEXT) return jsonError("BAD_REQUEST", 400);
  if (!explanationsEnabled()) return Response.json({ status: "disabled" });
  const quota = await claimDaily(g.value.viewer.userId, "explain", Number(process.env.EXPLAIN_DAILY_LIMIT) || 30);
  if (!quota.ok) return jsonError("RATE_LIMITED", 429, { limit: quota.limit });
  const champions = await listChampions(g.value.team.organizationId);
  const env = briefEnv(Object.fromEntries(champions.map((c) => [c.key, c])));
  const outcome = await parseBriefText(text, body?.locale === "en" ? "en" : "tr", env);
  return Response.json(outcome);
}
