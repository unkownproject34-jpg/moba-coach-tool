// A shared comp never carries player notes or the template it came from.
import { describe, it, expect, vi } from "vitest";

vi.mock("@/server/db", () => ({
  db: {
    savedComp: {
      findFirst: async () => ({
        id: "c1",
        teamId: "t1",
        kind: "comp",
        name: "Protect the carry",
        notes: null,
        tags: "",
        updatedAt: new Date("2026-12-09T00:00:00Z"),
        stateJson: JSON.stringify({ picks: [{ role: "MID", key: "Ahri" }], playbook: { level1Plan: "Ward river", playerNotes: { p1: "tilts after deaths" }, fromTemplateId: "tpl-9", earlyObjectives: "", winConditions: "", powerSpikes: "" } }),
      }),
    },
  },
}));

import { buildCompShare } from "../src/server/share";

describe("comp share", () => {
  it("shares the game plan, not the player notes or the template link", async () => {
    const out = await buildCompShare("t1", "c1");
    const text = JSON.stringify(out);
    expect(text).toContain("Ward river");
    expect(text).toContain("Ahri");
    expect(text).not.toMatch(/tilts after deaths|playerNotes|fromTemplateId|tpl-9/);
  });
});
