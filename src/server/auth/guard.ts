import "server-only";
// Route guards: every API route calls one of these first. 401 = not signed in, 403 = signed in
// but not allowed (other organization or too low a role), 404 = no such resource.

import { db } from "@/server/db";
import { jsonError } from "@/server/http";
import { allows, isOrgRole, type Need, type OrgRole } from "@/core/auth/roles";
import { auth } from "./config";

export interface Viewer {
  userId: string;
  name: string;
  email: string;
}

export async function getViewer(req: Request): Promise<Viewer | null> {
  const res = await auth.api.getSession({ headers: req.headers });
  if (!res?.user) return null;
  return { userId: res.user.id, name: res.user.name, email: res.user.email };
}

export async function roleIn(userId: string, organizationId: string): Promise<OrgRole | null> {
  const m = await db.membership.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    select: { role: true },
  });
  return m && isOrgRole(m.role) ? m.role : null;
}

/** The viewer's primary organization (oldest membership) — used when a request has no team. */
export async function primaryOrg(userId: string) {
  const m = await db.membership.findFirst({
    where: { userId },
    orderBy: { createdAt: "asc" },
    select: { organizationId: true, role: true },
  });
  return m && isOrgRole(m.role) ? { organizationId: m.organizationId, role: m.role } : null;
}

type Guarded<T> = { ok: true; value: T } | { ok: false; response: Response };

export async function guardOrg(req: Request, organizationId: string, need: Need): Promise<Guarded<{ viewer: Viewer; role: OrgRole }>> {
  const viewer = await getViewer(req);
  if (!viewer) return { ok: false, response: jsonError("UNAUTHORIZED", 401) };
  const role = await roleIn(viewer.userId, organizationId);
  if (!allows(role, need)) return { ok: false, response: jsonError("FORBIDDEN", 403) };
  return { ok: true, value: { viewer, role: role! } };
}

/** Guards a team route. Returns the team (with its organization) when access is allowed. */
export async function guardTeam(req: Request, teamId: string, need: Need) {
  const viewer = await getViewer(req);
  if (!viewer) return { ok: false as const, response: jsonError("UNAUTHORIZED", 401) };
  const team = await db.team.findUnique({ where: { id: teamId }, select: { id: true, name: true, platform: true, organizationId: true, poolMinGames: true, poolMinWinRate: true, poolDays: true, gameId: true } });
  if (!team) return { ok: false as const, response: jsonError("NOT_FOUND", 404) };
  const role = team.organizationId ? await roleIn(viewer.userId, team.organizationId) : null;
  if (!allows(role, need)) return { ok: false as const, response: jsonError("FORBIDDEN", 403) };
  return { ok: true as const, value: { viewer, role: role!, team } };
}
