import { describe, it, expect } from "vitest";
import { normalizePlaybook, sharablePlaybook, withoutTeamInternal, prefill, scrimRecord, emptyPlaybook } from "@/core/playbook/playbook";
import { rateStat } from "@/core/aggregate/stats";

describe("normalizePlaybook", () => {
  it("keeps the four text fields, trimmed and capped", () => {
    const p = normalizePlaybook({ level1Plan: "  Jungle top  ", earlyObjectives: "x".repeat(2000), winConditions: 5 });
    expect(p.level1Plan).toBe("Jungle top");
    expect(p.earlyObjectives).toHaveLength(1000);
    expect(p.winConditions).toBe("");
  });
  it("drops unknown keys and non-string or empty notes", () => {
    const p = normalizePlaybook({ playerNotes: { p1: " hits early ", p2: 3, p3: "   ", ["x".repeat(70)]: "long id" }, secret: "no" });
    expect(p.playerNotes).toEqual({ p1: "hits early" });
    expect(p).not.toHaveProperty("secret");
  });
  it("garbage input gives an empty playbook", () => {
    expect(normalizePlaybook(null)).toEqual(emptyPlaybook());
    expect(normalizePlaybook([1, 2])).toEqual(emptyPlaybook());
  });
});

describe("sharing", () => {
  it("the shared playbook has the game plan only", () => {
    const shared = sharablePlaybook(normalizePlaybook({ level1Plan: "A", playerNotes: { p1: "private" }, fromTemplateId: "tpl" }));
    expect(shared).toEqual({ level1Plan: "A", earlyObjectives: "", winConditions: "", powerSpikes: "" });
    expect(JSON.stringify(shared)).not.toMatch(/private|tpl/);
  });
  it("a shared comp state never carries player notes or the template id", () => {
    const state = { picks: [{ role: "MID", key: "Ahri" }], playbook: { level1Plan: "A", playerNotes: { p1: "private" }, fromTemplateId: "tpl" } };
    const out = JSON.stringify(withoutTeamInternal(state));
    expect(out).toContain("Ahri");
    expect(out).toContain('"level1Plan":"A"');
    expect(out).not.toMatch(/private|tpl|playerNotes|fromTemplateId/);
  });
  it("a comp without a playbook is shared unchanged", () => {
    const state = { picks: [{ role: "MID", key: "Ahri" }] };
    expect(withoutTeamInternal(state)).toBe(state);
  });
});

describe("prefill", () => {
  const sure = rateStat(40, 60, 30);
  it("suggests the phase with the highest curve", () => {
    const s = prefill({ curve: { early: 1, mid: 2, late: 5 }, firstObjectives: [], topOrder: [] });
    expect(s).toEqual([{ field: "powerSpikes", key: "playbook.prefill.spike.late", vars: {} }]);
    expect(prefill({ curve: { early: 4, mid: 2, late: 1 }, firstObjectives: [], topOrder: [] })[0].key).toBe("playbook.prefill.spike.early");
  });
  it("suggests the first objective with the best win-side rate, skipping hidden ones", () => {
    const s = prefill({
      curve: { early: 0, mid: 0, late: 0 },
      firstObjectives: [
        { key: "DRAGON", wins: rateStat(20, 25, 30) }, // hidden (n < 30)
        { key: "TOWER", wins: sure }, // 40/60 = 67%
        { key: "BARON", wins: rateStat(50, 60, 30) }, // 83%, shown
      ],
      topOrder: [],
    });
    expect(s).toEqual([{ field: "earlyObjectives", key: "playbook.prefill.firstObjective", vars: { objective: "BARON", rate: 83, n: 60 } }]);
  });
  it("suggests the top objective order only when it is not hidden", () => {
    expect(prefill({ curve: { early: 0, mid: 0, late: 0 }, firstObjectives: [], topOrder: [{ sequence: "DRAGON > TOWER", stat: rateStat(3, 9, 15) }] })).toEqual([]);
    const s = prefill({ curve: { early: 0, mid: 0, late: 0 }, firstObjectives: [], topOrder: [{ sequence: "DRAGON > TOWER", stat: rateStat(20, 40, 15) }] });
    expect(s[0]).toMatchObject({ field: "winConditions", vars: { sequence: "DRAGON > TOWER", n: 40 } });
  });
  it("no data, no suggestions", () => {
    expect(prefill({ curve: { early: 0, mid: 0, late: 0 }, firstObjectives: [], topOrder: [] })).toEqual([]);
  });
});

describe("scrim record", () => {
  it("counts wins and hides the rate below five scrims", () => {
    const few = scrimRecord([{ won: true }, { won: false }]);
    expect(few).toMatchObject({ n: 2, wins: 1 });
    expect(few.stat.hidden).toBe(true);
    const enough = scrimRecord([{ won: true }, { won: true }, { won: true }, { won: false }, { won: false }]);
    expect(enough.stat.hidden).toBe(false);
    expect(enough.stat.rate).toBeCloseTo(0.6);
  });
});
