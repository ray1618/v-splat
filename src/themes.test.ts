// Thematest: elk thema moet exact dezelfde CSS-variabelen hebben als :root (dark).

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { THEMES, THEME_NAMES } from "./themes";

const css = readFileSync("src/styles.css", "utf8");
const rootBlock = css.match(/:root\s*\{([^}]*)\}/)?.[1] ?? "";
const rootVars = [...rootBlock.matchAll(/(--[a-z-]+)\s*:/g)]
  .map((m) => m[1])
  .sort();

describe("themes", () => {
  it("dark en light zijn beschikbaar", () => {
    expect(THEME_NAMES).toEqual(["dark", "light"]);
  });

  it("elk thema definieert precies dezelfde variabelen als :root", () => {
    expect(rootVars.length).toBeGreaterThan(5);
    for (const name of THEME_NAMES) {
      const keys = Object.keys(THEMES[name].vars).sort();
      expect(keys, `thema ${name}`).toEqual(rootVars);
    }
  });

  it("elke variabele heeft een geldige kleur", () => {
    for (const name of THEME_NAMES) {
      for (const [k, v] of Object.entries(THEMES[name].vars)) {
        expect(k.startsWith("--"), `${name}.${k}`).toBe(true);
        expect(v, `${name}.${k}`).toMatch(/^#[0-9a-fA-F]{3,8}$/);
      }
    }
  });
});
