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

  /** Team local time for weekly goals. Turkey: UTC+3, no DST. */
  weekUtcOffsetMinutes: Number(process.env.WEEK_UTC_OFFSET_MINUTES ?? 180),

  /** Ignore games shorter than this (remakes). */
  minGameDurationSec: 300,
};

export type PoolThresholds = typeof analysisConfig.pool;
export type FormConfig = typeof analysisConfig.form;
