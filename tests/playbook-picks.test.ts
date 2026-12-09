import { describe, expect, it } from "vitest";
import { picksFromRecord } from "@/core/playbook/playbook";

describe("picksFromRecord", () => {
  it("turns a role-keyed record into ordered picks", () => {
    expect(picksFromRecord({ SUPPORT: "Nautilus", TOP: "Renekton", MID: "Orianna" })).toEqual([
      { role: "TOP", key: "Renekton" },
      { role: "MID", key: "Orianna" },
      { role: "SUPPORT", key: "Nautilus" },
    ]);
  });

  it("handles missing or empty state without throwing", () => {
    expect(picksFromRecord(undefined)).toEqual([]);
    expect(picksFromRecord(null)).toEqual([]);
    expect(picksFromRecord({})).toEqual([]);
  });
});
