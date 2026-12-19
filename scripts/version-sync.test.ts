// Guard: alle drie de versievelden moeten gelijk zijn.
// Run via: npx vitest run scripts/version-sync.test.ts

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const conf = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
const cargo = readFileSync("src-tauri/Cargo.toml", "utf8");
const cargoVersion = cargo.match(/^version = "([^"]+)"$/m)?.[1];

describe("versie is overal gelijk", () => {
  it("package.json = tauri.conf.json = Cargo.toml", () => {
    expect(pkg.version).toBeTruthy();
    expect(conf.version).toBe(pkg.version);
    expect(cargoVersion).toBe(pkg.version);
  });
});
