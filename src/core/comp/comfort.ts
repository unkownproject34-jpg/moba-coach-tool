// Player comfort per character from Phase 1 match history.

import type { Role } from "../types";
import type { AttrMap, CharacterHistory, ComfortLabel, PlayerPool, PoolThresholds } from "./types";

/**
 * main:        ≥ 2× pool min games and ≥ min win rate (pool window)
 * comfortable: meets the pool thresholds (the Phase 1 "real pool")
 * playable:    ≥ 3 games in 90 days, or ≥ half the min games in the pool window
 * none:        otherwise
 */
export function comfortLabel(h: CharacterHistory | undefined, t: PoolThresholds): ComfortLabel {
  if (!h) return "none";
  const wr = h.games ? h.wins / h.games : 0;
  if (h.games >= 2 * t.minGames && wr >= t.minWinRate) return "main";
  if (h.games >= t.minGames && wr >= t.minWinRate) return "comfortable";
  if (h.games90 >= 3 || h.games >= Math.ceil(t.minGames / 2)) return "playable";
  return "none";
}

export const COMFORT_SCORE: Record<ComfortLabel, number> = { main: 100, comfortable: 80, playable: 50, none: 15 };

export interface PickComfort {
  role: Role;
  key: string;
  playerName: string | null;
  label: ComfortLabel;
  score: number;
  games: number;
  winRate: number | null;
  kda: number | null;
  games90: number;
  winRate90: number | null;
  kda90: number | null;
}

export function poolForRole(pools: PlayerPool[], role: Role): PlayerPool | undefined {
  return pools.find((p) => p.role === role);
}

export function pickComfort(role: Role, key: string, pools: PlayerPool[], t: PoolThresholds): PickComfort {
  const pool = poolForRole(pools, role);
  const h = pool?.history.find((x) => x.key.toLowerCase() === key.toLowerCase());
  const label = comfortLabel(h, t);
  return {
    role,
    key,
    playerName: pool?.displayName ?? null,
    label,
    score: COMFORT_SCORE[label],
    games: h?.games ?? 0,
    winRate: h && h.games ? h.wins / h.games : null,
    kda: h && h.games ? h.kda : null,
    games90: h?.games90 ?? 0,
    winRate90: h && h.games90 ? h.wins90 / h.games90 : null,
    kda90: h && h.games90 ? h.kda90 : null,
  };
}

/**
 * Characters a player can be suggested on for a role: allowed comfort labels, a known attribute
 * profile, and either the character lists the role or the player has actually played it there.
 */
export function roleCandidates(
  pool: PlayerPool | undefined,
  role: Role,
  attrs: AttrMap,
  t: PoolThresholds,
  includePlayable: boolean,
  excluded: Set<string>,
): { key: string; label: ComfortLabel }[] {
  if (!pool) return [];
  const allowed: ComfortLabel[] = includePlayable ? ["main", "comfortable", "playable"] : ["main", "comfortable"];
  return pool.history
    .map((h) => ({ h, label: comfortLabel(h, t) }))
    .filter(({ h, label }) => {
      const a = attrs[h.key];
      return (
        allowed.includes(label) &&
        a &&
        !a.needsReview &&
        !excluded.has(h.key.toLowerCase()) &&
        (a.roles.includes(role) || h.roles.includes(role))
      );
    })
    .sort((x, y) => COMFORT_SCORE[y.label] - COMFORT_SCORE[x.label] || y.h.games - x.h.games)
    .map(({ h, label }) => ({ key: h.key, label }));
}
