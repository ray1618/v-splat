import { describe, expect, it } from "vitest";
import { HELP_SECTIONS } from "./helpContent";

describe("help content", () => {
  it("heeft meerdere secties met titel", () => {
    expect(HELP_SECTIONS.length).toBeGreaterThanOrEqual(4);
    for (const s of HELP_SECTIONS) {
      expect(s.title.trim().length).toBeGreaterThan(0);
      expect(s.body).toBeTruthy();
    }
  });

  it("bevat de belangrijkste sneltoetsen", () => {
    const all = HELP_SECTIONS.map((s) => s.title).join(" ");
    expect(all).toContain("shortcuts");
  });
});
