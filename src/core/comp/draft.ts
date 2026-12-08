// Tournament draft (fearless-agnostic): 5 bans + 5 picks per side.
// Order: bans B R B R B R · picks B R R B B R · bans R B R B · picks R B B R

import type { Role } from "../types";
import { ROLES } from "../types";
import { analyzeComp } from "./analyze";
import { damageBalance, goalValue, scoreContext, type Goal } from "./alternatives";
import { COMFORT_SCORE, poolForRole, roleCandidates } from "./comfort";
import type { Archetype, AttrMap, ComfortLabel, Pick, PlayerPool, PoolThresholds } from "./types";

export type Side = "blue" | "red";
export interface DraftStep {
  side: Side;
  type: "ban" | "pick";
}

const B = (type: DraftStep["type"]): DraftStep => ({ side: "blue", type });
const R = (type: DraftStep["type"]): DraftStep => ({ side: "red", type });

export const DRAFT_ORDER: DraftStep[] = [
  B("ban"), R("ban"), B("ban"), R("ban"), B("ban"), R("ban"),
  B("pick"), R("pick"), R("pick"), B("pick"), B("pick"), R("pick"),
  R("ban"), B("ban"), R("ban"), B("ban"),
  R("pick"), B("pick"), B("pick"), R("pick"),
];

/** One entry per completed step, in order. role is set for our picks (and optionally enemy picks). */
export interface DraftAction {
  key: string | null; // null = skipped ban
  role?: Role | null;
}

export interface DraftState {
  ourSide: Side;
  actions: DraftAction[];
}

export function draftView(state: DraftState) {
  const ours: Pick[] = [];
  const theirs: Pick[] = [];
  const bans: { side: Side; key: string | null }[] = [];
  const theirKeys: string[] = [];
  state.actions.forEach((a, i) => {
    const step = DRAFT_ORDER[i];
    if (!step) return;
    if (step.type === "ban") bans.push({ side: step.side, key: a.key });
    else if (step.side === state.ourSide) {
      if (a.key && a.role) ours.push({ role: a.role, key: a.key });
    } else if (a.key) {
      theirKeys.push(a.key);
      if (a.role) theirs.push({ role: a.role, key: a.key });
    }
  });
  const next = DRAFT_ORDER[state.actions.length] ?? null;
  const unavailable = new Set(state.actions.map((a) => a.key?.toLowerCase()).filter(Boolean) as string[]);
  const openRoles = ROLES.filter((r) => !ours.some((p) => p.role === r));
  return { ours, theirs, theirKeys, bans, next, nextIndex: state.actions.length, done: !next, unavailable, openRoles };
}

export interface PickOption {
  role: Role;
  key: string;
  label: ComfortLabel;
  playerName: string | null;
  /** 0–100, with its parts so the coach sees why. */
  score: number;
  parts: { comfort: number; fit: number; balance: number; goal?: number };
  archetypeAfter: Archetype | null;
}

/** Draft option weights. With a goal it takes 25% (as in alternatives) and the rest scale to 75%. */
export const DRAFT_WEIGHTS = { comfort: 0.5, fit: 0.3, balance: 0.2 };
export const DRAFT_GOAL_WEIGHT = 0.25;

/**
 * Several next-pick options from our pools for every open role — never a single "correct" pick.
 * Score = 50% comfort + 30% archetype fit (vs. enemy archetype if known, else identity) + 20% damage balance;
 * with a goal: 37.5 / 22.5 / 15 + 25% goal.
 */
export function nextPickOptions(
  state: DraftState,
  opts: {
    attrs: AttrMap;
    pools: PlayerPool[];
    thresholds: PoolThresholds;
    includePlayable: boolean;
    enemyArchetype?: Archetype | null;
    goal?: Goal | null;
    perRole?: number;
  },
): PickOption[] {
  const view = draftView(state);
  const theirs = view.theirKeys.map((key) => ({ role: "MID" as Role, key }));
  const ctx = scoreContext({ attrs: opts.attrs, enemy: theirs.length >= 3 ? theirs : null, enemyArchetype: opts.enemyArchetype });
  const out: PickOption[] = [];
  for (const role of view.openRoles) {
    const pool = poolForRole(opts.pools, role);
    const cands = roleCandidates(pool, role, opts.attrs, opts.thresholds, opts.includePlayable, view.unavailable);
    const scored = cands.map((c) => {
      const a = analyzeComp([...view.ours, { role, key: c.key }], opts.attrs);
      const fitRaw = ctx.targetArchetypes.length
        ? Math.max(...ctx.targetArchetypes.map((t) => a.archetypeScores[t]))
        : a.primary
          ? a.archetypeScores[a.primary]
          : 0;
      const fit = Math.round(Math.min(1, fitRaw / 0.75) * 100);
      const balance = Math.round(damageBalance(a) * 100);
      const comfort = COMFORT_SCORE[c.label];
      const goal = opts.goal ? Math.round(Math.max(0, Math.min(1, goalValue(opts.goal, a))) * 100) : undefined;
      const k = goal === undefined ? 1 : 1 - DRAFT_GOAL_WEIGHT;
      const score =
        k * (DRAFT_WEIGHTS.comfort * comfort + DRAFT_WEIGHTS.fit * fit + DRAFT_WEIGHTS.balance * balance) +
        (goal === undefined ? 0 : DRAFT_GOAL_WEIGHT * goal);
      return {
        role,
        key: c.key,
        label: c.label,
        playerName: pool?.displayName ?? null,
        score: Math.round(score),
        parts: { comfort, fit, balance, ...(goal === undefined ? {} : { goal }) },
        archetypeAfter: a.primary,
      };
    });
    scored.sort((x, y) => y.score - x.score);
    out.push(...scored.slice(0, opts.perRole ?? 3));
  }
  return out.sort((x, y) => y.score - x.score);
}
