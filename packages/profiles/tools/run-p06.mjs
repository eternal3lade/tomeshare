// P06 end-to-end (local-only outputs): flow.json → LOTR Core heroic-culture +
// adversary profiles → schema-validated bundle in the workspace.
// Copyrighted text never enters the repo; only this script and diagnostics do.
//
// node packages/profiles/tools/run-p06.mjs <flow.json> <pdf> <out-dir> \
//   [--culture NAME] [--adversary NAME]
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  createReadStream,
} from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { stableId, bundleId } from "@tomeshare/core";
import { extractHeroicCultures } from "../dist/lotr-core/heroic-cultures.js";
import { extractAdversaries } from "../dist/lotr-core/adversaries.js";
import { validateBundle } from "@tomeshare/schema";

// Book knowledge passed as data (P06 scope: 1 culture + 1 adversary).
const CULTURES = [
  "bardings",
  "dwarves of durin's folk",
  "elves of lindon",
  "hobbits of the shire",
  "men of bree",
  "rangers of the north",
];
const BOOK_TITLE = "The Lord of the Rings Roleplaying Core Rulebook";

const [flowPath, pdfPath, outDir, ...flags] = process.argv.slice(2);
if (!flowPath || !pdfPath || !outDir) {
  console.error(
    "usage: run-p06.mjs <flow.json> <pdf> <out-dir> [--culture NAME] [--adversary NAME]",
  );
  process.exit(2);
}
const flag = (name) =>
  flags.find((f) => f.startsWith(`--${name}=`))?.slice(name.length + 3);
const cultureName = flag("culture");
const adversaryName = flag("adversary");

const hash = createHash("sha256");
await new Promise((res, rej) => {
  createReadStream(pdfPath)
    .on("data", (c) => hash.update(c))
    .on("end", res)
    .on("error", rej);
});
const fingerprint = hash.digest("hex");

const flow = JSON.parse(readFileSync(flowPath, "utf8")).flow;
const cultures = extractHeroicCultures(flow, fingerprint, {
  cultures: CULTURES,
  name: cultureName,
});
const adversaries = extractAdversaries(flow, fingerprint, {
  name: adversaryName,
});

const prov = (pages, sectionPath) => ({
  book: { fingerprint, title: BOOK_TITLE },
  pages: pages.map((p) => ({ start: p })),
  sectionPath,
});

const entries = [];
for (const c of cultures.cultures) {
  const featureEntries = c.features.map((f) => ({
    id: stableId(fingerprint, "feature", `${c.name} / ${f.name}`),
    kind: "feature",
    name: f.name,
    body: [{ type: "paragraph", text: f.text }],
    tags: ["culture-feature", "heroic-culture", "lotr-core"],
    provenance: prov(c.pages, ["Heroic Cultures", c.name, "Cultural traits"]),
    warnings: [],
  }));
  entries.push(...featureEntries);
  entries.push({
    id: stableId(fingerprint, "background", c.name),
    kind: "background",
    name: c.name,
    body: [
      ...c.quotes.map((text) => ({ type: "quote", text })),
      ...(c.intro ? [{ type: "paragraph", text: c.intro }] : []),
      ...(c.description
        ? [
            { type: "heading", level: 2, text: "Description" },
            { type: "paragraph", text: c.description },
          ]
        : []),
      ...(c.typicalNames
        ? [
            { type: "heading", level: 2, text: "Typical Names" },
            { type: "paragraph", text: c.typicalNames },
          ]
        : []),
      { type: "heading", level: 2, text: "Cultural Traits" },
      ...c.traits.map((t) => ({
        type: "definition",
        term: t.lead,
        text: t.text,
      })),
    ],
    skillProficiencies: [
      ...new Set(
        c.backgrounds.flatMap((b) =>
          b.skillProficiencies ? b.skillProficiencies.split(/,\s*/) : [],
        ),
      ),
    ],
    toolProficiencies: [
      ...new Set(
        c.backgrounds.flatMap((b) =>
          b.toolProficiency ? [b.toolProficiency] : [],
        ),
      ),
    ],
    features: featureEntries.map((f) => f.id),
    relationships: [
      ...featureEntries.map((f, i) => ({
        type: "feature",
        name: f.name,
        entryId: f.id,
        note: c.features[i]?.text.slice(0, 200),
      })),
      ...c.backgrounds.map((b) => ({
        type: "background",
        name: b.name,
        note: b.text.slice(0, 200),
      })),
    ],
    tags: ["heroic-culture", "lotr-core"],
    provenance: prov(c.pages, ["Heroic Cultures", c.name]),
    warnings: c.warnings,
  });
}

for (const a of adversaries.adversaries) {
  entries.push({
    id: stableId(fingerprint, "adversary", a.name),
    kind: "adversary",
    name: a.name,
    body: [],
    scores: a.scores,
    stats: a.stats,
    traits: a.traits.map((t) => ({
      name: t.name,
      body: [{ type: "paragraph", text: t.text }],
      warnings: [],
    })),
    attacks: a.attacks.map((x) => ({
      name: x.name,
      toHit: `+${x.toHit}`,
      damage: x.damage,
      body: [{ type: "paragraph", text: x.text }],
    })),
    tags: ["adversary", "lotr-core"],
    provenance: prov(a.pages, ["Adversaries", a.name]),
    warnings: a.warnings,
  });
}

const bundle = {
  schemaVersion: 1,
  bundleId: bundleId(
    fingerprint,
    entries.map((e) => e.id),
  ),
  generatedAt: new Date().toISOString(),
  book: { fingerprint, title: BOOK_TITLE },
  entries,
};

const check = validateBundle(bundle);
mkdirSync(outDir, { recursive: true });
writeFileSync(
  join(outDir, "lotr-core-p06-complex.json"),
  JSON.stringify(bundle, null, 2),
);

const diag = {
  fingerprint: fingerprint.slice(0, 12) + "…",
  culturesFound: cultures.stats.cultures,
  culturesExported: cultures.cultures.map((c) => ({
    name: c.name,
    pages: c.pages,
    traits: c.traits.length,
    features: c.features.length,
    backgroundSuggestions: c.backgrounds.length,
  })),
  adversariesFound: adversaries.stats.adversaries,
  adversariesExported: adversaries.adversaries.map((a) => ({
    name: a.name,
    pages: a.pages,
    scores: Object.keys(a.scores).length,
    stats: Object.keys(a.stats),
    traits: a.traits.map((t) => t.name),
    attacks: a.attacks.map((x) => `${x.name} ${x.toHit}`),
    warnings: a.warnings.map((w) => w.code),
  })),
  profileWarnings: [...cultures.warnings, ...adversaries.warnings],
  schemaValid: check.ok,
  schemaErrors: check.ok ? [] : check.errors.slice(0, 10),
  entryIds: entries.map((e) => ({ id: e.id, kind: e.kind, name: e.name })),
};
writeFileSync(
  join(outDir, "p06-diagnostics.json"),
  JSON.stringify(diag, null, 2),
);
console.log(JSON.stringify(diag, null, 2));
