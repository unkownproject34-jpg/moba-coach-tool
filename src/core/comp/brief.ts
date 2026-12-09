// Comp brief: what the coach wants from a comp. Pure model, validation and presets (no I/O).
// The builder (src/core/comp/builder.ts, Part 2) searches comps that satisfy a brief; Claude (optional)
// only converts coach text into a brief and never picks champions.

import { ROLES, type Role } from "../types";
import { ARCHETYPES, type Archetype, type AttrMap } from "./types";

export const TRAITS = ["engage", "frontline", "peel", "poke", "waveclear", "hardCC", "objective", "splitPush", "damageBalance"] as const;
export type Trait = (typeof TRAITS)[number];

export const CURVES = ["early", "mid", "late"] as const;
export type Curve = (typeof CURVES)[number];

/** strict = main and comfortable picks only; playable = also allow "playable" picks (lower comfort). */
export const COMFORT_POLICIES = ["strict", "playable"] as const;
export type ComfortPolicy = (typeof COMFORT_POLICIES)[number];

/** main = games in the planned role only (default, Phase 2.5 off-role rule); all = every game. */
export const BRIEF_SCOPES = ["main", "all"] as const;
export type BriefScope = (typeof BRIEF_SCOPES)[number];

export const BRIEF_LIMITS = { traits: 9, mustInclude: 5, mustAvoid: 40, bans: 10, enemyChampions: 5 } as const;

export interface Requirement {
  trait: Trait;
  /** 1 = nice to have, 2 = important, 3 = must. */
  weight: 1 | 2 | 3;
}

export interface CompBrief {
  archetypes: { primary: Archetype | null; secondary: Archetype | null };
  curve: Curve | null;
  traits: Requirement[];
  /** Champions that must be in the comp, optionally in a fixed role. */
  mustInclude: { key: string; role: Role | null }[];
  /** Champions the comp must not contain. */
  mustAvoid: string[];
  /** Champions banned for this search (for example enemy or own bans). */
  bans: string[];
  enemy: { archetype: Archetype | null; champions: string[] };
  comfort: ComfortPolicy;
  scope: BriefScope;
}

export type BriefErrorCode =
  | "EMPTY"
  | "ARCHETYPE_UNKNOWN"
  | "ARCHETYPE_SAME"
  | "TRAIT_UNKNOWN"
  | "TRAIT_DUPLICATE"
  | "TRAIT_WEIGHT"
  | "TRAITS_TOO_MANY"
  | "CURVE_UNKNOWN"
  | "COMFORT_UNKNOWN"
  | "SCOPE_UNKNOWN"
  | "ROLE_UNKNOWN"
  | "CHAMPION_UNKNOWN"
  | "CHAMPION_UNREVIEWED"
  | "CHAMPION_DUPLICATE"
  | "INCLUDE_TOO_MANY"
  | "INCLUDE_ROLE_CONFLICT"
  | "INCLUDE_AVOIDED"
  | "INCLUDE_BANNED"
  | "AVOID_TOO_MANY"
  | "BANS_TOO_MANY"
  | "ENEMY_TOO_MANY";

export interface BriefError {
  code: BriefErrorCode;
  /** Field the error is about (for example "mustInclude[1]"). */
  field?: string;
  /** Champion key or value involved, when there is one. */
  value?: string;
}

export type BriefResult = { ok: true; brief: CompBrief } | { ok: false; errors: BriefError[] };

/** What validation needs from the game data: name lookup and whether a champion is reviewed. */
export interface BriefEnv {
  resolve: (raw: string) => string | null;
  reviewed: (key: string) => boolean;
}

export function briefEnv(attrs: AttrMap): BriefEnv {
  const byLower = new Map(Object.keys(attrs).map((k) => [k.toLowerCase(), k]));
  return {
    resolve: (raw) => byLower.get(raw.trim().toLowerCase()) ?? null,
    reviewed: (key) => {
      const a = attrs[key];
      return Boolean(a && !a.needsReview);
    },
  };
}

export function emptyBrief(): CompBrief {
  return {
    archetypes: { primary: null, secondary: null },
    curve: null,
    traits: [],
    mustInclude: [],
    mustAvoid: [],
    bans: [],
    enemy: { archetype: null, champions: [] },
    comfort: "strict",
    scope: "main",
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v);

/**
 * Checks a brief (coach input or stored JSON) and returns it normalised, or every problem found.
 * Champion names are resolved to their canonical keys; unknown or unreviewed champions are errors.
 */
export function validateBrief(input: unknown, env: BriefEnv): BriefResult {
  const errors: BriefError[] = [];
  const b = isObj(input) ? input : {};
  const out = emptyBrief();

  // Archetypes
  const arch = isObj(b.archetypes) ? b.archetypes : {};
  for (const slot of ["primary", "secondary"] as const) {
    const v = arch[slot];
    if (v === null || v === undefined || v === "") continue;
    if (oneOf(ARCHETYPES, v)) out.archetypes[slot] = v;
    else errors.push({ code: "ARCHETYPE_UNKNOWN", field: `archetypes.${slot}`, value: String(v) });
  }
  if (out.archetypes.primary && out.archetypes.primary === out.archetypes.secondary) errors.push({ code: "ARCHETYPE_SAME", field: "archetypes" });

  // Power curve
  if (b.curve !== null && b.curve !== undefined && b.curve !== "") {
    if (oneOf(CURVES, b.curve)) out.curve = b.curve;
    else errors.push({ code: "CURVE_UNKNOWN", field: "curve", value: String(b.curve) });
  }

  // Traits
  const traits = Array.isArray(b.traits) ? b.traits : [];
  if (traits.length > BRIEF_LIMITS.traits) errors.push({ code: "TRAITS_TOO_MANY", field: "traits" });
  const seenTraits = new Set<string>();
  traits.forEach((t, i) => {
    const field = `traits[${i}]`;
    const trait = isObj(t) ? t.trait : undefined;
    const weight = isObj(t) ? t.weight : undefined;
    if (!oneOf(TRAITS, trait)) return errors.push({ code: "TRAIT_UNKNOWN", field, value: String(trait) });
    if (seenTraits.has(trait)) return errors.push({ code: "TRAIT_DUPLICATE", field, value: trait });
    seenTraits.add(trait);
    if (weight !== 1 && weight !== 2 && weight !== 3) return errors.push({ code: "TRAIT_WEIGHT", field, value: String(weight) });
    out.traits.push({ trait, weight });
  });

  // Champions (resolved to canonical keys)
  const resolveChamp = (raw: unknown, field: string): string | null => {
    if (typeof raw !== "string" || !raw.trim()) return null;
    const key = env.resolve(raw);
    if (!key) {
      errors.push({ code: "CHAMPION_UNKNOWN", field, value: raw });
      return null;
    }
    return key;
  };

  const avoidKeys = new Set<string>();
  const avoid = Array.isArray(b.mustAvoid) ? b.mustAvoid : [];
  if (avoid.length > BRIEF_LIMITS.mustAvoid) errors.push({ code: "AVOID_TOO_MANY", field: "mustAvoid" });
  avoid.forEach((raw, i) => {
    const key = resolveChamp(raw, `mustAvoid[${i}]`);
    if (!key) return;
    if (avoidKeys.has(key)) return errors.push({ code: "CHAMPION_DUPLICATE", field: `mustAvoid[${i}]`, value: key });
    avoidKeys.add(key);
    out.mustAvoid.push(key);
  });

  const banKeys = new Set<string>();
  const bans = Array.isArray(b.bans) ? b.bans : [];
  if (bans.length > BRIEF_LIMITS.bans) errors.push({ code: "BANS_TOO_MANY", field: "bans" });
  bans.forEach((raw, i) => {
    const key = resolveChamp(raw, `bans[${i}]`);
    if (!key) return;
    if (banKeys.has(key)) return errors.push({ code: "CHAMPION_DUPLICATE", field: `bans[${i}]`, value: key });
    banKeys.add(key);
    out.bans.push(key);
  });

  // Must include (optionally with a role)
  const include = Array.isArray(b.mustInclude) ? b.mustInclude : [];
  if (include.length > BRIEF_LIMITS.mustInclude) errors.push({ code: "INCLUDE_TOO_MANY", field: "mustInclude" });
  const includeKeys = new Set<string>();
  const includeRoles = new Set<Role>();
  include.forEach((entry, i) => {
    const field = `mustInclude[${i}]`;
    // Coach and Claude input use "champion"; the normalised (stored) form uses "key".
    const raw = isObj(entry) ? (entry.champion ?? entry.key) : undefined;
    const roleRaw = isObj(entry) ? entry.role : undefined;
    const key = resolveChamp(raw, field);
    if (!key) return;
    if (!env.reviewed(key)) return errors.push({ code: "CHAMPION_UNREVIEWED", field, value: key });
    if (includeKeys.has(key)) return errors.push({ code: "CHAMPION_DUPLICATE", field, value: key });
    if (avoidKeys.has(key)) errors.push({ code: "INCLUDE_AVOIDED", field, value: key });
    if (banKeys.has(key)) errors.push({ code: "INCLUDE_BANNED", field, value: key });
    let role: Role | null = null;
    if (roleRaw !== null && roleRaw !== undefined && roleRaw !== "") {
      if (!oneOf(ROLES, roleRaw)) return errors.push({ code: "ROLE_UNKNOWN", field, value: String(roleRaw) });
      role = roleRaw;
      if (includeRoles.has(role)) errors.push({ code: "INCLUDE_ROLE_CONFLICT", field, value: role });
      includeRoles.add(role);
    }
    includeKeys.add(key);
    out.mustInclude.push({ key, role });
  });

  // Enemy
  const enemy = isObj(b.enemy) ? b.enemy : {};
  if (enemy.archetype !== null && enemy.archetype !== undefined && enemy.archetype !== "") {
    if (oneOf(ARCHETYPES, enemy.archetype)) out.enemy.archetype = enemy.archetype;
    else errors.push({ code: "ARCHETYPE_UNKNOWN", field: "enemy.archetype", value: String(enemy.archetype) });
  }
  const enemyChamps = Array.isArray(enemy.champions) ? enemy.champions : [];
  if (enemyChamps.length > BRIEF_LIMITS.enemyChampions) errors.push({ code: "ENEMY_TOO_MANY", field: "enemy.champions" });
  enemyChamps.slice(0, BRIEF_LIMITS.enemyChampions).forEach((raw, i) => {
    const key = resolveChamp(raw, `enemy.champions[${i}]`);
    if (key && !out.enemy.champions.includes(key)) out.enemy.champions.push(key);
  });

  // Comfort and scope
  if (b.comfort !== undefined && b.comfort !== "") {
    if (oneOf(COMFORT_POLICIES, b.comfort)) out.comfort = b.comfort;
    else errors.push({ code: "COMFORT_UNKNOWN", field: "comfort", value: String(b.comfort) });
  }
  if (b.scope !== undefined && b.scope !== "") {
    if (oneOf(BRIEF_SCOPES, b.scope)) out.scope = b.scope;
    else errors.push({ code: "SCOPE_UNKNOWN", field: "scope", value: String(b.scope) });
  }

  // A brief must ask for something.
  const asksSomething = out.archetypes.primary || out.archetypes.secondary || out.traits.length || out.mustInclude.length;
  if (!asksSomething) errors.push({ code: "EMPTY" });

  return errors.length ? { ok: false, errors } : { ok: true, brief: out };
}

/** Stored briefs are JSON. Parsing re-validates them, because the pool (and review state) may have changed. */
export function parseBriefJson(json: string, env: BriefEnv): BriefResult {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, errors: [{ code: "EMPTY" }] };
  }
  return validateBrief(raw, env);
}

export function serializeBrief(brief: CompBrief): string {
  return JSON.stringify(brief);
}

/** Starting points a coach can pick and then edit. Names are dictionary keys (src/i18n). */
export const BRIEF_PRESETS: { id: string; nameKey: string; brief: Partial<CompBrief> }[] = [
  {
    id: "protect-carry",
    nameKey: "builder.preset.protectCarry",
    brief: {
      archetypes: { primary: "protect", secondary: "teamfight" },
      curve: "late",
      traits: [
        { trait: "peel", weight: 3 },
        { trait: "frontline", weight: 2 },
      ],
    },
  },
  {
    id: "early-dragon",
    nameKey: "builder.preset.earlyDragon",
    brief: {
      archetypes: { primary: "engage", secondary: "pick" },
      curve: "early",
      traits: [
        { trait: "objective", weight: 3 },
        { trait: "engage", weight: 2 },
      ],
    },
  },
  {
    id: "brawl-through-poke",
    nameKey: "builder.preset.brawlThroughPoke",
    brief: {
      archetypes: { primary: "engage", secondary: null },
      curve: "mid",
      traits: [
        { trait: "frontline", weight: 3 },
        { trait: "engage", weight: 2 },
        { trait: "poke", weight: 1 },
      ],
      enemy: { archetype: "poke", champions: [] },
    },
  },
];
