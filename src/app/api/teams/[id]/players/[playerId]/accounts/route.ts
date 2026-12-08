import { connection } from "next/server";
import { guardTeam } from "@/server/auth/guard";
import { db } from "@/server/db";
import { AccountError, addAccount, listAccounts } from "@/server/accounts";
import { handleError, jsonError } from "@/server/http";
import { PLATFORMS } from "@/games/lol/routing";

/** Accounts (main + alts) of a player on this team. */
export async function GET(req: Request, ctx: RouteContext<"/api/teams/[id]/players/[playerId]/accounts">) {
  await connection();
  const { id, playerId } = await ctx.params;
  const g = await guardTeam(req, id, "view");
  if (!g.ok) return g.response;
  if (!(await db.teamMember.findUnique({ where: { teamId_playerId: { teamId: id, playerId } } }))) return jsonError("NOT_FOUND", 404);
  return Response.json(await listAccounts(playerId));
}

/** Add an alt account by Riot ID. Body: { riotId, platform? } (platform defaults to the team's). */
export async function POST(req: Request, ctx: RouteContext<"/api/teams/[id]/players/[playerId]/accounts">) {
  await connection();
  const { id, playerId } = await ctx.params;
  const g = await guardTeam(req, id, "edit");
  if (!g.ok) return g.response;
  if (!(await db.teamMember.findUnique({ where: { teamId_playerId: { teamId: id, playerId } } }))) return jsonError("NOT_FOUND", 404);
  const body = (await req.json().catch(() => ({}))) as { riotId?: unknown; platform?: unknown };
  const riotId = typeof body.riotId === "string" ? body.riotId.trim() : "";
  if (!riotId) return jsonError("INVALID_RIOT_ID", 400);
  const platform = typeof body.platform === "string" && PLATFORMS[body.platform] ? body.platform : g.value.team.platform;
  try {
    const account = await addAccount(playerId, riotId, platform);
    return Response.json(account, { status: 201 });
  } catch (e) {
    if (e instanceof AccountError) return jsonError(e.code, e.status);
    return handleError(e);
  }
}
