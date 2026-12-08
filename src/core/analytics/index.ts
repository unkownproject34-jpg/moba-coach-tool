// Pure, game-agnostic analytics over PlayerGame lists. No I/O here.

import type { DeathEvent, GoalMetric, PlayerGame, Role } from "../types";
import type { FormConfig, PoolThresholds } from "../config";

const DAY = 86_400_000;

// ---- summary --------------------------------------------------------------

export interface Summary {
  games: number;
  wins: number;
  winRate: number | null;
  kills: number;
  deaths: number;
  assists: number;
  /** (K + A) / max(1, D) over all games */
  kda: number | null;
  csPerMin: number | null;
  visionAvg: number | null;
  visionPerMin: number | null;
  roles: { role: Role | "UNKNOWN"; games: number }[];
}

export function summarize(games: PlayerGame[]): Summary {
  const n = games.length;
  const sum = (f: (g: PlayerGame) => number) => games.reduce((a, g) => a + f(g), 0);
  const k = sum((g) => g.kills);
  const d = sum((g) => g.deaths);
  const a = sum((g) => g.assists);
  const wins = games.filter((g) => g.win).length;
  const minutes = sum((g) => g.durationSec) / 60;
  const withVision = games.filter((g) => g.visionScore !== null);
  const visionMinutes = withVision.reduce((acc, g) => acc + g.durationSec / 60, 0);
  const vision = withVision.reduce((acc, g) => acc + (g.visionScore ?? 0), 0);

  const roleCount = new Map<Role | "UNKNOWN", number>();
  for (const g of games) roleCount.set(g.role ?? "UNKNOWN", (roleCount.get(g.role ?? "UNKNOWN") ?? 0) + 1);

  return {
    games: n,
    wins,
    winRate: n ? wins / n : null,
    kills: n ? k / n : 0,
    deaths: n ? d / n : 0,
    assists: n ? a / n : 0,
    kda: n ? (k + a) / Math.max(1, d) : null,
    csPerMin: minutes > 0 ? sum((g) => g.cs) / minutes : null,
    visionAvg: withVision.length ? vision / withVision.length : null,
    visionPerMin: visionMinutes > 0 ? vision / visionMinutes : null,
    roles: [...roleCount.entries()].map(([role, games]) => ({ role, games })).sort((x, y) => y.games - x.games),
  };
}

// ---- champion pool --------------------------------------------------------

export interface PoolEntry {
  characterKey: string;
  games: number;
  wins: number;
  winRate: number;
  kda: number;
  csPerMin: number | null;
  inPool: boolean;
}

export function championPool(games: PlayerGame[], t: PoolThresholds, now: Date): PoolEntry[] {
  const since = now.getTime() - t.days * DAY;
  const byChar = new Map<string, PlayerGame[]>();
  for (const g of games) {
    if (g.startedAt.getTime() < since) continue;
    const list = byChar.get(g.characterKey) ?? [];
    list.push(g);
    byChar.set(g.characterKey, list);
  }
  return [...byChar.entries()]
    .map(([characterKey, list]) => {
      const s = summarize(list);
      const winRate = s.winRate ?? 0;
      return {
        characterKey,
        games: s.games,
        wins: s.wins,
        winRate,
        kda: s.kda ?? 0,
        csPerMin: s.csPerMin,
        inPool: s.games >= t.minGames && winRate >= t.minWinRate,
      };
    })
    .sort((a, b) => Number(b.inPool) - Number(a.inPool) || b.games - a.games || b.winRate - a.winRate);
}

// ---- form -----------------------------------------------------------------

export type FormMetric = "winRate" | "kda" | "csPerMin";

export interface FormResult {
  recent: Summary;
  baseline: Summary;
  enoughData: boolean;
  drops: { metric: FormMetric; recent: number; baseline: number }[];
}

export function formTracking(games: PlayerGame[], cfg: FormConfig, now: Date): FormResult {
  const t = now.getTime();
  const recentFrom = t - cfg.recentDays * DAY;
  const baseFrom = recentFrom - cfg.baselineDays * DAY;
  const recent = summarize(games.filter((g) => g.startedAt.getTime() >= recentFrom && g.startedAt.getTime() <= t));
  const baseline = summarize(
    games.filter((g) => g.startedAt.getTime() >= baseFrom && g.startedAt.getTime() < recentFrom),
  );
  const enoughData = recent.games >= cfg.minRecentGames && baseline.games >= cfg.minBaselineGames;
  const drops: FormResult["drops"] = [];
  if (enoughData) {
    if (recent.winRate! <= baseline.winRate! - cfg.winRateDropPp)
      drops.push({ metric: "winRate", recent: recent.winRate!, baseline: baseline.winRate! });
    if (baseline.kda! > 0 && recent.kda! <= baseline.kda! * (1 - cfg.kdaDropRatio))
      drops.push({ metric: "kda", recent: recent.kda!, baseline: baseline.kda! });
    if (
      recent.csPerMin !== null &&
      baseline.csPerMin !== null &&
      baseline.csPerMin > 0 &&
      recent.csPerMin <= baseline.csPerMin * (1 - cfg.csPerMinDropRatio)
    )
      drops.push({ metric: "csPerMin", recent: recent.csPerMin, baseline: baseline.csPerMin });
  }
  return { recent, baseline, enoughData, drops };
}

// ---- early game -----------------------------------------------------------

export interface EarlyGameResult {
  /** Games with timeline data */
  games: number;
  deaths: number;
  avgDeaths: number | null;
  /** Share of games with at least one early death */
  gamesWithDeathRate: number | null;
  soloDeaths: number;
  /** Deaths per minute bucket: index i = minute [i, i+1) */
  byMinute: number[];
  avgFirstDeathMs: number | null;
}

export function earlyGame(games: PlayerGame[], cutoffMinutes: number): EarlyGameResult {
  const cutoff = cutoffMinutes * 60_000;
  const withTl = games.filter((g) => g.deathsTimeline !== null);
  const byMinute = Array.from({ length: cutoffMinutes }, () => 0);
  let deaths = 0;
  let solo = 0;
  let gamesWithDeath = 0;
  const firsts: number[] = [];
  for (const g of withTl) {
    const early = (g.deathsTimeline as DeathEvent[]).filter((d) => d.timestampMs < cutoff);
    if (early.length) {
      gamesWithDeath++;
      firsts.push(Math.min(...early.map((d) => d.timestampMs)));
    }
    for (const d of early) {
      deaths++;
      if (d.solo) solo++;
      byMinute[Math.floor(d.timestampMs / 60_000)]++;
    }
  }
  const n = withTl.length;
  return {
    games: n,
    deaths,
    avgDeaths: n ? deaths / n : null,
    gamesWithDeathRate: n ? gamesWithDeath / n : null,
    soloDeaths: solo,
    byMinute,
    avgFirstDeathMs: firsts.length ? firsts.reduce((a, b) => a + b, 0) / firsts.length : null,
  };
}

// ---- weekly goals ---------------------------------------------------------

/** Monday 00:00 in a fixed UTC offset, returned as a UTC instant. */
export function weekStart(at: Date, utcOffsetMinutes: number): Date {
  const local = new Date(at.getTime() + utcOffsetMinutes * 60_000);
  const dow = (local.getUTCDay() + 6) % 7; // Monday = 0
  const mondayLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - dow);
  return new Date(mondayLocal - utcOffsetMinutes * 60_000);
}

export interface GoalInput {
  metric: GoalMetric;
  characterKey?: string | null;
  target: number;
  weekStart: Date;
}

export interface GoalProgress {
  value: number | null;
  /** 0..1 */
  ratio: number;
  achieved: boolean;
  /** true for "at most" goals (e.g. early deaths) */
  lowerIsBetter: boolean;
  games: number;
}

export function goalProgress(goal: GoalInput, games: PlayerGame[], cutoffMinutes = 15): GoalProgress {
  const from = goal.weekStart.getTime();
  const to = from + 7 * DAY;
  const week = games.filter((g) => g.startedAt.getTime() >= from && g.startedAt.getTime() < to);
  const s = summarize(week);
  let value: number | null;
  let lowerIsBetter = false;
  switch (goal.metric) {
    case "GAMES_TOTAL":
      value = week.length;
      break;
    case "GAMES_ON_CHARACTER":
      value = week.filter((g) => g.characterKey.toLowerCase() === (goal.characterKey ?? "").toLowerCase()).length;
      break;
    case "WINS_TOTAL":
      value = s.wins;
      break;
    case "AVG_CS_PER_MIN":
      value = s.csPerMin;
      break;
    case "AVG_VISION":
      value = s.visionAvg;
      break;
    case "AVG_EARLY_DEATHS":
      value = earlyGame(week, cutoffMinutes).avgDeaths;
      lowerIsBetter = true;
      break;
  }
  let ratio = 0;
  let achieved = false;
  if (value !== null) {
    if (lowerIsBetter) {
      achieved = value <= goal.target;
      ratio = achieved ? 1 : goal.target / Math.max(value, 1e-9);
    } else {
      ratio = goal.target > 0 ? Math.min(1, value / goal.target) : 1;
      achieved = value >= goal.target;
    }
  }
  return { value, ratio: Math.max(0, Math.min(1, ratio)), achieved, lowerIsBetter, games: week.length };
}
