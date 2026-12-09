// Tunable analysis defaults. Team-level overrides (pool thresholds) live in the DB.

export const analysisConfig = {
  /** Match counts a coach can choose for "last N matches". */
  matchCountOptions: [20, 30, 50] as const,
  defaultMatchCount: 30,

  pool: { minGames: 10, minWinRate: 0.5, days: 30 },

  form: {
    recentDays: 7,
    baselineDays: 30, // the 30 days *before* the recent window
    minRecentGames: 3,
    minBaselineGames: 5,
    winRateDropPp: 0.15, // absolute drop (15 percentage points)
    kdaDropRatio: 0.25, // relative drop
    csPerMinDropRatio: 0.1, // relative drop
  },

  early: { cutoffMinutes: 15 },

  /** Feature flags from the environment. A flag is on only when its value is exactly "true". */
  features: {
    /**
     * Read-only PLAYER share links. Turn on only after Riot RSO player opt-in exists (see CLAUDE.md).
     * While off, PLAYER links cannot be created and existing ones show a disabled page.
     */
    publicPlayerLinks: parseFlag(process.env.PUBLIC_PLAYER_LINKS),
  },

  /** Scheduled soloQ monitoring (see src/server/scheduler.ts). */
  autoSync: {
    enabled: process.env.AUTO_SYNC !== "off",
    intervalMinutes: Math.max(5, Number(process.env.AUTO_SYNC_INTERVAL_MINUTES) || 30),
    tickSeconds: 60,
    /** Riot ID refresh via account-v1 by-puuid at most this often per player. */
    nameRefreshHours: 12,
  },

  /** Aggregate dataset (Phase 2.6): anonymous high-elo games. Off unless AGGREGATE_COLLECT=true. */
  aggregate: {
    enabled: parseFlag(process.env.AGGREGATE_COLLECT),
    platforms: (process.env.AGGREGATE_PLATFORMS ?? "TR1,EUW1,KR").split(",").map((p) => p.trim().toUpperCase()).filter(Boolean),
    /** Riot requests per UTC day the collector may spend (league, match ids, match, timeline). */
    dailyRequestBudget: Number(process.env.AGGREGATE_DAILY_REQUESTS) || 1500,
    playersPerTick: 5,
    matchIdsPerPlayer: 20,
    matchesPerTick: 20,
    /** A stat is shown only from this many games (duos and matchups use the lower value). */
    minSample: 30,
    minSampleDuo: 15,
    /** Patches a stats view uses unless the filter says otherwise: current + previous. */
    defaultPatchCount: 2,
    /** "What happens" (Phase 2.6 Part 3). Gold lead is per side; comeback and throw use the 15-minute lead. */
    happens: {
      goldMinutes: [5, 10, 15, 20, 25, 30],
      earlyMaxSec: 25 * 60,
      lateMinSec: 35 * 60,
      comebackGold: 1000,
      firstAtMinute: 15,
      /** A side is "similar" when it has this many of the comp champions in their roles (or all, if fewer). */
      minRoleMatch: 3,
    },
  },

  /** "What's new since last visit". */
  whatsNew: {
    /** A dashboard load after this long without one starts a new visit. */
    visitGapMinutes: 30,
    /** First visit ever: show the last N days. */
    firstVisitDays: 7,
    /** A champion is "new" when not played in this many days before the last visit. */
    newChampionLookbackDays: 30,
    /** Games played more than this long before the visit but synced after it are history, not news. */
    lateSyncGraceDays: 2,
    earlySpike: { minNewGames: 2, minBaselineGames: 5, ratio: 1.5, minDiff: 0.75, baselineDays: 30 },
  },

  /** Ignore games shorter than this (remakes). */
  minGameDurationSec: 300,
};

export type PoolThresholds = typeof analysisConfig.pool;
export type FormConfig = typeof analysisConfig.form;

/** A feature flag is on only when its environment value is exactly "true". */
export function parseFlag(value: string | undefined): boolean {
  return value === "true";
}
