// "What happens" in similar games (Phase 2.6 Part 3). Pure: from the similar game sides, it computes the gold
// curve, win rate by game length, first objectives, comeback and throw rates, and the most common objective order.
// Every number carries n and, for rates, a 95% Wilson interval. Below the minimum sample it is hidden.

import { rateStat, type RateStat } from "./stats";

export type ObjectiveKind = "DRAGON" | "HERALD" | "GRUB" | "TOWER" | "BARON";

/** One objective taken in the game, from the perspective of the side we look at. */
export interface HappensEvent {
  type: ObjectiveKind;
  timeSec: number;
  /** True when the side we look at took it. */
  mine: boolean;
}

/** One similar side: did it win, how long was the game, its gold lead by minute, and the objectives. */
export interface HappensSide {
  gameId: string;
  win: boolean;
  durationSec: number;
  /** Gold lead of this side at each minute (negative = behind). Missing minutes are absent. */
  goldDiff: Record<number, number>;
  events: HappensEvent[];
}

export interface HappensConfig {
  minSample: number;
  goldMinutes: number[];
  /** Games shorter than this are "early", longer than lateSec are "late". */
  earlyMaxSec: number;
  lateMinSec: number;
  /** A side is behind (ahead) at 15 when its gold lead is at most -comebackGold (at least +comebackGold). */
  comebackGold: number;
  firstAtMinute: number;
}

export interface GoldPoint {
  minute: number;
  n: number;
  /** Average gold lead of the group at that minute (null when n is 0). */
  avgDiff: number | null;
  hidden: boolean;
}

export interface GoldCurve {
  wins: GoldPoint[];
  losses: GoldPoint[];
}

function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

/** Average gold lead at each minute, separately for wins and losses. */
export function goldCurve(games: HappensSide[], cfg: HappensConfig): GoldCurve {
  const point = (group: HappensSide[], minute: number): GoldPoint => {
    const xs = group.filter((g) => g.goldDiff[minute] !== undefined).map((g) => g.goldDiff[minute]);
    return { minute, n: xs.length, avgDiff: mean(xs), hidden: xs.length < cfg.minSample };
  };
  const wins = games.filter((g) => g.win);
  const losses = games.filter((g) => !g.win);
  return {
    wins: cfg.goldMinutes.map((m) => point(wins, m)),
    losses: cfg.goldMinutes.map((m) => point(losses, m)),
  };
}

export type LengthBucket = "early" | "mid" | "late";

export function lengthBucket(durationSec: number, cfg: Pick<HappensConfig, "earlyMaxSec" | "lateMinSec">): LengthBucket {
  if (durationSec < cfg.earlyMaxSec) return "early";
  if (durationSec >= cfg.lateMinSec) return "late";
  return "mid";
}

export interface BucketStat {
  bucket: LengthBucket;
  stat: RateStat;
}

/** Win rate by game length: where this comp wins ("wins early / mid / late"). */
export function winByLength(games: HappensSide[], cfg: HappensConfig): BucketStat[] {
  const out: BucketStat[] = [];
  for (const bucket of ["early", "mid", "late"] as LengthBucket[]) {
    const sel = games.filter((g) => lengthBucket(g.durationSec, cfg) === bucket);
    out.push({ bucket, stat: rateStat(sel.filter((g) => g.win).length, sel.length, cfg.minSample) });
  }
  return out;
}

export interface FirstObjective {
  /** Label of the group ("DRAGON", "HERALD/GRUB", "TOWER", "BARON"). */
  key: string;
  /** Objectives of the group that count as this item. */
  kinds: ObjectiveKind[];
  /** Win and loss groups: how often this side took the first of the group, and when (average, seconds). */
  wins: { stat: RateStat; avgTimeSec: number | null };
  losses: { stat: RateStat; avgTimeSec: number | null };
}

export const FIRST_OBJECTIVE_GROUPS: { key: string; kinds: ObjectiveKind[] }[] = [
  { key: "DRAGON", kinds: ["DRAGON"] },
  { key: "HERALD/GRUB", kinds: ["HERALD", "GRUB"] },
  { key: "TOWER", kinds: ["TOWER"] },
  { key: "BARON", kinds: ["BARON"] },
];

/** For each group: among games where the group happened, how often this side got its first, and its average time. */
export function firstObjectives(games: HappensSide[], cfg: HappensConfig): FirstObjective[] {
  const group = (sel: HappensSide[], kinds: ObjectiveKind[]) => {
    const withGroup = sel
      .map((g) => ({ g, first: g.events.filter((e) => kinds.includes(e.type)).sort((a, b) => a.timeSec - b.timeSec)[0] }))
      .filter((x) => x.first);
    const mine = withGroup.filter((x) => x.first!.mine);
    return {
      stat: rateStat(mine.length, withGroup.length, cfg.minSample),
      avgTimeSec: mean(mine.map((x) => x.first!.timeSec)),
    };
  };
  return FIRST_OBJECTIVE_GROUPS.map(({ key, kinds }) => {
    const wins = games.filter((g) => g.win);
    const losses = games.filter((g) => !g.win);
    return { key, kinds, wins: group(wins, kinds), losses: group(losses, kinds) };
  });
}

export interface ComebackThrow {
  behindAt15: RateStat;
  /** Of the sides behind at 15, the share that won (the comeback rate). */
  comeback: RateStat;
  aheadAt15: RateStat;
  /** Of the sides ahead at 15, the share that lost (the throw rate). */
  throws: RateStat;
}

export function comebackThrow(games: HappensSide[], cfg: HappensConfig, minute = 15): ComebackThrow {
  const behind = games.filter((g) => g.goldDiff[minute] !== undefined && g.goldDiff[minute] <= -cfg.comebackGold);
  const ahead = games.filter((g) => g.goldDiff[minute] !== undefined && g.goldDiff[minute] >= cfg.comebackGold);
  const bWins = behind.filter((g) => g.win).length;
  const aLosses = ahead.filter((g) => !g.win).length;
  return {
    behindAt15: rateStat(0, behind.length, 0),
    comeback: rateStat(bWins, behind.length, cfg.minSample),
    aheadAt15: rateStat(0, ahead.length, 0),
    throws: rateStat(aLosses, ahead.length, cfg.minSample),
  };
}

export interface ObjectiveOrder {
  sequence: string;
  count: number;
  /** Share of the winning sides that followed this order (Wilson on count / wins). */
  stat: RateStat;
}

/** Most common order of the first objectives taken by the winning side (first three kinds, in time order). */
export function objectiveOrderInWins(games: HappensSide[], cfg: HappensConfig, top = 3): ObjectiveOrder[] {
  const wins = games.filter((g) => g.win);
  const counts = new Map<string, number>();
  for (const g of wins) {
    const seq: string[] = [];
    for (const e of [...g.events].filter((e) => e.mine).sort((a, b) => a.timeSec - b.timeSec)) {
      if (!seq.includes(e.type)) seq.push(e.type);
      if (seq.length === 3) break;
    }
    if (seq.length) counts.set(seq.join(" > "), (counts.get(seq.join(" > ")) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, top)
    .map(([sequence, count]) => ({ sequence, count, stat: rateStat(count, wins.length, cfg.minSample) }));
}

/** Team-internal: games where two or more of our tracked players played these champions together on one side. */
export interface TeamSide {
  matchId: string;
  win: boolean;
  players: { playerId: string | null; role: string | null; champion: string; side: number }[];
}

export function teamInternal(
  matches: { matchId: string; side: number; win: boolean; players: TeamSide["players"] }[],
  comp: Record<string, string | undefined>,
  minSample: number,
): { stat: RateStat } {
  const relevant: { win: boolean }[] = [];
  for (const m of matches) {
    const mine = m.players.filter(
      (p) => p.playerId && p.side === m.side && p.role && comp[p.role] && comp[p.role] === p.champion,
    );
    const distinct = new Set(mine.map((p) => p.playerId));
    if (distinct.size >= 2) relevant.push({ win: m.win });
  }
  return { stat: rateStat(relevant.filter((r) => r.win).length, relevant.length, minSample) };
}
