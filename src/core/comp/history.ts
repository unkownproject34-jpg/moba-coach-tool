// Per-character history (pool window + 90 days) from a player's games — pure, unit tested.

import type { Role } from "../types";
import type { CharacterHistory } from "./types";

const DAY = 86_400_000;

export interface HistoryGame {
  characterKey: string;
  role: Role | null;
  win: boolean;
  kills: number;
  deaths: number;
  assists: number;
  startedAt: Date;
}

/**
 * Builds per-character history. `games` counts the team's pool window (poolDays) and the "90"
 * fields the last 90 days. History covers max(90, poolDays) days so Comp Lab and the dashboard
 * pool agree even when a team sets a pool window longer than 90 days.
 */
export function buildHistory(
  games: HistoryGame[],
  opts: { poolDays: number; now: Date; canon?: (k: string) => string },
): { history: CharacterHistory[]; roleGames: Partial<Record<Role, number>> } {
  const windowDays = Math.max(90, opts.poolDays);
  const canon = opts.canon ?? ((k: string) => k);
  const roleGames: Partial<Record<Role, number>> = {};
  type Acc = CharacterHistory & { k: number; d: number; a: number; k90: number; d90: number; a90: number };
  const byKey = new Map<string, Acc>();
  for (const g of games) {
    const age = opts.now.getTime() - g.startedAt.getTime();
    if (age < 0 || age > windowDays * DAY) continue;
    const key = canon(g.characterKey);
    const e: Acc =
      byKey.get(key) ?? { key, games: 0, wins: 0, kda: 0, games90: 0, wins90: 0, kda90: 0, roles: [], k: 0, d: 0, a: 0, k90: 0, d90: 0, a90: 0 };
    if (age <= 90 * DAY) {
      e.games90++;
      if (g.win) e.wins90++;
      e.k90 += g.kills;
      e.d90 += g.deaths;
      e.a90 += g.assists;
      if (g.role) roleGames[g.role] = (roleGames[g.role] ?? 0) + 1;
    }
    if (age <= opts.poolDays * DAY) {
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
  return { history, roleGames };
}
