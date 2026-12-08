import "server-only";
// Player accounts: a tracked player has a main account plus optional alts (other PUUIDs, maybe other
// platforms). Stats are linked to the player (playerId) and keep the account's PUUID, so analytics
// aggregate across accounts and can be filtered per account.

import { db } from "./db";
import { GAME_ID, resolveRiotId } from "@/games/lol/ingest";
import { PLATFORMS } from "@/games/lol/routing";
import { RiotNotFoundError } from "@/games/lol/riot/client";

export class AccountError extends Error {
  constructor(public code: string, public status: number) {
    super(code);
  }
}

/** Creates the main account row for players that have none yet (players created before Part B). Idempotent. */
export async function backfillMainAccounts(playerIds?: string[]) {
  const players = await db.player.findMany({
    where: { gameId: GAME_ID, ...(playerIds ? { id: { in: playerIds } } : {}), accounts: { none: {} } },
    select: { id: true, externalId: true, displayName: true, platform: true, gameId: true, lastSyncedAt: true, nameCheckedAt: true },
  });
  for (const p of players) {
    await db.playerAccount.upsert({
      where: { gameId_puuid: { gameId: p.gameId, puuid: p.externalId } },
      update: { playerId: p.id, isMain: true },
      create: {
        playerId: p.id,
        gameId: p.gameId,
        puuid: p.externalId,
        displayName: p.displayName,
        platform: p.platform,
        isMain: true,
        lastSyncedAt: p.lastSyncedAt,
        nameCheckedAt: p.nameCheckedAt,
      },
    });
  }
  return players.length;
}

export function listAccounts(playerId: string) {
  return db.playerAccount.findMany({ where: { playerId }, orderBy: [{ isMain: "desc" }, { createdAt: "asc" }] });
}

/**
 * Adds an alt account to a player by Riot ID (entered once; afterwards tracked by PUUID).
 * The alt's stored matches are linked to the player immediately; new matches come with the next sync.
 */
export async function addAccount(playerId: string, riotId: string, platform: string) {
  if (!PLATFORMS[platform]) throw new AccountError("BAD_PLATFORM", 400);
  const player = await db.player.findUnique({ where: { id: playerId }, select: { id: true, gameId: true, externalId: true } });
  if (!player) throw new AccountError("NOT_FOUND", 404);

  let resolved;
  try {
    resolved = await resolveRiotId(platform, riotId);
  } catch (e) {
    if (e instanceof RiotNotFoundError) throw new AccountError("RIOT_ID_NOT_FOUND", 404);
    throw e;
  }
  if (!resolved) throw new AccountError("INVALID_RIOT_ID", 400);

  const existing = await db.playerAccount.findUnique({
    where: { gameId_puuid: { gameId: player.gameId, puuid: resolved.puuid } },
    select: { playerId: true },
  });
  if (existing) throw new AccountError(existing.playerId === playerId ? "ACCOUNT_ALREADY_ADDED" : "ACCOUNT_IN_USE", 409);

  const account = await db.$transaction(async (tx) => {
    const a = await tx.playerAccount.create({
      data: {
        playerId,
        gameId: player.gameId,
        puuid: resolved.puuid,
        displayName: resolved.displayName,
        platform,
        isMain: false,
        nameCheckedAt: new Date(),
      },
    });
    await tx.playerMatchStats.updateMany({
      where: { playerExternalId: resolved.puuid, playerId: null },
      data: { playerId },
    });
    return a;
  });
  return account;
}

/** Removes an alt account. Its stored matches stop counting for the player (they stay in the database). */
export async function removeAccount(playerId: string, accountId: string) {
  const account = await db.playerAccount.findUnique({ where: { id: accountId } });
  if (!account || account.playerId !== playerId) throw new AccountError("NOT_FOUND", 404);
  if (account.isMain) throw new AccountError("MAIN_ACCOUNT", 409);
  await db.$transaction([
    db.playerMatchStats.updateMany({ where: { playerExternalId: account.puuid, playerId }, data: { playerId: null } }),
    db.playerAccount.delete({ where: { id: accountId } }),
  ]);
}
