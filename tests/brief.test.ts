import { describe, it, expect } from "vitest";
import { BRIEF_PRESETS, briefEnv, emptyBrief, parseBriefJson, serializeBrief, validateBrief, type BriefErrorCode, type CompBrief } from "@/core/comp/brief";
import type { AttrMap, CharacterAttrs } from "@/core/comp/types";

const attr = (key: string, over: Partial<CharacterAttrs> = {}): CharacterAttrs => ({
  key,
  damageType: "AD",
  rangeType: "MELEE",
  scaling: "MID",
  roles: ["TOP"],
  source: "seed",
  needsReview: false,
  frontline: 1,
  engage: 1,
  peel: 1,
  poke: 1,
  waveclear: 1,
  hardCC: 1,
  mobility: 1,
  splitPush: 1,
  objective: 1,
  ...over,
});

const attrs: AttrMap = {
  Jinx: attr("Jinx", { roles: ["BOT"] }),
  Ahri: attr("Ahri", { roles: ["MID"] }),
  Rell: attr("Rell", { roles: ["SUPPORT"] }),
  Gragas: attr("Gragas", { roles: ["TOP", "JUNGLE"] }),
  Locke: attr("Locke", { needsReview: true }),
};
const env = briefEnv(attrs);

const codes = (r: ReturnType<typeof validateBrief>) => (r.ok ? [] : r.errors.map((e) => e.code as BriefErrorCode));

describe("validateBrief: a valid brief", () => {
  it("normalises archetypes, traits, champions and defaults", () => {
    const r = validateBrief(
      {
        archetypes: { primary: "protect", secondary: "teamfight" },
        curve: "late",
        traits: [{ trait: "peel", weight: 3 }],
        mustInclude: [{ champion: "jinx", role: "BOT" }],
        mustAvoid: ["AHRI"],
      },
      env,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.brief.mustInclude).toEqual([{ key: "Jinx", role: "BOT" }]);
    expect(r.brief.mustAvoid).toEqual(["Ahri"]);
    expect(r.brief.comfort).toBe("strict");
    expect(r.brief.scope).toBe("main");
  });

  it("accepts a brief that only names a must-include champion", () => {
    expect(validateBrief({ mustInclude: [{ champion: "Rell" }] }, env).ok).toBe(true);
  });
});

describe("validateBrief: rejections", () => {
  it("an empty brief asks for nothing", () => {
    expect(codes(validateBrief({}, env))).toEqual(["EMPTY"]);
  });

  it("unknown archetypes, traits, curves, comfort and scope values", () => {
    expect(codes(validateBrief({ archetypes: { primary: "rush" } }, env))).toContain("ARCHETYPE_UNKNOWN");
    expect(codes(validateBrief({ traits: [{ trait: "vision", weight: 2 }] }, env))).toContain("TRAIT_UNKNOWN");
    expect(codes(validateBrief({ curve: "night", traits: [{ trait: "peel", weight: 1 }] }, env))).toContain("CURVE_UNKNOWN");
    expect(codes(validateBrief({ comfort: "any", traits: [{ trait: "peel", weight: 1 }] }, env))).toContain("COMFORT_UNKNOWN");
    expect(codes(validateBrief({ scope: "all-time", traits: [{ trait: "peel", weight: 1 }] }, env))).toContain("SCOPE_UNKNOWN");
  });

  it("primary and secondary archetype must differ", () => {
    expect(codes(validateBrief({ archetypes: { primary: "engage", secondary: "engage" } }, env))).toContain("ARCHETYPE_SAME");
  });

  it("trait weights are 1 to 3, traits are unique and at most nine", () => {
    expect(codes(validateBrief({ traits: [{ trait: "peel", weight: 4 }] }, env))).toContain("TRAIT_WEIGHT");
    expect(codes(validateBrief({ traits: [{ trait: "peel", weight: 1 }, { trait: "peel", weight: 2 }] }, env))).toContain("TRAIT_DUPLICATE");
    const many = ["engage", "frontline", "peel", "poke", "waveclear", "hardCC", "objective", "splitPush", "damageBalance", "engage"];
    expect(codes(validateBrief({ traits: many.map((trait) => ({ trait, weight: 1 })) }, env))).toContain("TRAITS_TOO_MANY");
  });

  it("unknown and unreviewed champions are errors, with the field", () => {
    const unknown = validateBrief({ mustInclude: [{ champion: "NotAChamp" }] }, env);
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.errors[0]).toMatchObject({ code: "CHAMPION_UNKNOWN", field: "mustInclude[0]", value: "NotAChamp" });
    expect(codes(validateBrief({ mustInclude: [{ champion: "Locke" }] }, env))).toContain("CHAMPION_UNREVIEWED");
  });

  it("the same role cannot be fixed for two must-include champions", () => {
    expect(codes(validateBrief({ mustInclude: [{ champion: "Jinx", role: "BOT" }, { champion: "Ahri", role: "BOT" }] }, env))).toContain(
      "INCLUDE_ROLE_CONFLICT",
    );
  });

  it("a must-include champion cannot also be avoided or banned", () => {
    expect(codes(validateBrief({ mustInclude: [{ champion: "Jinx" }], mustAvoid: ["Jinx"] }, env))).toContain("INCLUDE_AVOIDED");
    expect(codes(validateBrief({ mustInclude: [{ champion: "Jinx" }], bans: ["jinx"] }, env))).toContain("INCLUDE_BANNED");
  });

  it("limits on must-include, avoid, bans and enemy champions", () => {
    const six = ["Jinx", "Ahri", "Rell", "Gragas", "Jinx", "Ahri"].map((champion) => ({ champion }));
    expect(codes(validateBrief({ mustInclude: six }, env))).toContain("INCLUDE_TOO_MANY");
    expect(codes(validateBrief({ traits: [{ trait: "peel", weight: 1 }], bans: Array(11).fill("Jinx") }, env))).toContain("BANS_TOO_MANY");
    expect(codes(validateBrief({ traits: [{ trait: "peel", weight: 1 }], enemy: { champions: Array(6).fill("Jinx") } }, env))).toContain(
      "ENEMY_TOO_MANY",
    );
  });

  it("rejects an unknown role on a must-include entry", () => {
    expect(codes(validateBrief({ mustInclude: [{ champion: "Jinx", role: "ADC" }] }, env))).toContain("ROLE_UNKNOWN");
  });

  it("non-object input is treated as empty", () => {
    expect(codes(validateBrief(null, env))).toEqual(["EMPTY"]);
    expect(codes(validateBrief("brief", env))).toEqual(["EMPTY"]);
  });
});

describe("stored briefs", () => {
  it("round-trip through JSON", () => {
    const r = validateBrief({ archetypes: { primary: "poke" }, mustAvoid: ["Ahri"], traits: [{ trait: "poke", weight: 2 }] }, env);
    if (!r.ok) throw new Error("expected valid");
    const back = parseBriefJson(serializeBrief(r.brief), env);
    expect(back).toEqual(r);
  });

  it("re-validates on load: a champion that is no longer reviewed is reported", () => {
    const json = serializeBrief({ ...emptyBrief(), mustInclude: [{ key: "Locke", role: null }] } as CompBrief);
    expect(codes(parseBriefJson(json, env))).toContain("CHAMPION_UNREVIEWED");
  });

  it("corrupt JSON is an error, not an exception", () => {
    expect(codes(parseBriefJson("{not json", env))).toEqual(["EMPTY"]);
  });
});

describe("presets", () => {
  it("every preset is a valid brief once the champions are chosen", () => {
    for (const preset of BRIEF_PRESETS) {
      const r = validateBrief({ ...emptyBrief(), ...preset.brief }, env);
      expect(r.ok, preset.id).toBe(true);
    }
  });

  it("preset ids and name keys are unique", () => {
    expect(new Set(BRIEF_PRESETS.map((p) => p.id)).size).toBe(BRIEF_PRESETS.length);
    expect(new Set(BRIEF_PRESETS.map((p) => p.nameKey)).size).toBe(BRIEF_PRESETS.length);
  });
});
