import { describe, expect, it } from "vitest";
import { tr } from "@/i18n/tr";
import { en } from "@/i18n/en";
import { translate } from "@/i18n";

function keys(o: object, prefix = ""): string[] {
  return Object.entries(o).flatMap(([k, v]) => (typeof v === "string" ? [prefix + k] : keys(v, `${prefix}${k}.`)));
}

describe("i18n", () => {
  it("en has exactly the same keys as tr", () => {
    expect(keys(en).sort()).toEqual(keys(tr).sort());
  });
  it("translates with variables and falls back to the key", () => {
    expect(translate(tr, "dash.lastN", { n: 20 })).toBe("Son 20 maç");
    expect(translate(tr, "missing.key")).toBe("missing.key");
  });
});
