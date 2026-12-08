// Game-agnostic comp-analysis types. Attribute scale is 0–3 everywhere.

import type { Role } from "../types";

export type DamageType = "AD" | "AP" | "MIXED" | "TRUE";
export type RangeType = "MELEE" | "RANGED";
export type Scaling = "EARLY" | "MID" | "LATE";

export const NUMERIC_ATTRS = [
  "frontline",
  "engage",
  "peel",
  "poke",
  "waveclear",
  "hardCC",
  "mobility",
  "splitPush",
  "objective",
] as const;
export type NumericAttr = (typeof NUMERIC_ATTRS)[number];

export interface CharacterAttrs extends Record<NumericAttr, number | null> {
  key: string;
  damageType: DamageType | null;
  rangeType: RangeType | null;
  scaling: Scaling | null;
  roles: Role[];
  source: "seed" | "coach" | "new";
  needsReview: boolean;
  patch?: string | null;
}

export type AttrMap = Record<string, CharacterAttrs>;

export interface Pick {
  role: Role;
  key: string;
}

export const ARCHETYPES = ["engage", "pick", "poke", "protect", "split", "teamfight"] as const;
export type Archetype = (typeof ARCHETYPES)[number];

/** A translatable message: UI renders t(`comp.msg.${code}`, vars). */
export interface Msg {
  code: string;
  /** string[] values are character keys; the UI renders them as localized names. */
  vars?: Record<string, string | number | string[]>;
}

export type ComfortLabel = "main" | "comfortable" | "playable" | "none";

/** Per-player, per-character history from match data (Phase 1). */
export interface CharacterHistory {
  key: string;
  /** Games within the team's pool window (default 30 days). */
  games: number;
  wins: number;
  kda: number;
  games90: number;
  wins90: number;
  kda90: number;
  /** Roles this player has played the character in (any window). */
  roles: Role[];
}

export interface PlayerPool {
  playerId: string;
  displayName: string;
  role: Role | null;
  history: CharacterHistory[];
  /** Games per role in the last 90 days (to spot a planned role the player rarely plays). */
  roleGames?: Partial<Record<Role, number>>;
}

export interface PoolThresholds {
  minGames: number;
  minWinRate: number;
  days: number;
}
