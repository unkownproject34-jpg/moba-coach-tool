import { describe, it, expect } from "vitest";
import { briefEnv, validateBrief, type CompBrief } from "@/core/comp/brief";
import { briefInput, compLabState, draftState, emptyForm, formFromBrief, formWithPreset } from "@/core/comp/handoff";
import { DRAFT_ORDER } from "@/core/comp/draft";
import type { AttrMap, CharacterAttrs, Pick } from "@/core/comp/types";

const attr = (key: string, roles: CharacterAttrs["roles"]): [string, CharacterAttrs] => [
  key,
  { key, damageType: "AD", rangeType: "MELEE", scaling: "MID", roles, source: "seed", needsReview: false, frontline: 0, engage: 0, peel: 0, poke: 0, waveclear: 0, hardCC: 0, mobility: 0, splitPush: 0, objective: 0 },
];
const attrs: AttrMap = Object.fromEntries([attr("Jinx", ["BOT"]), attr("Ahri", ["MID"]), attr("Rell", ["SUPPORT"])]);
const env = briefEnv(attrs);

const brief: CompBrief = {
  archetypes: { primary: "protect", secondary: null },
  curve: "late",
  traits: [{ trait: "peel", weight: 3 }],
  mustInclude: [{ key: "Jinx", role: "BOT" }],
  mustAvoid: ["Ahri"],
  bans: [],
  enemy: { archetype: "engage", champions: [] },
  comfort: "playable",
  scope: "all",
};

describe("form <-> brief", () => {
  it("a brief survives the form round trip and validates again", () => {
    const back = validateBrief(briefInput(formFromBrief(brief)), env);
    expect(back).toEqual({ ok: true, brief });
  });

  it("empty form fields become null, not errors", () => {
    const r = validateBrief(briefInput({ ...emptyForm(), primary: "engage", mustInclude: [{ champion: "", role: "" }] }), env);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.brief.mustInclude).toEqual([]);
  });

  it("a preset sets archetypes, curve and traits, and keeps the coach's champions", () => {
    const f = { ...formFromBrief(brief), mustAvoid: ["Rell"] };
    const out = formWithPreset(f, "early-dragon");
    expect(out.primary).toBe("engage");
    expect(out.curve).toBe("early");
    expect(out.mustAvoid).toEqual(["Rell"]);
    expect(out.mustInclude).toEqual([{ champion: "Jinx", role: "BOT" }]);
  });

  it("an unknown preset id changes nothing", () => {
    const f = formFromBrief(brief);
    expect(formWithPreset(f, "nope")).toBe(f);
  });
});

describe("hand-offs to Comp Lab and the draft board", () => {
  const picks: Pick[] = [
    { role: "TOP", key: "Malphite" },
    { role: "JUNGLE", key: "Sejuani" },
    { role: "MID", key: "Ahri" },
    { role: "BOT", key: "Jinx" },
    { role: "SUPPORT", key: "Rell" },
  ];
  const thresholds = { minGames: 10, minWinRate: 0.5, days: 30 };

  it("Comp Lab state carries picks by role, the enemy archetype and the pool thresholds", () => {
    const s = compLabState(picks, brief, thresholds);
    expect(s.picks).toEqual({ TOP: "Malphite", JUNGLE: "Sejuani", MID: "Ahri", BOT: "Jinx", SUPPORT: "Rell" });
    expect(s.enemyArchetype).toBe("engage");
    expect(s.includePlayable).toBe(true);
    expect(s.minGames).toBe(10);
  });

  it("the draft board puts our picks in our pick steps, in role order, and leaves enemy steps empty", () => {
    const s = draftState(picks, brief, "blue");
    const ourPickSteps = DRAFT_ORDER.map((st, i) => (st.side === "blue" && st.type === "pick" ? i : -1)).filter((i) => i >= 0);
    expect(s.actions).toHaveLength(ourPickSteps[ourPickSteps.length - 1] + 1);
    const ours = ourPickSteps.map((i) => s.actions[i]);
    expect(ours.map((a) => a.role)).toEqual(["TOP", "JUNGLE", "MID", "BOT", "SUPPORT"]);
    expect(ours.map((a) => a.key)).toEqual(["Malphite", "Sejuani", "Ahri", "Jinx", "Rell"]);
    // every other step is empty
    s.actions.forEach((a, i) => {
      if (!ourPickSteps.includes(i)) expect(a.key).toBeNull();
    });
  });

  it("the draft board can also be used for the red side", () => {
    const s = draftState(picks, brief, "red");
    const redPicks = DRAFT_ORDER.map((st, i) => (st.side === "red" && st.type === "pick" ? i : -1)).filter((i) => i >= 0);
    expect(s.actions[redPicks[0]].key).toBe("Malphite");
    expect(s.ourSide).toBe("red");
  });
});
