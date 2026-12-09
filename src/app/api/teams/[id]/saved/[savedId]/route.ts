import { connection } from "next/server";
import { guardTeam } from "@/server/auth/guard";
import { db } from "@/server/db";
import { jsonError } from "@/server/http";
import { normalizePlaybook } from "@/core/playbook/playbook";

/** Saves the playbook of a comp (kind "comp"). Coaches and owners only: the playbook is team strategy. */
export async function PATCH(req: Request, ctx: RouteContext<"/api/teams/[id]/saved/[savedId]">) {
  await connection();
  const { id, savedId } = await ctx.params;
  const g = await guardTeam(req, id, "edit");
  if (!g.ok) return g.response;
  const body = (await req.json().catch(() => null)) as { playbook?: unknown } | null;
  if (!body || body.playbook === undefined) return jsonError("BAD_REQUEST", 400);
  const row = await db.savedComp.findFirst({ where: { id: savedId, teamId: id } });
  if (!row) return jsonError("NOT_FOUND", 404);
  if (row.kind !== "comp") return jsonError("NOT_A_COMP", 400);
  let state: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(row.stateJson) as unknown;
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) state = parsed as Record<string, unknown>;
  } catch {
    state = {};
  }
  const playbook = normalizePlaybook(body.playbook);
  await db.savedComp.update({ where: { id: savedId }, data: { stateJson: JSON.stringify({ ...state, playbook }) } });
  return Response.json({ playbook });
}
