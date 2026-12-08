// Game-agnostic domain types used by analytics and UI.

export const ROLES = ["TOP", "JUNGLE", "MID", "BOT", "SUPPORT"] as const;
export type Role = (typeof ROLES)[number];

/** One game of a tracked player, normalised so analytics work for any MOBA. */
export interface PlayerGame {
  matchId: string; // provider match id
  startedAt: Date;
  durationSec: number;
  win: boolean;
  role: Role | null;
  characterKey: string;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  /** Game-specific optional metric (LoL vision score). */
  visionScore: number | null;
  /** Deaths with timestamps; null when no timeline data is available. */
  deathsTimeline: DeathEvent[] | null;
  /** When our sync stored the game (for "what's new"); falls back to startedAt. */
  storedAt?: Date;
}

export interface DeathEvent {
  timestampMs: number;
  /** Killed without any assisting enemy (1v1 or to a single champion). */
  solo: boolean;
}

export type GoalMetric =
  | "GAMES_TOTAL"
  | "GAMES_ON_CHARACTER"
  | "WINS_TOTAL"
  | "AVG_CS_PER_MIN"
  | "AVG_VISION"
  | "AVG_EARLY_DEATHS";

export const GOAL_METRICS: GoalMetric[] = [
  "GAMES_TOTAL",
  "GAMES_ON_CHARACTER",
  "WINS_TOTAL",
  "AVG_CS_PER_MIN",
  "AVG_VISION",
  "AVG_EARLY_DEATHS",
];
