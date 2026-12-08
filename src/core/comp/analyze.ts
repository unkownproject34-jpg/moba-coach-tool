// Comp analysis: archetype, balance, red flags, win conditions, power spikes.
// Pure and heuristic by design — every number is derived from the 0–3 attributes so the
// coach can see (and edit) exactly why a result came out the way it did.

import {
  ARCHETYPES,
  NUMERIC_ATTRS,
  type Archetype,
  type AttrMap,
  type CharacterAttrs,
  type Msg,
  type NumericAttr,
  type Pick,
} from "./types";

export type Severity = "high" | "medium" | "info";
export interface RedFlag extends Msg {
  severity: Severity;
}

export interface CompAnalysis {
  size: number;
  complete: boolean;
  totals: Record<NumericAttr, number>;
  damage: { ad: number; ap: number; trueHeavy: string[] };
  frontliners: string[];
  engagers: string[];
  peelers: string[];
  waveclearers: string[];
  curve: { early: number; mid: number; late: number };
  archetypeScores: Record<Archetype, number>;
  primary: Archetype | null;
  secondary: Archetype | null;
  confidence: "high" | "medium" | "low";
  flags: RedFlag[];
  winConditions: Msg[];
  powerSpikes: Msg[];
  unknown: string[];
}

const CURVE = { EARLY: [3, 2, 1], MID: [2, 3, 2], LATE: [1, 2, 3] } as const;

const v = (c: CharacterAttrs | undefined, a: NumericAttr) => (c ? (c[a] ?? 0) : 0);

export function analyzeComp(picks: Pick[], attrs: AttrMap): CompAnalysis {
  const champs = picks.map((p) => ({ pick: p, c: attrs[p.key] as CharacterAttrs | undefined }));
  const n = picks.length;
  const unknown = champs.filter((x) => !x.c || x.c.needsReview || x.c.damageType === null).map((x) => x.pick.key);

  const totals = Object.fromEntries(NUMERIC_ATTRS.map((a) => [a, champs.reduce((s, x) => s + v(x.c, a), 0)])) as Record<
    NumericAttr,
    number
  >;
  const keysWhere = (f: (c: CharacterAttrs) => boolean) => champs.filter((x) => x.c && f(x.c)).map((x) => x.pick.key);

  // damage profile
  let ad = 0;
  let ap = 0;
  for (const { c } of champs) {
    if (!c?.damageType) continue;
    if (c.damageType === "AD") ad += 1;
    else if (c.damageType === "AP") ap += 1;
    else {
      ad += 0.5;
      ap += 0.5;
    }
  }
  const dmgTotal = ad + ap || 1;
  const damage = { ad: ad / dmgTotal, ap: ap / dmgTotal, trueHeavy: keysWhere((c) => c.damageType === "TRUE") };

  // power curve (average of per-champion curve values 1–3)
  const scaled = champs.filter((x) => x.c?.scaling);
  const curve = { early: 0, mid: 0, late: 0 };
  for (const { c } of scaled) {
    const [e, m, l] = CURVE[c!.scaling!];
    curve.early += e;
    curve.mid += m;
    curve.late += l;
  }
  if (scaled.length) {
    curve.early /= scaled.length;
    curve.mid /= scaled.length;
    curve.late /= scaled.length;
  }

  // archetype scores, 0–1. A(x) = average attribute / 3.
  const A = (a: NumericAttr) => (n ? totals[a] / (n * 3) : 0);
  const maxSplit = Math.max(0, ...champs.map((x) => v(x.c, "splitPush")));
  const lateCarries = keysWhere((c) => c.scaling === "LATE" && c.rangeType === "RANGED" && c.frontline === 0);
  const archetypeScores: Record<Archetype, number> = {
    engage: 0.45 * A("engage") + 0.3 * A("hardCC") + 0.25 * A("frontline"),
    pick: 0.35 * A("hardCC") + 0.3 * A("mobility") + 0.2 * A("poke") + 0.15 * A("engage"),
    poke: 0.55 * A("poke") + 0.25 * A("waveclear") + 0.2 * A("peel"),
    protect: 0.5 * A("peel") + 0.3 * Math.min(1, lateCarries.length / 1.5) * (n ? Math.min(1, n / 3) : 0) + 0.2 * A("frontline"),
    // one dedicated side-laner (split 3) is the core of a split comp; the rest must be able to hold/escape
    split: 0.3 * (maxSplit >= 3 ? 1 : (maxSplit / 3) * 0.6) + 0.25 * A("mobility") + 0.2 * A("waveclear") + 0.2 * A("splitPush"),
    teamfight: 0.35 * A("hardCC") + 0.25 * A("frontline") + 0.2 * A("waveclear") + 0.2 * A("engage"),
  };
  for (const k of ARCHETYPES) archetypeScores[k] = round(archetypeScores[k]);
  const ranked = [...ARCHETYPES].sort((x, y) => archetypeScores[y] - archetypeScores[x]);
  const top = archetypeScores[ranked[0]];
  const second = archetypeScores[ranked[1]];
  const primary = n && top > 0 ? ranked[0] : null;
  const secondary = primary && second >= 0.85 * top && second >= 0.3 ? ranked[1] : null;
  const gap = top - second;
  const confidence = gap >= 0.08 ? "high" : gap >= 0.03 ? "medium" : "low";

  const frontliners = keysWhere((c) => (c.frontline ?? 0) >= 2);
  const engagers = keysWhere((c) => (c.engage ?? 0) >= 2);
  const peelers = keysWhere((c) => (c.peel ?? 0) >= 2);
  const waveclearers = keysWhere((c) => (c.waveclear ?? 0) >= 2);
  const lateCount = keysWhere((c) => c.scaling === "LATE").length;
  const rangedCount = keysWhere((c) => c.rangeType === "RANGED").length;

  // red flags (for partial drafts these read as "still missing")
  const flags: RedFlag[] = [];
  const dmgKnown = champs.filter((x) => x.c?.damageType).length;
  if (dmgKnown >= 3 && damage.ap < 0.2) flags.push({ code: "FULL_AD", severity: "high" });
  if (dmgKnown >= 3 && damage.ad < 0.2) flags.push({ code: "FULL_AP", severity: "high" });
  if (n >= 3 && frontliners.length === 0) flags.push({ code: "NO_FRONTLINE", severity: "high" });
  if (n >= 3 && engagers.length === 0)
    flags.push({ code: "NO_ENGAGE", severity: primary === "poke" || primary === "protect" || primary === "split" ? "medium" : "high" });
  if (n >= 4 && waveclearers.length < 2) flags.push({ code: "LOW_WAVECLEAR", severity: waveclearers.length === 0 ? "high" : "medium" });
  if (n >= 4 && lateCount >= 4) flags.push({ code: "ALL_LATE", severity: "high" });
  else if (n >= 4 && scaled.length && curve.early < 1.6) flags.push({ code: "WEAK_EARLY", severity: "medium" });
  if (n >= 5 && lateCount === 0 && curve.late < 1.9) flags.push({ code: "FALLS_OFF", severity: "medium" });
  if (n >= 4 && peelers.length === 0) flags.push({ code: "NO_PEEL", severity: "medium" });
  if (n >= 5 && totals.hardCC < 5) flags.push({ code: "LOW_CC", severity: "medium" });
  if (n >= 4 && rangedCount <= 1) flags.push({ code: "LOW_RANGE", severity: "medium" });
  if (unknown.length) flags.push({ code: "UNREVIEWED", severity: "info", vars: { champs: unknown } });

  // win conditions
  const top2 = (a: NumericAttr) =>
    champs
      .filter((x) => v(x.c, a) >= 2)
      .sort((x, y) => v(y.c, a) - v(x.c, a))
      .slice(0, 2)
      .map((x) => x.pick.key);
  const winConditions: Msg[] = [];
  const wcFor = (a: Archetype): Msg => {
    switch (a) {
      case "engage":
        return { code: "WC_ENGAGE", vars: { champs: top2("engage") } };
      case "pick":
        return { code: "WC_PICK", vars: { champs: top2("hardCC") } };
      case "poke":
        return { code: "WC_POKE", vars: { champs: top2("poke") } };
      case "protect":
        return { code: "WC_PROTECT", vars: { carry: lateCarries.slice(0, 1), champs: top2("peel") } };
      case "split": {
        const s = champs.filter((x) => v(x.c, "splitPush") === maxSplit).map((x) => x.pick.key);
        return { code: "WC_SPLIT", vars: { champs: s.slice(0, 1) } };
      }
      case "teamfight":
        return { code: "WC_TEAMFIGHT", vars: { champs: top2("hardCC") } };
    }
  };
  if (primary) winConditions.push(wcFor(primary));
  if (secondary) winConditions.push(wcFor(secondary));
  if (scaled.length) {
    const peak = curve.early >= curve.late + 0.3 ? "EARLY" : curve.late >= curve.early + 0.3 ? "LATE" : null;
    if (peak === "EARLY") winConditions.push({ code: "WC_TEMPO_EARLY" });
    if (peak === "LATE") winConditions.push({ code: "WC_TEMPO_LATE" });
  }
  if (totals.objective >= n * 2 && n >= 3) winConditions.push({ code: "WC_OBJECTIVES" });

  // power spikes by scaling group
  const powerSpikes: Msg[] = [];
  for (const s of ["EARLY", "MID", "LATE"] as const) {
    const ks = keysWhere((c) => c.scaling === s);
    if (ks.length) powerSpikes.push({ code: `SPIKE_${s}`, vars: { champs: ks } });
  }

  return {
    size: n,
    complete: n >= 5,
    totals,
    damage: { ad: round(damage.ad), ap: round(damage.ap), trueHeavy: damage.trueHeavy },
    frontliners,
    engagers,
    peelers,
    waveclearers,
    curve: { early: round(curve.early), mid: round(curve.mid), late: round(curve.late) },
    archetypeScores,
    primary,
    secondary,
    confidence,
    flags,
    winConditions,
    powerSpikes,
    unknown,
  };
}

/** Which archetypes tend to do well against a given enemy archetype (heuristic, editable in one place). */
export const GOOD_AGAINST: Record<Archetype, Archetype[]> = {
  engage: ["protect", "split"],
  pick: ["teamfight", "engage"],
  poke: ["engage", "pick"],
  protect: ["poke", "split"],
  split: ["pick", "engage"],
  teamfight: ["poke", "split"],
};

function round(x: number) {
  return Math.round(x * 1000) / 1000;
}
