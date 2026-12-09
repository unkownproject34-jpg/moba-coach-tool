// Comp builder engine: searches every 5-role comp that a coach's brief allows, using only the
// players' real champion pools (roleCandidates). Pure: no I/O, no Claude. Claude never picks champions.

import { ROLES, type Role } from "../types";
import { GOOD_AGAINST, analyzeComp, type CompAnalysis } from "./analyze";
import { damageBalance } from "./alternatives";
import type { CompBrief, Trait } from "./brief";
import { pickComfort, poolForRole, roleCandidates, type PickComfort } from "./comfort";
import type { Archetype, AttrMap, ComfortLabel, NumericAttr, Pick, PlayerPool, PoolThresholds } from "./types";

/** Every tunable number of the builder, in one place. */
export const BUILDER_CONFIG = {
  /** Candidates per role after sorting by comfort; must-include champions are always kept on top of this. */
  candidatesPerRole: 8,
  /** Results shown to the coach. */
  resultCount: 3,
  /** Two shown results must differ in at least this many roles. */
  minDifferentRoles: 2,
  /** Trait value (0–1, see traitValue) at which a requirement counts as met / partly met. */
  traitMet: 0.6,
  traitPartly: 0.35,
  /** Checklist item weights (trait weights come from the brief, 1–3). */
  itemWeights: { include: 3, primary: 3, secondary: 2, curve: 2, enemy: 1 },
  /** Score parts (0–100 each), summing to 1. */
  weights: { fit: 0.4, comfort: 0.3, flags: 0.15, balance: 0.15 },
} as const;

export type CheckStatus = "met" | "partly" | "missed";

export interface CheckItem {
  kind: "trait" | "archetype" | "secondary" | "curve" | "include" | "enemy";
  /** Trait, archetype, curve value, champion key or enemy archetype. */
  ref: string;
  /** Fixed role for an include item (null = any role). */
  role?: Role | null;
  weight: number;
  status: CheckStatus;
  /** 0–1 measure for traits, null otherwise. */
  value: number | null;
}

export interface ScorePart {
  key: "fit" | "comfort" | "flags" | "balance";
  value: number;
  weight: number;
}

export interface BuiltComp {
  picks: PickComfort[];
  analysis: CompAnalysis;
  checklist: CheckItem[];
  parts: ScorePart[];
  total: number;
}

/** Why no comp could be built. */
export type Infeasibility =
  | { code: "NO_PLAYER"; role: Role }
  | { code: "NO_CANDIDATES"; role: Role }
  | { code: "MUST_INCLUDE_UNAVAILABLE"; key: string; role: Role | null }
  | { code: "NO_COMBINATION" };

export interface BuildInput {
  brief: CompBrief;
  /** Pools for the team's planned roles. The caller applies the brief's scope (main|all) when building them. */
  pools: PlayerPool[];
  attrs: AttrMap;
  thresholds: PoolThresholds;
}

export interface BuildResult {
  /** Up to resultCount comps, chosen for diversity. */
  comps: BuiltComp[];
  /** Every valid comp, best first. */
  ranked: BuiltComp[];
  /** Why ranked is empty (empty when ranked has comps). */
  reasons: Infeasibility[];
  /** When ranked is empty: the best comps if must-include champions were not enforced. */
  closest: BuiltComp[];
  /** Leaves reached by the search (lower with pruning). */
  examined: number;
}

export interface BuildOptions {
  /** Drop branches that cannot satisfy a must-include champion. Default true; false is the brute-force reference. */
  prune?: boolean;
}

type Cand = { key: string; label: ComfortLabel };
type CandMap = Record<Role, Cand[]>;
type Must = { key: string; role: Role | null };

function buildCandidates(input: BuildInput): CandMap {
  const { brief, pools, attrs, thresholds } = input;
  const excluded = new Set([...brief.bans, ...brief.mustAvoid, ...brief.enemy.champions].map((k) => k.toLowerCase()));
  const includePlayable = brief.comfort === "playable";
  const cands = {} as CandMap;
  for (const role of ROLES) {
    // A must-include champion fixed to another role cannot be a candidate here.
    const fixedElsewhere = new Set(brief.mustInclude.filter((m) => m.role && m.role !== role).map((m) => m.key));
    const full = roleCandidates(poolForRole(pools, role), role, attrs, thresholds, includePlayable, excluded).filter(
      (c) => !fixedElsewhere.has(c.key),
    );
    const wanted = new Set(brief.mustInclude.filter((m) => m.role === null || m.role === role).map((m) => m.key));
    const forced = full.filter((c) => wanted.has(c.key));
    const rest = full.filter((c) => !wanted.has(c.key)).slice(0, Math.max(0, BUILDER_CONFIG.candidatesPerRole - forced.length));
    cands[role] = [...forced, ...rest];
  }
  return cands;
}

/**
 * Depth-first search over the five roles. Each champion is used once. With prune on, a branch is
 * dropped as soon as some must-include champion can no longer be placed in the remaining roles.
 * That test is exact (it never removes a valid comp), so prune on and off give the same comps.
 */
function enumerate(cands: CandMap, must: Must[], prune: boolean): { combos: Pick[][]; examined: number } {
  const roles: Role[] = [...ROLES];
  const candKeys = {} as Record<Role, Set<string>>;
  for (const r of roles) candKeys[r] = new Set(cands[r].map((c) => c.key));
  const fixed = new Map(must.map((m) => [m.key, m.role]));
  const placeable = (m: Must, depth: number) => {
    const rest = roles.slice(depth);
    return m.role ? rest.includes(m.role) && candKeys[m.role].has(m.key) : rest.some((r) => candKeys[r].has(m.key));
  };
  const combos: Pick[][] = [];
  const picks: Pick[] = [];
  const used = new Set<string>();
  let examined = 0;
  const dfs = (depth: number) => {
    if (prune && must.some((m) => !used.has(m.key) && !placeable(m, depth))) return;
    if (depth === roles.length) {
      examined++;
      if (must.every((m) => used.has(m.key))) combos.push(picks.slice());
      return;
    }
    const role = roles[depth];
    for (const c of cands[role]) {
      if (used.has(c.key)) continue;
      const fixedRole = fixed.get(c.key);
      if (fixedRole && fixedRole !== role) continue;
      used.add(c.key);
      picks.push({ role, key: c.key });
      dfs(depth + 1);
      picks.pop();
      used.delete(c.key);
    }
  };
  dfs(0);
  return { combos, examined };
}

function traitValue(t: Trait, a: CompAnalysis): number {
  if (t === "damageBalance") return damageBalance(a);
  return a.size ? a.totals[t as NumericAttr] / (a.size * 3) : 0;
}

function checkBrief(brief: CompBrief, a: CompAnalysis, picks: Pick[]): CheckItem[] {
  const W = BUILDER_CONFIG.itemWeights;
  const items: CheckItem[] = [];
  const top = Math.max(0, ...Object.values(a.archetypeScores));
  const score = (x: Archetype) => a.archetypeScores[x] ?? 0;

  const primary = brief.archetypes.primary;
  if (primary) {
    const status: CheckStatus = a.primary === primary ? "met" : top > 0 && score(primary) >= 0.85 * top ? "partly" : "missed";
    items.push({ kind: "archetype", ref: primary, weight: W.primary, status, value: null });
  }
  const secondary = brief.archetypes.secondary;
  if (secondary) {
    const met = a.primary === secondary || a.secondary === secondary;
    const status: CheckStatus = met ? "met" : top > 0 && score(secondary) >= 0.6 * top ? "partly" : "missed";
    items.push({ kind: "secondary", ref: secondary, weight: W.secondary, status, value: null });
  }
  if (brief.curve) {
    const max = Math.max(a.curve.early, a.curve.mid, a.curve.late);
    const v = a.curve[brief.curve];
    const status: CheckStatus = v === max ? "met" : v >= max - 1 ? "partly" : "missed";
    items.push({ kind: "curve", ref: brief.curve, weight: W.curve, status, value: null });
  }
  for (const r of brief.traits) {
    const v = traitValue(r.trait, a);
    const status: CheckStatus = v >= BUILDER_CONFIG.traitMet ? "met" : v >= BUILDER_CONFIG.traitPartly ? "partly" : "missed";
    items.push({ kind: "trait", ref: r.trait, weight: r.weight, status, value: v });
  }
  for (const m of brief.mustInclude) {
    const ok = picks.some((p) => p.key === m.key && (m.role === null || p.role === m.role));
    items.push({ kind: "include", ref: m.key, role: m.role, weight: W.include, status: ok ? "met" : "missed", value: null });
  }
  if (brief.enemy.archetype) {
    const e = brief.enemy.archetype;
    const status: CheckStatus =
      a.primary && GOOD_AGAINST[a.primary].includes(e)
        ? "met"
        : a.secondary && GOOD_AGAINST[a.secondary].includes(e)
          ? "partly"
          : "missed";
    items.push({ kind: "enemy", ref: e, weight: W.enemy, status, value: null });
  }
  return items;
}

function fitScore(items: CheckItem[]): number {
  const total = items.reduce((s, i) => s + i.weight, 0);
  if (!total) return 100;
  const got = items.reduce((s, i) => s + i.weight * (i.status === "met" ? 1 : i.status === "partly" ? 0.5 : 0), 0);
  return (100 * got) / total;
}

function evaluate(picks: Pick[], input: BuildInput, cache: Map<string, PickComfort>): BuiltComp {
  const analysis = analyzeComp(picks, input.attrs);
  const comfort = picks.map((p) => {
    const k = `${p.role}:${p.key}`;
    let c = cache.get(k);
    if (!c) {
      c = pickComfort(p.role, p.key, input.pools, input.thresholds);
      cache.set(k, c);
    }
    return c;
  });
  const checklist = checkBrief(input.brief, analysis, picks);
  const high = analysis.flags.filter((f) => f.severity === "high").length;
  const med = analysis.flags.filter((f) => f.severity === "medium").length;
  const comfortV = comfort.length ? comfort.reduce((s, c) => s + c.score, 0) / comfort.length : 0;
  const W = BUILDER_CONFIG.weights;
  const parts: ScorePart[] = [
    { key: "fit", value: Math.round(fitScore(checklist)), weight: W.fit },
    { key: "comfort", value: Math.round(comfortV), weight: W.comfort },
    { key: "flags", value: Math.max(0, 100 - 25 * high - 10 * med), weight: W.flags },
    { key: "balance", value: Math.round(damageBalance(analysis) * 100), weight: W.balance },
  ];
  const total = Math.round(parts.reduce((s, p) => s + p.value * p.weight, 0));
  return { picks: comfort, analysis, checklist, parts, total };
}

const signature = (c: BuiltComp) => c.picks.map((p) => `${p.role}:${p.key}`).join("|");
const byScore = (a: BuiltComp, b: BuiltComp) => b.total - a.total || signature(a).localeCompare(signature(b));

/** Greedy pick of up to n comps: pairwise different in enough roles, preferring new primary archetypes. */
export function pickDiverse(sorted: BuiltComp[], n: number, minDifferentRoles: number): BuiltComp[] {
  const differing = (a: BuiltComp, b: BuiltComp) => {
    const bKey = new Map(b.picks.map((p) => [p.role, p.key]));
    return a.picks.filter((p) => bKey.get(p.role) !== p.key).length;
  };
  const chosen: BuiltComp[] = [];
  for (const preferNewArchetype of [true, false]) {
    for (const c of sorted) {
      if (chosen.length >= n) break;
      if (chosen.includes(c)) continue;
      if (!chosen.every((x) => differing(c, x) >= minDifferentRoles)) continue;
      if (preferNewArchetype && chosen.some((x) => x.analysis.primary === c.analysis.primary)) continue;
      chosen.push(c);
    }
  }
  return chosen;
}

function diagnose(input: BuildInput, cands: CandMap): Infeasibility[] {
  const reasons: Infeasibility[] = [];
  for (const role of ROLES) {
    if (!poolForRole(input.pools, role)) reasons.push({ code: "NO_PLAYER", role });
    else if (!cands[role].length) reasons.push({ code: "NO_CANDIDATES", role });
  }
  for (const m of input.brief.mustInclude) {
    const roles: Role[] = m.role ? [m.role] : [...ROLES];
    if (!roles.some((r) => cands[r].some((c) => c.key === m.key))) {
      reasons.push({ code: "MUST_INCLUDE_UNAVAILABLE", key: m.key, role: m.role });
    }
  }
  if (!reasons.length) reasons.push({ code: "NO_COMBINATION" });
  return reasons;
}

/** Builds and ranks every valid comp for a brief, then picks the diverse results to show. */
export function buildComps(input: BuildInput, opts: BuildOptions = {}): BuildResult {
  const cands = buildCandidates(input);
  const cache = new Map<string, PickComfort>();
  const n = BUILDER_CONFIG.resultCount;
  const search = enumerate(cands, input.brief.mustInclude, opts.prune ?? true);
  const ranked = search.combos.map((p) => evaluate(p, input, cache)).sort(byScore);
  if (ranked.length) {
    return { comps: pickDiverse(ranked, n, BUILDER_CONFIG.minDifferentRoles), ranked, reasons: [], closest: [], examined: search.examined };
  }
  // Nothing satisfies the must-include champions: show what the pools can do without them.
  const relaxed = enumerate(cands, [], true);
  const closest = relaxed.combos.map((p) => evaluate(p, input, cache)).sort(byScore).slice(0, n);
  return { comps: [], ranked: [], reasons: diagnose(input, cands), closest, examined: search.examined };
}

