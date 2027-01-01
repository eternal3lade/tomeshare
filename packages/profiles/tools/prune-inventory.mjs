// Prune false positives from a seeded inventory. Deterministic; prints a
// summary and writes the pruned inventory + a borderline-cases file.
//
//   node packages/profiles/tools/prune-inventory.mjs <seed.json> <out.json> [borderline.json]
//
// Rules are conservative: only unambiguous noise is removed (generic
// subsection labels, captured prose sentences, exact cross-page duplicates).
// Everything uncertain is KEPT and reported as borderline for owner review.
import { readFileSync, writeFileSync } from "node:fs";

const [seedPath, outPath, borderlinePath = null] = process.argv.slice(2);
if (!seedPath || !outPath) {
  console.error(
    "usage: prune-inventory.mjs <seed.json> <out.json> [borderline.json]",
  );
  process.exit(1);
}
const seed = JSON.parse(readFileSync(seedPath, "utf8"));
const NATIVE = new Set([
  "calling",
  "equipment",
  "culture",
  "adversary",
  "reward",
  "virtue",
  "craft",
  "npc",
]);

// Generic subsection labels: real structural headings, never entries.
const GENERIC_LABELS = new Set([
  "calling features",
  "captain titles",
  "cultural traits",
  "typical names",
  "backgrounds",
  "description",
  "virtue",
  "craft or virtue",
  "virtues",
  "callings",
  "cultures",
  "adversaries",
  "rewards",
  "equipment",
  "crafts",
  "starting equipment",
  "features",
  "traits",
  "history",
  "culture and background",
  "playing a",
  "sub_callings",
  "advanced callings",
  "heroic cultures",
]);

const isProse = (name) => {
  const words = name.split(/\s+/);
  if (words.length > 8) return true;
  if (/[,;:]/.test(name)) return true;
  if (/[.!?]$/.test(name.trim()) && name.trim().length > 30) return true;
  // Sentence-like: multiple function words in lowercase positions.
  const lower = name
    .split(" ")
    .slice(1)
    .filter((w) =>
      ["the", "and", "of", "in", "a", "to", "his", "her"].includes(
        w.toLowerCase(),
      ),
    );
  if (words.length >= 4 && lower.length >= 2) return true;
  return false;
};

const kept = [];
const dropped = [];
const borderline = [];
const byKey = new Map();

for (const u of seed.units) {
  const name = u.name.trim();
  const native = NATIVE.has(u.family);

  if (native) {
    if (GENERIC_LABELS.has(name)) {
      dropped.push({ ...u, reason: "generic-subsection-label" });
      continue;
    }
    if (isProse(name)) {
      dropped.push({ ...u, reason: "prose-capture" });
      continue;
    }
  }

  // Exact duplicate (same family + name) anywhere in the book: merge
  // occurrences into one unit for native families (a feature described
  // twice is one entry). For section/reference, same-name sections under
  // different chapters are distinct journals: keep, but note them.
  const key = `${u.family}\u0000${name.toLowerCase()}`;
  if (native && byKey.has(key)) {
    const prev = byKey.get(key);
    prev.occurrences.push(
      ...u.occurrences.filter((p) => !prev.occurrences.includes(p)),
    );
    continue;
  }
  if (native) byKey.set(key, u);

  // Borderline: names that look like variants of other entries
  // ("extra attack (2)" vs "extra attack", "champion way feature" etc.).
  if (native) {
    const base = name
      .toLowerCase()
      .replace(/\s*\((\d+|\d[a-z])\)\s*$/, "")
      .replace(/ (feature|ability)$/, "");
    if (base !== name.toLowerCase() && byKey.has(`${u.family}\u0000${base}`)) {
      borderline.push({
        name,
        family: u.family,
        pages: u.occurrences,
        note: "variant-of-other-entry",
      });
    }
  }
  kept.push(u);
}

const counts = {};
for (const u of kept) counts[u.family] = (counts[u.family] ?? 0) + 1;

const out = {
  ...seed,
  inventoryVersion: seed.inventoryVersion.replace(
    /(seed-\d+|scope-v\d+)/,
    "pruned-v1",
  ),
  units: kept,
};
writeFileSync(outPath, JSON.stringify(out, null, 1));
if (borderlinePath)
  writeFileSync(
    borderlinePath,
    JSON.stringify(
      {
        borderline,
        droppedByReason: dropped.reduce(
          (m, d) => ((m[d.reason] = (m[d.reason] ?? 0) + 1), m),
          {},
        ),
      },
      null,
      1,
    ),
  );

console.log(
  JSON.stringify(
    {
      before: seed.units.length,
      after: kept.length,
      dropped: dropped.length,
      counts,
      borderline: borderline.length,
    },
    null,
    1,
  ),
);
