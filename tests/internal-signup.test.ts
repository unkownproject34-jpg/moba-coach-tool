// The internal-sign-up flag: on only inside runInternalSignUp, including across awaits.
import { describe, it, expect } from "vitest";
import { isInternalSignUp, runInternalSignUp } from "../src/server/auth/internal-signup";

describe("runInternalSignUp", () => {
  it("is off by default and on inside the callback, including after awaits", async () => {
    expect(isInternalSignUp()).toBe(false);
    const inside = await runInternalSignUp(async () => {
      await new Promise((r) => setTimeout(r, 1));
      return isInternalSignUp();
    });
    expect(inside).toBe(true);
    expect(isInternalSignUp()).toBe(false);
  });
});
