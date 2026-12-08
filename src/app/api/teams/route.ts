import { connection } from "next/server";
import { getViewer, primaryOrg } from "@/server/auth/guard";
import { allows } from "@/core/auth/roles";
import { db, ensureSeed } from "@/server/db";
import { handleError, jsonError } from "@/server/http";
import { GAME_ID, resolveRiotId } from "@/games/lol/ingest";
import { defaultPlatform, parseRiotId, PLATFORMS } from "@/games/lol/routing";
import { ROLES } from "@/core/types";
import { RiotNotFoundError } from "@/games/lol/riot/client";
import { backfillMainAccounts } from "@/server/accounts";

export async function GET(req: Request) {
  await connection();
  const viewer = await getViewer(req);
  if (!viewer) return jsonError("UNAUTHORIZED", 401);
  const orgIds = (
    await db.membership.findMany({ where: { userId: viewer.userId, role: { in: ["owner", "coach", "analyst"] } }, select: { organizationId: true } })
  ).map((m) => m.organizationId);
  const teams = await db.team.findMany({
    where: { organizationId: { in: orgIds } },
    orderBy: { createdAt: "desc" },
    include: { members: { include: { player: { select: { displayName: true } } }, orderBy: { slot: "asc" } } },
  });
  return Response.json(
    teams.map((t) => ({
      id: t.id,
      name: t.name,
      platform: t.platform,
      createdAt: t.createdAt,
      players: t.members.map((m) => ({ displayName: m.player.displayName, role: m.role })),
    })),
  );
}

interface CreateBody {
  name?: string;
  platform?: string;
  players?: { riotId?: string; role?: string }[];
}

export async function POST(req: Request) {
  const viewer = await getViewer(req);
  if (!viewer) return jsonError("UNAUTHORIZED", 401);
  const org = await primaryOrg(viewer.userId);
  if (!org || !allows(org.role, "edit")) return jsonError("FORBIDDEN", 403);
  let body: CreateBody;
  try {
    body = await req.json();
  } catch {
    return jsonError("BAD_REQUEST", 400);
  }
  const name = body.name?.trim();
  const platform = (body.platform ?? defaultPlatform()).toUpperCase();
  const entries = (body.players ?? []).filter((p) => p.riotId?.trim());
  if (!name) return jsonError("TEAM_NAME_REQUIRED", 400);
  if (!PLATFORMS[platform]) return jsonError("BAD_PLATFORM", 400);
  if (entries.length < 1 || entries.length > 10) return jsonError("PLAYER_COUNT", 400);

  const invalid = entries.map((p, i) => (parseRiotId(p.riotId!) ? -1 : i)).filter((i) => i >= 0);
  if (invalid.length) return jsonError("INVALID_RIOT_ID", 400, { indexes: invalid });

  try {
    await ensureSeed();
    const resolved: { puuid: string; displayName: string; role: string | null }[] = [];
    const notFound: number[] = [];
    for (const [i, p] of entries.entries()) {
      try {
        const acc = await resolveRiotId(platform, p.riotId!);
        const role = p.role && (ROLES as readonly string[]).includes(p.role) ? p.role : null;
        if (acc) resolved.push({ ...acc, role });
      } catch (e) {
        if (e instanceof RiotNotFoundError) notFound.push(i);
        else throw e;
      }
    }
    if (notFound.length) return jsonError("RIOT_ID_NOT_FOUND", 404, { indexes: notFound });
    if (new Set(resolved.map((r) => r.puuid)).size !== resolved.length) return jsonError("DUPLICATE_PLAYER", 400);

    const playerIds: string[] = [];
    const team = await db.$transaction(async (tx) => {
      const t = await tx.team.create({ data: { name, platform, gameId: GAME_ID, organizationId: org.organizationId } });
      for (const [slot, r] of resolved.entries()) {
        const player = await tx.player.upsert({
          where: { gameId_externalId: { gameId: GAME_ID, externalId: r.puuid } },
          update: { displayName: r.displayName, platform },
          create: { gameId: GAME_ID, externalId: r.puuid, displayName: r.displayName, platform },
        });
        await tx.teamMember.create({ data: { teamId: t.id, playerId: player.id, role: r.role, slot } });
        playerIds.push(player.id);
      }
      return t;
    });
    await backfillMainAccounts(playerIds);
    return Response.json({ id: team.id }, { status: 201 });
  } catch (e) {
    return handleError(e);
  }
}
