import { describe, expect, it } from "vitest";
import { resetCameraTitle } from "./viewportButtons";

describe("resetCameraTitle", () => {
  it("met opgeslagen startpositie → terug naar start", () => {
    expect(resetCameraTitle(true)).toBe("Back to saved start position");
  });

  it("zonder opgeslagen startpositie → default view", () => {
    expect(resetCameraTitle(false)).toBe("Reset camera to default view");
  });
});
