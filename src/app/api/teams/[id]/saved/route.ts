import { guardTeam } from "@/server/auth/guard";
import { connection } from "next/server";
import { db } from "@/server/db";
import { handleError, jsonError } from "@/server/http";
import { allows } from "@/core/auth/roles";
import { briefEnv, validateBrief } from "@/core/comp/brief";
import { listChampions } from "@/server/champions";

export async function GET(req: Request, ctx: RouteContext<"/api/teams/[id]/saved">) {
  await connection();
  const { id } = await ctx.params;
  const g = await guardTeam(req, id, "view");
  if (!g.ok) return g.response;
  const kind = new URL(req.url).searchParams.get("kind");
  const rows = await db.savedComp.findMany({
    where: { teamId: id, ...(kind ? { kind } : {}) },
    orderBy: { updatedAt: "desc" },
  });
  return Response.json(rows.map((r) => ({ ...r, tags: r.tags ? r.tags.split(",") : [], state: JSON.parse(r.stateJson) })));
}

export async function POST(req: Request, ctx: RouteContext<"/api/teams/[id]/saved">) {
  const { id } = await ctx.params;
  const g = await guardTeam(req, id, "view");
  if (!g.ok) return g.response;
  const b = (await req.json().catch(() => null)) as {
    kind?: string;
    name?: string;
    notes?: string;
    tags?: string[];
    state?: unknown;
    duplicateOf?: string;
  } | null;
  if (!b) return jsonError("BAD_REQUEST", 400);
  try {
    if (b.duplicateOf) {
      const src = await db.savedComp.findFirst({ where: { id: b.duplicateOf, teamId: id } });
      if (!src) return jsonError("NOT_FOUND", 404);
      if (src.kind === "brief" && !allows(g.value.role, "edit")) return jsonError("FORBIDDEN", 403);
      const copy = await db.savedComp.create({
        data: { teamId: id, kind: src.kind, name: `${src.name} (2)`, notes: src.notes, tags: src.tags, stateJson: src.stateJson },
      });
      return Response.json(copy, { status: 201 });
    }
    const kind = b.kind ?? "";
    if (!b.name?.trim() || !["comp", "draft", "brief"].includes(kind) || b.state === undefined) return jsonError("BAD_REQUEST", 400);
    // Brief templates are kept for the whole team: editing rights are needed, and the stored brief is validated and normalised.
    let state: unknown = b.state;
    if (kind === "brief") {
      if (!allows(g.value.role, "edit")) return jsonError("FORBIDDEN", 403);
      const champions = await listChampions(g.value.team.organizationId);
      const v = validateBrief(b.state, briefEnv(Object.fromEntries(champions.map((c) => [c.key, c]))));
      if (!v.ok) return Response.json({ error: "BRIEF_INVALID", errors: v.errors }, { status: 400 });
      state = v.brief;
    }
    const row = await db.savedComp.create({
      data: {
        teamId: id,
        kind,
        name: b.name.trim().slice(0, 120),
        notes: b.notes?.trim() || null,
        tags: (b.tags ?? []).map((t) => t.trim().replace(/,/g, "")).filter(Boolean).join(","),
        stateJson: JSON.stringify(state),
      },
    });
    return Response.json(row, { status: 201 });
  } catch (e) {
    return handleError(e);
  }
}
