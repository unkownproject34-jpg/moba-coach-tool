// Alternative comps built only from players' real pools, with a transparent score breakdown.

import type { Role } from "../types";
import { ROLES } from "../types";
import { analyzeComp, GOOD_AGAINST, type CompAnalysis } from "./analyze";
import { pickComfort, poolForRole, roleCandidates, type PickComfort } from "./comfort";
import type { Archetype, AttrMap, ComfortLabel, Msg, NumericAttr, Pick, PlayerPool, PoolThresholds } from "./types";

export const GOALS = [
  "more_engage",
  "safer_early",
  "more_scaling",
  "more_frontline",
  "more_peel",
  "more_waveclear",
  "balance_damage",
] as const;
export type Goal = (typeof GOALS)[number];

export interface ScoreContext {
  /** Archetypes we want (from the enemy comp/archetype). Empty = reward a clear identity. */
  targetArchetypes: Archetype[];
  goal: Goal | null;
}

export interface ScorePart {
  key: "archetype" | "balance" | "flags" | "comfort" | "goal";
  value: number; // 0–100
  weight: number; // 0–1, weights sum to 1
}

export interface ScoreBreakdown {
  parts: ScorePart[];
  total: number; // 0–100
}

const WEIGHTS = { archetype: 0.25, balance: 0.15, flags: 0.25, comfort: 0.35 };
const WEIGHTS_GOAL = { archetype: 0.2, balance: 0.1, flags: 0.2, comfort: 0.25, goal: 0.25 };

export function damageBalance(a: CompAnalysis) {
  // full credit while AP share is within 30–70 %
  return clamp01(1 - Math.max(0, Math.abs(a.damage.ap - 0.5) - 0.2) / 0.3);
}

export function goalValue(goal: Goal, a: CompAnalysis): number {
  const A = (k: NumericAttr) => (a.size ? a.totals[k] / (a.size * 3) : 0);
  switch (goal) {
    case "more_engage":
      return A("engage");
    case "safer_early":
      return (a.curve.early - 1) / 2;
    case "more_scaling":
      return (a.curve.late - 1) / 2;
    case "more_frontline":
      return A("frontline");
    case "more_peel":
      return A("peel");
    case "more_waveclear":
      return A("waveclear");
    case "balance_damage":
      return damageBalance(a);
  }
}

export function scoreComp(a: CompAnalysis, comfort: PickComfort[], ctx: ScoreContext): ScoreBreakdown {
  const archetype = ctx.targetArchetypes.length
    ? Math.max(...ctx.targetArchetypes.map((t) => a.archetypeScores[t]))
    : a.primary
      ? a.archetypeScores[a.primary]
      : 0;
  // archetype scores rarely exceed ~0.75; stretch so a strong identity reads near 100
  const archetypeV = clamp01(archetype / 0.75) * 100;
  const curveSpread = Math.max(a.curve.early, a.curve.mid, a.curve.late) - Math.min(a.curve.early, a.curve.mid, a.curve.late);
  const balanceV = (0.6 * damageBalance(a) + 0.4 * clamp01(1 - curveSpread / 2)) * 100;
  const high = a.flags.filter((f) => f.severity === "high").length;
  const med = a.flags.filter((f) => f.severity === "medium").length;
  const flagsV = Math.max(0, 100 - 25 * high - 10 * med);
  const comfortV = comfort.length ? comfort.reduce((s, c) => s + c.score, 0) / comfort.length : 0;

  const parts: ScorePart[] = ctx.goal
    ? [
        { key: "archetype", value: archetypeV, weight: WEIGHTS_GOAL.archetype },
        { key: "balance", value: balanceV, weight: WEIGHTS_GOAL.balance },
        { key: "flags", value: flagsV, weight: WEIGHTS_GOAL.flags },
        { key: "comfort", value: comfortV, weight: WEIGHTS_GOAL.comfort },
        { key: "goal", value: clamp01(goalValue(ctx.goal, a)) * 100, weight: WEIGHTS_GOAL.goal },
      ]
    : [
        { key: "archetype", value: archetypeV, weight: WEIGHTS.archetype },
        { key: "balance", value: balanceV, weight: WEIGHTS.balance },
        { key: "flags", value: flagsV, weight: WEIGHTS.flags },
        { key: "comfort", value: comfortV, weight: WEIGHTS.comfort },
      ];
  for (const p of parts) p.value = Math.round(p.value);
  return { parts, total: Math.round(parts.reduce((s, p) => s + p.value * p.weight, 0)) };
}

export interface AltInput {
  planned: Pick[];
  attrs: AttrMap;
  pools: PlayerPool[];
  thresholds: PoolThresholds;
  includePlayable: boolean;
  locked: Role[];
  enemy?: Pick[] | null;
  enemyArchetype?: Archetype | null;
  goal?: Goal | null;
  /** Bans / unavailable characters. */
  excluded?: string[];
  maxSwaps?: number;
  count?: number;
}

export interface Swap {
  role: Role;
  from: string;
  to: string;
  playerName: string | null;
  fromLabel: ComfortLabel;
  toLabel: ComfortLabel;
}

export interface EvaluatedComp {
  picks: Pick[];
  analysis: CompAnalysis;
  comfort: PickComfort[];
  score: ScoreBreakdown;
}

export interface Alternative extends EvaluatedComp {
  swaps: Swap[];
  scoreDelta: number;
  comfortDelta: number;
  improvements: Msg[];
  regressions: Msg[];
}

export interface AltResult {
  error?: "INCOMPLETE" | "DUPLICATE";
  context: ScoreContext;
  original: EvaluatedComp | null;
  alternatives: Alternative[];
  /** Roles where few or no pool options exist. */
  notes: Msg[];
}

export function scoreContext(input: { enemy?: Pick[] | null; enemyArchetype?: Archetype | null; goal?: Goal | null; attrs: AttrMap }): ScoreContext {
  let enemyArch: Archetype | null = input.enemyArchetype ?? null;
  if (!enemyArch && input.enemy?.length) enemyArch = analyzeComp(input.enemy, input.attrs).primary;
  return { targetArchetypes: enemyArch ? GOOD_AGAINST[enemyArch] : [], goal: input.goal ?? null };
}

export function evaluate(
  picks: Pick[],
  input: { attrs: AttrMap; pools: PlayerPool[]; thresholds: PoolThresholds },
  ctx: ScoreContext,
): EvaluatedComp {
  const analysis = analyzeComp(picks, input.attrs);
  const comfort = picks.map((p) => pickComfort(p.role, p.key, input.pools, input.thresholds));
  return { picks, analysis, comfort, score: scoreComp(analysis, comfort, ctx) };
}

export function generateAlternatives(input: AltInput): AltResult {
  const ctx = scoreContext(input);
  const planned = ROLES.map((r) => input.planned.find((p) => p.role === r)).filter(Boolean) as Pick[];
  if (planned.length < 5) return { error: "INCOMPLETE", context: ctx, original: null, alternatives: [], notes: [] };
  if (new Set(planned.map((p) => p.key.toLowerCase())).size < 5)
    return { error: "DUPLICATE", context: ctx, original: null, alternatives: [], notes: [] };

  const original = evaluate(planned, input, ctx);
  const excluded = new Set([...(input.excluded ?? []), ...(input.enemy ?? []).map((p) => p.key)].map((k) => k.toLowerCase()));
  const notes: Msg[] = [];

  // candidate swaps per open role
  const options = new Map<Role, { key: string; label: ComfortLabel }[]>();
  for (const role of ROLES) {
    if (input.locked.includes(role)) continue;
    const pool = poolForRole(input.pools, role);
    const cands = roleCandidates(pool, role, input.attrs, input.thresholds, input.includePlayable, excluded);
    if (!pool) notes.push({ code: "NO_PLAYER", vars: { role } });
    else if (cands.length < 3) notes.push({ code: "LIMITED_POOL", vars: { role, count: cands.length, player: pool.displayName } });
    const current = planned.find((p) => p.role === role)!.key.toLowerCase();
    options.set(
      role,
      cands.filter((c) => c.key.toLowerCase() !== current).slice(0, 8),
    );
  }

  // enumerate single and double swaps
  const maxSwaps = input.maxSwaps ?? 2;
  const openRoles = [...options.keys()];
  const combos: { role: Role; key: string }[][] = [];
  for (const r of openRoles) for (const o of options.get(r)!) combos.push([{ role: r, key: o.key }]);
  if (maxSwaps >= 2) {
    for (let i = 0; i < openRoles.length; i++)
      for (let j = i + 1; j < openRoles.length; j++)
        for (const a of options.get(openRoles[i])!)
          for (const b of options.get(openRoles[j])!) combos.push([{ role: openRoles[i], key: a.key }, { role: openRoles[j], key: b.key }]);
  }

  const evaluated: Alternative[] = [];
  for (const swaps of combos) {
    const picks = planned.map((p) => swaps.find((s) => s.role === p.role) ?? p);
    if (new Set(picks.map((p) => p.key.toLowerCase())).size < 5) continue; // flex champ already used elsewhere
    const ev = evaluate(picks, input, ctx);
    evaluated.push(describe(original, ev, swaps));
  }

  evaluated.sort((x, y) => y.score.total - x.score.total || x.swaps.length - y.swaps.length);

  // pick diverse alternatives: no repeated identical swap between chosen alternatives
  const count = input.count ?? 3;
  const chosen: Alternative[] = [];
  const usedSwaps = new Set<string>();
  for (const alt of evaluated) {
    if (chosen.length >= count) break;
    const ids = alt.swaps.map((s) => `${s.role}:${s.to}`);
    if (ids.some((id) => usedSwaps.has(id))) continue;
    chosen.push(alt);
    ids.forEach((id) => usedSwaps.add(id));
  }
  for (const alt of evaluated) {
    if (chosen.length >= Math.min(2, count)) break;
    if (!chosen.includes(alt)) chosen.push(alt);
  }
  return { context: ctx, original, alternatives: chosen, notes };
}

function describe(original: EvaluatedComp, ev: EvaluatedComp, raw: { role: Role; key: string }[]): Alternative {
  const swaps: Swap[] = raw.map((s) => {
    const from = original.picks.find((p) => p.role === s.role)!.key;
    const fromC = original.comfort.find((c) => c.role === s.role)!;
    const toC = ev.comfort.find((c) => c.role === s.role)!;
    return { role: s.role, from, to: s.key, playerName: toC.playerName, fromLabel: fromC.label, toLabel: toC.label };
  });
  const improvements: Msg[] = [];
  const regressions: Msg[] = [];
  const a0 = original.analysis;
  const a1 = ev.analysis;

  if (a0.primary !== a1.primary && a1.primary) improvements.push({ code: "ARCHETYPE_CHANGE", vars: { from: a0.primary ?? "-", to: a1.primary } });
  const codes0 = new Set(a0.flags.map((f) => f.code));
  const codes1 = new Set(a1.flags.map((f) => f.code));
  for (const f of a0.flags) if (!codes1.has(f.code) && f.severity !== "info") improvements.push({ code: "FLAG_FIXED", vars: { flag: f.code } });
  for (const f of a1.flags) if (!codes0.has(f.code) && f.severity !== "info") regressions.push({ code: "FLAG_ADDED", vars: { flag: f.code } });
  for (const attr of ["engage", "frontline", "peel", "poke", "waveclear", "hardCC"] as const) {
    const d = a1.totals[attr] - a0.totals[attr];
    if (d >= 2) improvements.push({ code: "ATTR_UP", vars: { attr, delta: d } });
    if (d <= -2) regressions.push({ code: "ATTR_DOWN", vars: { attr, delta: -d } });
  }
  for (const phase of ["early", "late"] as const) {
    const d = a1.curve[phase] - a0.curve[phase];
    if (d >= 0.3) improvements.push({ code: "CURVE_UP", vars: { phase } });
    if (d <= -0.3) regressions.push({ code: "CURVE_DOWN", vars: { phase } });
  }
  const bal = damageBalance(a1) - damageBalance(a0);
  if (bal >= 0.15) improvements.push({ code: "DAMAGE_BALANCED" });
  if (bal <= -0.15) regressions.push({ code: "DAMAGE_SKEWED" });

  const comfortScore = (e: EvaluatedComp) => e.comfort.reduce((s, c) => s + c.score, 0) / e.comfort.length;
  const comfortDelta = Math.round(comfortScore(ev) - comfortScore(original));
  if (comfortDelta >= 5) improvements.push({ code: "COMFORT_UP", vars: { delta: comfortDelta } });
  if (comfortDelta <= -5) regressions.push({ code: "COMFORT_DOWN", vars: { delta: -comfortDelta } });

  return { ...ev, swaps, scoreDelta: ev.score.total - original.score.total, comfortDelta, improvements, regressions };
}

function clamp01(x: number) {
  return Math.max(0, Math.min(1, x));
}
