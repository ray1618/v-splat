// Versie in alle drie de plekken zetten + git tag: npm run version -- <x.y.z>
// (package.json, src-tauri/tauri.conf.json, src-tauri/Cargo.toml)

import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ver = process.argv[2];

if (!ver || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(ver)) {
  console.error("Gebruik: npm run version -- <x.y.z>   (bijvoorbeeld 0.2.0)");
  process.exit(1);
}

// package.json — alleen de version-regel vervangen (behoudt opmaak)
const pkgPath = join(root, "package.json");
const pkgRaw = readFileSync(pkgPath, "utf8");
const pkgLine = /^(\s*)"version": "[^"]+"(,?)$/m;
if (!pkgLine.test(pkgRaw)) {
  console.error('Geen "version"-regel gevonden in package.json');
  process.exit(1);
}
writeFileSync(pkgPath, pkgRaw.replace(pkgLine, `$1"version": "${ver}"$2`));

// src-tauri/tauri.conf.json — idem
const confPath = join(root, "src-tauri/tauri.conf.json");
const confRaw = readFileSync(confPath, "utf8");
const confLine = /^(\s*)"version": "[^"]+"(,?)$/m;
if (!confLine.test(confRaw)) {
  console.error('Geen "version"-regel gevonden in tauri.conf.json');
  process.exit(1);
}
writeFileSync(confPath, confRaw.replace(confLine, `$1"version": "${ver}"$2`));

// src-tauri/Cargo.toml — alleen de [package] version (regel begint op kolom 0)
const cargoPath = join(root, "src-tauri/Cargo.toml");
const cargo = readFileSync(cargoPath, "utf8");
const versionLine = /^version = "[^"]+"$/m;
if (!versionLine.test(cargo)) {
  console.error("Geen top-level 'version = ...' gevonden in Cargo.toml");
  process.exit(1);
}
writeFileSync(cargoPath, cargo.replace(versionLine, `version = "${ver}"`));

// git tag v<versie>
try {
  execSync(
    `git -c user.name="Ray" -c user.email="ray@localhost" tag -a "v${ver}" -m "v${ver}"`,
    {
      cwd: root,
      stdio: "inherit",
    },
  );
  console.log(
    `✅ versie ${ver} gezet in package.json, tauri.conf.json, Cargo.toml + git tag v${ver}`,
  );
} catch {
  console.log(`✅ versie ${ver} gezet in 3 bestanden (tag v${ver} bestond al)`);
}
// Changelog regenereren vanuit git tags
try {
  execSync("node scripts/changelog.mjs", { cwd: root, stdio: "inherit" });
} catch {
  console.log("⚠ changelog niet gegenereerd");
}
console.log(
  'Tip: commit daarna: git commit -m "🔖 chore: release v' + ver + '"',
);
