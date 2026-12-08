import "server-only";
// Per-player character history (30/90 days) for Comp Lab comfort and suggestions.

import { db } from "./db";
import { loadPlayerGames } from "./dashboard";
import type { PlayerPool } from "@/core/comp/types";
import { buildHistory } from "@/core/comp/history";
import type { Role } from "@/core/types";


/** Map a match championName (e.g. "FiddleSticks") to the canonical attribute key ("Fiddlesticks"). */
export function canonicalizer(keys: string[]) {
  const m = new Map(keys.map((k) => [k.toLowerCase(), k]));
  return (k: string) => m.get(k.toLowerCase()) ?? k;
}

export async function teamPools(teamId: string, attrKeys: string[], now = new Date()) {
  const team = await db.team.findUnique({
    where: { id: teamId },
    include: { members: { include: { player: true }, orderBy: { slot: "asc" } } },
  });
  if (!team) return null;
  const canon = canonicalizer(attrKeys);
  const pools: PlayerPool[] = [];
  for (const m of team.members) {
    const games = await loadPlayerGames(m.player.id);
    const { history, roleGames } = buildHistory(
      games.map((g) => ({ ...g, role: (g.role as Role | null) ?? null })),
      { poolDays: team.poolDays, now, canon },
    );
    pools.push({ playerId: m.player.id, displayName: m.player.displayName, role: (m.role as Role) ?? null, history, roleGames });
  }
  return {
    team: { id: team.id, name: team.name, platform: team.platform },
    thresholds: { minGames: team.poolMinGames, minWinRate: team.poolMinWinRate, days: team.poolDays },
    pools,
  };
}
