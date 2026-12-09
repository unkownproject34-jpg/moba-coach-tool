import "server-only";
// Writes one anonymous aggregate game. Only derived values are stored: no PUUIDs, names, or raw payloads.

import { db } from "@/server/db";
import { patchOf } from "@/core/aggregate/stats";
import type { AggGame } from "@/core/aggregate/record";

export interface AggregateMeta {
  externalId: string;
  platform: string;
  tier: string;
  queueId: number;
}

/** Returns false when the game was already stored (by another run): nothing is written twice. */
export async function storeAggregateGame(game: AggGame, meta: AggregateMeta, source: "collector" | "team"): Promise<boolean> {
  try {
    await db.aggregateMatch.create({
      data: {
        externalId: meta.externalId,
        platform: meta.platform,
        tier: meta.tier,
        queueId: meta.queueId,
        patch: patchOf(game.gameVersion),
        gameVersion: game.gameVersion,
        durationSec: game.durationSec,
        winnerSide: game.winnerSide,
        source,
        hasTimeline: game.hasTimeline,
        participants: { create: game.participants },
        events: { create: game.events.map((e) => ({ type: e.type, timestampMs: e.timestampMs, side: e.side })) },
        frames: { create: game.frames.map((f) => ({ minute: f.minute, side: f.side, gold: f.gold })) },
      },
    });
    return true;
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return false; // unique externalId: already stored
    throw e;
  }
}
