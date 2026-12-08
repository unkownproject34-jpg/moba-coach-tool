import "server-only";
// Per-player character history (30/90 days) for Comp Lab comfort and suggestions.

import { db } from "./db";
import { loadPlayerGames } from "./dashboard";
import type { CharacterHistory, PlayerPool } from "@/core/comp/types";
import type { Role } from "@/core/types";

const DAY = 86_400_000;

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
    const roleGames: Partial<Record<Role, number>> = {};
    const byKey = new Map<string, CharacterHistory & { k: number; d: number; a: number; k90: number; d90: number; a90: number }>();
    for (const g of games) {
      const age = now.getTime() - g.startedAt.getTime();
      if (age > 90 * DAY) continue;
      const key = canon(g.characterKey);
      const e =
        byKey.get(key) ??
        { key, games: 0, wins: 0, kda: 0, games90: 0, wins90: 0, kda90: 0, roles: [] as Role[], k: 0, d: 0, a: 0, k90: 0, d90: 0, a90: 0 };
      e.games90++;
      if (g.role) roleGames[g.role as Role] = (roleGames[g.role as Role] ?? 0) + 1;
      if (g.win) e.wins90++;
      e.k90 += g.kills;
      e.d90 += g.deaths;
      e.a90 += g.assists;
      if (age <= team.poolDays * DAY) {
        e.games++;
        if (g.win) e.wins++;
        e.k += g.kills;
        e.d += g.deaths;
        e.a += g.assists;
      }
      if (g.role && !e.roles.includes(g.role)) e.roles.push(g.role);
      byKey.set(key, e);
    }
    const history = [...byKey.values()].map(({ k, d, a, k90, d90, a90, ...h }) => ({
      ...h,
      kda: (k + a) / Math.max(1, d),
      kda90: (k90 + a90) / Math.max(1, d90),
    }));
    pools.push({ playerId: m.player.id, displayName: m.player.displayName, role: (m.role as Role) ?? null, history, roleGames });
  }
  return {
    team: { id: team.id, name: team.name, platform: team.platform },
    thresholds: { minGames: team.poolMinGames, minWinRate: team.poolMinWinRate, days: team.poolDays },
    pools,
  };
}
