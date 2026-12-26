// Genereer CHANGELOG.md vanuit git tags + gitmoji commits (nieuwste versie bovenaan).
// Wordt automatisch gedraaid door `npm run version -- x.y.z` (scripts/set-version.mjs).
// Handmatig: `npm run changelog`

import { execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sh = (c) => execSync(c, { cwd: root, encoding: "utf8" }).trim();

const GROUPS = [
  ["✨", "Features"],
  ["🐛", "Fixes"],
  ["💄", "Style"],
  ["♻️", "Refactor"],
  ["📝", "Docs"],
  ["🧪", "Tests"],
  ["🔖", "Release"],
];

function commitsForRange(range) {
  try {
    return sh(`git log ${range} --no-merges --format="%s"`)
      .split("\n")
      .filter(Boolean);
  } catch {
    return [];
  }
}

function groupCommits(msgs) {
  const buckets = new Map(GROUPS.map(([e, t]) => [e, { title: t, items: [] }]));
  const other = { title: "Other", items: [] };
  for (const m of msgs) {
    const g = GROUPS.find(([e]) => m.startsWith(e));
    if (g) buckets.get(g[0]).items.push(m.replace(g[0], "").trim());
    else other.items.push(m);
  }
  return [...buckets.values(), other].filter((b) => b.items.length > 0);
}

const tags = sh("git tag --sort=-v:refname").split("\n").filter(Boolean); // newest first
if (tags.length === 0) {
  console.log("Geen tags gevonden — changelog overgeslagen");
  process.exit(0);
}

let out =
  "# Changelog\n\nAll notable changes per release (generated from git tags + gitmoji commits — `npm run changelog`)\n";
let prev = null;
for (const tag of [...tags].reverse()) {
  // oudste tag: alle commits tot dan toe; daarna: prev..tag
  const range = prev ? `${prev}..${tag}` : tag;
  const msgs = commitsForRange(range);
  out += `\n## ${tag}\n`;
  for (const b of groupCommits(msgs)) {
    out += `\n### ${b.title}\n`;
    for (const it of b.items) out += `- ${it}\n`;
  }
  prev = tag;
}

writeFileSync(join(root, "CHANGELOG.md"), out);
console.log(
  `✅ CHANGELOG.md gegenereerd (${tags.length} tags: ${tags.join(", ")})`,
);
