import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { briefEnv, type CompBrief } from "@/core/comp/brief";
import { ANY_ROLE, NONE, buildBriefRequest, briefJsonSchema, interpretBriefReply } from "@/core/comp/brief-nl";
import { TRAITS } from "@/core/comp/brief";
import { ROLES } from "@/core/types";
import { ARCHETYPES, type AttrMap, type CharacterAttrs } from "@/core/comp/types";

const hoisted = vi.hoisted(() => ({ create: vi.fn() }));

vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error {
    status = 500;
  }
  class AuthenticationError extends APIError {}
  class RateLimitError extends APIError {}
  class Anthropic {
    static APIError = APIError;
    static AuthenticationError = AuthenticationError;
    static RateLimitError = RateLimitError;
    messages = { create: (...args: unknown[]) => hoisted.create(...args) };
  }
  return { default: Anthropic };
});

import { parseBriefText } from "@/server/brief-nl";

function champ(key: string, roles: CharacterAttrs["roles"], needsReview = false): [string, CharacterAttrs] {
  return [
    key,
    {
      key,
      damageType: "AD",
      rangeType: "MELEE",
      scaling: "MID",
      roles,
      source: "seed",
      needsReview,
      frontline: 0,
      engage: 0,
      peel: 0,
      poke: 0,
      waveclear: 0,
      hardCC: 0,
      mobility: 0,
      splitPush: 0,
      objective: 0,
    },
  ];
}

const attrs: AttrMap = Object.fromEntries([
  champ("Jinx", ["BOT"]),
  champ("Ahri", ["MID"]),
  champ("Rell", ["SUPPORT"]),
  champ("Kha'Zix", ["JUNGLE"]),
  champ("Locke", ["SUPPORT"], true),
]);
const env = briefEnv(attrs);

const reply = (over: Record<string, unknown> = {}) => ({
  archetypes: { primary: "protect", secondary: NONE },
  curve: "late",
  traits: [{ trait: "peel", weight: 3 }],
  mustInclude: [{ champion: "Jinx", role: ANY_ROLE }],
  mustAvoid: [],
  bans: [],
  enemy: { archetype: NONE, champions: [] },
  comfort: "strict",
  scope: "main",
  notes: [],
  ...over,
});

describe("request", () => {
  it("uses Haiku 5.5 with a JSON schema reply and puts the text between markers", () => {
    const req = buildBriefRequest("Jinx protect comp, late game", "tr");
    expect(req.model).toBe("claude-haiku-5-5");
    expect(req.output_config.format.type).toBe("json_schema");
    expect(req.messages[0].content).toContain("<<<\nJinx protect comp, late game\n>>>");
    expect(req.messages[0].content).toContain("Turkish");
  });

  it("the schema offers exactly the brief's archetypes, traits, roles and curves", () => {
    const s = briefJsonSchema();
    const enumOf = (p: unknown) => (p as { enum: string[] }).enum;
    expect(enumOf(s.properties.archetypes.properties.primary)).toEqual([...ARCHETYPES, NONE]);
    expect(enumOf((s.properties.traits.items as { properties: Record<string, unknown> }).properties.trait)).toEqual([...TRAITS]);
    expect(enumOf((s.properties.mustInclude.items as { properties: Record<string, unknown> }).properties.role)).toEqual([...ROLES, ANY_ROLE]);
    expect(enumOf(s.properties.curve)).toEqual(["early", "mid", "late", NONE]);
  });
});

describe("interpreting a reply", () => {
  it("maps none and any to empty fields and validates the brief", () => {
    const r = interpretBriefReply(reply(), "Jinx ile protect comp, late game, peel önemli", env);
    expect(r.brief).not.toBeNull();
    expect(r.brief?.archetypes).toEqual({ primary: "protect", secondary: null });
    expect(r.brief?.mustInclude).toEqual([{ key: "Jinx", role: null }]);
    expect(r.brief?.curve).toBe("late");
    expect(r.brief?.comfort).toBe("strict");
    expect(r.errors).toEqual([]);
  });

  it("drops a champion the coach's text does not name, and says so", () => {
    const r = interpretBriefReply(reply({ mustAvoid: ["Ahri"] }), "Jinx ile protect comp", env);
    expect(r.ignored).toEqual(["Ahri"]);
    expect(r.brief?.mustAvoid).toEqual([]);
  });

  it("a reply that invents the only champion leaves no brief (Claude never adds picks)", () => {
    const r = interpretBriefReply(
      { ...reply({ traits: [], archetypes: { primary: NONE, secondary: NONE }, curve: NONE }), mustInclude: [{ champion: "Rell", role: "SUPPORT" }] },
      "dengeli bir comp istiyorum",
      env,
    );
    expect(r.brief).toBeNull();
    expect(r.ignored).toEqual(["Rell"]);
    expect(r.errors.map((e) => e.code)).toContain("EMPTY");
  });

  it("matches champion names loosely (case, spaces, punctuation)", () => {
    const r = interpretBriefReply(reply({ mustInclude: [{ champion: "Kha'Zix", role: "JUNGLE" }] }), "kha zix ile engage", env);
    expect(r.brief?.mustInclude).toEqual([{ key: "Kha'Zix", role: "JUNGLE" }]);
  });

  it("an unknown champion the text does name is a validation error, not a silent pick", () => {
    const r = interpretBriefReply(reply({ mustInclude: [{ champion: "Zed", role: ANY_ROLE }] }), "Zed ile bir comp", env);
    expect(r.brief).toBeNull();
    expect(r.errors.map((e) => e.code)).toContain("CHAMPION_UNKNOWN");
  });

  it("an unreviewed champion is rejected even when the text names it", () => {
    const r = interpretBriefReply(reply({ mustInclude: [{ champion: "Locke", role: ANY_ROLE }] }), "Locke ile protect", env);
    expect(r.errors.map((e) => e.code)).toContain("CHAMPION_UNREVIEWED");
  });

  it("keeps notes from Claude (at most five, trimmed)", () => {
    const notes = Array.from({ length: 7 }, (_, i) => ` note ${i} `);
    const r = interpretBriefReply(reply({ notes }), "Jinx protect", env);
    expect(r.notes).toHaveLength(5);
    expect(r.notes[0]).toBe("note 0");
  });

  it("a reply that is not an object is treated as empty", () => {
    const r = interpretBriefReply(null, "Jinx", env);
    expect(r.brief).toBeNull();
    expect(r.errors.map((e) => e.code)).toContain("EMPTY");
  });
});

describe("parseBriefText (server, SDK mocked)", () => {
  const saved = process.env.ANTHROPIC_API_KEY;
  beforeEach(() => {
    hoisted.create.mockReset();
    process.env.ANTHROPIC_API_KEY = "test-key";
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = saved;
  });

  it("without a key it is disabled and never calls Claude", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const out = await parseBriefText("Jinx protect", "tr", env);
    expect(out).toEqual({ status: "disabled" });
    expect(hoisted.create).not.toHaveBeenCalled();
  });

  it("returns the validated brief from a JSON reply", async () => {
    hoisted.create.mockResolvedValue({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(reply()) }] });
    const out = await parseBriefText("Jinx protect, late", "tr", env);
    expect(out.status).toBe("ok");
    if (out.status === "ok") expect((out.brief as CompBrief).mustInclude).toEqual([{ key: "Jinx", role: null }]);
  });

  it("a refusal is a failure, so the coach falls back to the form", async () => {
    hoisted.create.mockResolvedValue({ stop_reason: "refusal", content: [] });
    expect(await parseBriefText("Jinx", "en", env)).toEqual({ status: "failed" });
  });

  it("a reply that is not JSON is a failure, not an exception", async () => {
    hoisted.create.mockResolvedValue({ stop_reason: "end_turn", content: [{ type: "text", text: "{not json" }] });
    expect(await parseBriefText("Jinx", "en", env)).toEqual({ status: "failed" });
  });

  it("an API error is a failure", async () => {
    hoisted.create.mockRejectedValue(new Error("network down"));
    expect(await parseBriefText("Jinx", "en", env)).toEqual({ status: "failed" });
  });
});
