import { connection } from "next/server";
import { guardTeam } from "@/server/auth/guard";
import { db } from "@/server/db";
import { handleError } from "@/server/http";
import { ALERT_KINDS, type AlertKind } from "@/core/notify/rules";

/** Alert switches of the team (kind → enabled) and the inactivity threshold in days. */
export async function GET(req: Request, ctx: RouteContext<"/api/teams/[id]/alerts">) {
  await connection();
  const { id } = await ctx.params;
  const g = await guardTeam(req, id, "view");
  if (!g.ok) return g.response;
  const [prefs, team] = await Promise.all([
    db.notificationPref.findMany({ where: { teamId: id } }),
    db.team.findUnique({ where: { id }, select: { inactiveDays: true } }),
  ]);
  const enabled = Object.fromEntries(ALERT_KINDS.map((k) => [k, prefs.find((p) => p.kind === k)?.enabled ?? true]));
  return Response.json({ enabled, inactiveDays: team?.inactiveDays ?? 3 });
}

/** Body: { enabled?: { KIND: boolean }, inactiveDays?: number 1–30 }. */
export async function PUT(req: Request, ctx: RouteContext<"/api/teams/[id]/alerts">) {
  await connection();
  const { id } = await ctx.params;
  const g = await guardTeam(req, id, "edit");
  if (!g.ok) return g.response;
  const body = (await req.json().catch(() => ({}))) as { enabled?: Record<string, unknown>; inactiveDays?: unknown };
  try {
    if (body.enabled && typeof body.enabled === "object") {
      for (const kind of ALERT_KINDS) {
        const v = body.enabled[kind];
        if (typeof v !== "boolean") continue;
        await db.notificationPref.upsert({
          where: { teamId_kind: { teamId: id, kind: kind as AlertKind } },
          update: { enabled: v },
          create: { teamId: id, kind, enabled: v },
        });
      }
    }
    if (typeof body.inactiveDays === "number" && body.inactiveDays >= 1 && body.inactiveDays <= 30) {
      await db.team.update({ where: { id }, data: { inactiveDays: Math.round(body.inactiveDays) } });
    }
    return new Response(null, { status: 204 });
  } catch (e) {
    return handleError(e);
  }
}
