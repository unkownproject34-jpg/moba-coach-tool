import { guardTeam } from "@/server/auth/guard";
import { connection } from "next/server";
import { db } from "@/server/db";
import { handleError, jsonError } from "@/server/http";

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
      const copy = await db.savedComp.create({
        data: { teamId: id, kind: src.kind, name: `${src.name} (2)`, notes: src.notes, tags: src.tags, stateJson: src.stateJson },
      });
      return Response.json(copy, { status: 201 });
    }
    if (!b.name?.trim() || !["comp", "draft"].includes(b.kind ?? "") || b.state === undefined) return jsonError("BAD_REQUEST", 400);
    const row = await db.savedComp.create({
      data: {
        teamId: id,
        kind: b.kind!,
        name: b.name.trim().slice(0, 120),
        notes: b.notes?.trim() || null,
        tags: (b.tags ?? []).map((t) => t.trim().replace(/,/g, "")).filter(Boolean).join(","),
        stateJson: JSON.stringify(b.state),
      },
    });
    return Response.json(row, { status: 201 });
  } catch (e) {
    return handleError(e);
  }
}
