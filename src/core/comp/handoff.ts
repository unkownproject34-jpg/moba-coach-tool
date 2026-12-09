// Comp Builder hand-offs (pure): the form <-> brief mapping, and a built comp turned into the saved
// states that Comp Lab and the draft board open. No I/O.

import { ROLES, type Role } from "../types";
import { DRAFT_ORDER, type Side } from "./draft";
import { BRIEF_PRESETS, type CompBrief } from "./brief";
import type { Archetype, Pick, PoolThresholds } from "./types";

/** Form values as typed. "" means "not set". */
export interface BriefForm {
  primary: string;
  secondary: string;
  curve: string;
  comfort: string;
  scope: string;
  traits: { trait: string; weight: number }[];
  mustInclude: { champion: string; role: string }[];
  mustAvoid: string[];
  bans: string[];
  enemyArchetype: string;
  enemyChampions: string[];
}

export function emptyForm(): BriefForm {
  return {
    primary: "",
    secondary: "",
    curve: "",
    comfort: "strict",
    scope: "main",
    traits: [],
    mustInclude: [],
    mustAvoid: [],
    bans: [],
    enemyArchetype: "",
    enemyChampions: [],
  };
}

export function formFromBrief(b: CompBrief): BriefForm {
  return {
    primary: b.archetypes.primary ?? "",
    secondary: b.archetypes.secondary ?? "",
    curve: b.curve ?? "",
    comfort: b.comfort,
    scope: b.scope,
    traits: b.traits.map((t) => ({ trait: t.trait, weight: t.weight })),
    mustInclude: b.mustInclude.map((m) => ({ champion: m.key, role: m.role ?? "" })),
    mustAvoid: [...b.mustAvoid],
    bans: [...b.bans],
    enemyArchetype: b.enemy.archetype ?? "",
    enemyChampions: [...b.enemy.champions],
  };
}

/** The raw object validateBrief expects, built from the form. Empty entries are dropped. */
export function briefInput(f: BriefForm): unknown {
  const nonEmpty = (xs: string[]) => xs.map((x) => x.trim()).filter(Boolean);
  return {
    archetypes: { primary: f.primary || null, secondary: f.secondary || null },
    curve: f.curve || null,
    traits: f.traits.filter((t) => t.trait),
    mustInclude: f.mustInclude
      .filter((m) => m.champion.trim())
      .map((m) => ({ champion: m.champion.trim(), role: m.role || null })),
    mustAvoid: nonEmpty(f.mustAvoid),
    bans: nonEmpty(f.bans),
    enemy: { archetype: f.enemyArchetype || null, champions: nonEmpty(f.enemyChampions) },
    comfort: f.comfort || "strict",
    scope: f.scope || "main",
  };
}

/** Applies a preset: sets the archetypes, curve, traits and enemy archetype; other fields stay as they are. */
export function formWithPreset(f: BriefForm, presetId: string): BriefForm {
  const preset = BRIEF_PRESETS.find((p) => p.id === presetId);
  if (!preset) return f;
  const b = preset.brief;
  return {
    ...f,
    primary: b.archetypes?.primary ?? "",
    secondary: b.archetypes?.secondary ?? "",
    curve: b.curve ?? "",
    traits: (b.traits ?? []).map((t) => ({ trait: t.trait, weight: t.weight })),
    enemyArchetype: b.enemy?.archetype ?? "",
  };
}

/** Comp Lab state (see CompState in components/comp/CompLab.tsx) for a built comp. */
export function compLabState(picks: Pick[], brief: CompBrief, t: PoolThresholds) {
  return {
    picks: Object.fromEntries(picks.map((p) => [p.role, p.key])) as Partial<Record<Role, string>>,
    enemy: {} as Partial<Record<Role, string>>,
    enemyArchetype: brief.enemy.archetype as Archetype | null,
    goal: null,
    locked: [] as Role[],
    includePlayable: brief.comfort === "playable",
    minGames: t.minGames,
    minWinRate: t.minWinRate,
  };
}

/**
 * Draft board state (DraftState plus the board's own fields) that puts our picks in our pick steps, in role
 * order, up to our last pick. Enemy picks are not known, so their steps stay empty.
 */
export function draftState(picks: Pick[], brief: CompBrief, ourSide: Side = "blue") {
  const byRole = new Map(picks.map((p) => [p.role, p.key]));
  const roles = ROLES.filter((r) => byRole.has(r));
  const ourPickIdx = DRAFT_ORDER.map((s, i) => (s.side === ourSide && s.type === "pick" ? i : -1)).filter((i) => i >= 0);
  const last = ourPickIdx.length ? ourPickIdx[ourPickIdx.length - 1] : -1;
  const actions: { key: string | null; role?: Role | null }[] = [];
  let next = 0;
  for (let i = 0; i <= last; i++) {
    const step = DRAFT_ORDER[i];
    if (step.side === ourSide && step.type === "pick") {
      const role = roles[next++];
      actions.push({ key: role ? (byRole.get(role) ?? null) : null, role: role ?? null });
    } else {
      actions.push({ key: null });
    }
  }
  return { ourSide, actions, includePlayable: brief.comfort === "playable", goal: null };
}

