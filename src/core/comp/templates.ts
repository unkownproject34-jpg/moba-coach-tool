// Saved brief templates (Phase 2.7 Part 5). A template is re-run whenever the team's pools change.
// Pure: no I/O. Gap hints name one champion whose addition to one player's pool unlocks (or improves)
// the template; each hint is checked by running the builder again on the changed pools.

import { ROLES, type Role } from "../types";
import { buildComps, type BuildInput, type BuildResult, type Infeasibility } from "./builder";
import type { CompBrief } from "./brief";
import { poolForRole } from "./comfort";
import type { CharacterHistory, NumericAttr, PlayerPool } from "./types";

/** Hint limits: how many hints are kept, and how many champions one run may try (each try is a full build). */
export const TEMPLATE_CONFIG = {
  hintLimit: 3,
  simulateLimit: 30,
  /** Total gained (0–100 scale) for an "improve" hint to count. */
  improveMinGain: 5,
} as const;

export interface GapHint {
  kind: "unlock" | "improve";
  /** Champion to add. */
  key: string;
  /** Player's planned role that would get the champion. */
  role: Role;
  /** Best total after the addition (improve hints only). */
  total: number | null;
}

export interface TemplateRun {
  valid: boolean;
  count: number;
  best: { signature: string; total: number } | null;
  reasons: Infeasibility[];
  hints: GapHint[];
}

/** One stored run (kept in the template's state, so the next run can see what changed). */
export interface StoredRun extends TemplateRun {
  at: string;
}

const signature = (picks: { role: Role; key: string }[]) => picks.map((p) => `${p.role}:${p.key}`).join("|");

export function runTemplate(brief: CompBrief, input: BuildInput, withHints = true): TemplateRun {
  const base = buildComps(input);
  const best = base.ranked[0];
  const run: TemplateRun = {
    valid: base.ranked.length > 0,
    count: base.ranked.length,
    best: best ? { signature: signature(best.picks), total: best.total } : null,
    reasons: base.reasons,
    hints: [],
  };
  if (withHints) run.hints = gapHints(brief, input, base);
  return run;
}

/** A champion added to a player's pool, as if the player had mained it (2 × the main threshold, all wins). */
function hypotheticalHistory(key: string, role: Role, minGames: number): CharacterHistory {
  const games = Math.max(1, 2 * minGames);
  return { key, games, wins: games, kda: 0, games90: games, wins90: games, kda90: 0, roles: [role] };
}

/** How well a champion's attributes match the brief's traits (0–3 per trait, weighted). Used only to order candidates. */
function traitScore(a: Record<string, unknown>, brief: CompBrief): number {
  return brief.traits.reduce((s, r) => {
    if (r.trait === "damageBalance") return s;
    const v = a[r.trait as NumericAttr];
    return s + (typeof v === "number" ? v / 3 : 0) * r.weight;
  }, 0);
}

/**
 * Single-addition hints. Stuck template (no valid comp): champions that make it valid, must-includes first.
 * Valid template: champions that raise the best total by at least improveMinGain.
 */
export function gapHints(brief: CompBrief, input: BuildInput, base: BuildResult): GapHint[] {
  const { attrs, pools, thresholds } = input;
  const excluded = new Set([...brief.bans, ...brief.mustAvoid, ...brief.enemy.champions].map((k) => k.toLowerCase()));
  const mustKeys = new Set(brief.mustInclude.map((m) => m.key));
  const candidates: { key: string; role: Role; score: number }[] = [];
  for (const role of ROLES) {
    const pool = poolForRole(pools, role);
    if (!pool) continue;
    const have = new Set(pool.history.map((h) => h.key.toLowerCase()));
    for (const a of Object.values(attrs)) {
      if (a.needsReview || have.has(a.key.toLowerCase()) || excluded.has(a.key.toLowerCase()) || !a.roles.includes(role)) continue;
      if (brief.mustInclude.some((m) => m.key === a.key && m.role && m.role !== role)) continue;
      const score = (mustKeys.has(a.key) ? 100 : 0) + traitScore(a as unknown as Record<string, unknown>, brief);
      candidates.push({ key: a.key, role, score });
    }
  }
  candidates.sort((x, y) => y.score - x.score || x.key.localeCompare(y.key));
  const tried = candidates.slice(0, TEMPLATE_CONFIG.simulateLimit);

  const stuck = base.ranked.length === 0;
  const baseBest = base.ranked[0]?.total ?? 0;
  const hints: GapHint[] = [];
  for (const c of tried) {
    const sim: PlayerPool[] = pools.map((p) =>
      p.role === c.role ? { ...p, history: [...p.history, hypotheticalHistory(c.key, c.role, thresholds.minGames)] } : p,
    );
    const r = buildComps({ ...input, pools: sim });
    if (stuck) {
      if (r.ranked.length) hints.push({ kind: "unlock", key: c.key, role: c.role, total: null });
    } else if (r.ranked[0] && r.ranked[0].total >= baseBest + TEMPLATE_CONFIG.improveMinGain) {
      hints.push({ kind: "improve", key: c.key, role: c.role, total: r.ranked[0].total });
    }
  }
  hints.sort((x, y) => (y.total ?? 0) - (x.total ?? 0));
  return hints.slice(0, TEMPLATE_CONFIG.hintLimit);
}

/** A template is announced only when it goes from not valid to valid. The first run has no previous state and announces nothing. */
export function becameValid(prev: { valid: boolean } | undefined, now: { valid: boolean }): boolean {
  return Boolean(prev && !prev.valid && now.valid);
}

