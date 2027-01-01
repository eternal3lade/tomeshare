// Strict per-family profile inventory: deterministic structural rules per
// family, derived from the book's actual heading hierarchy (verified
// 2026-12-17) instead of generic candidate guessing. This is the
// expected-count generator for P08.
//
//   node packages/profiles/tools/profile-inventory.mjs <flow.json> <out.json> <pdf>
import { readFileSync, writeFileSync } from "node:fs";
import { textItems } from "../../pdf/text-items.mjs";

const [flowPath, outPath, pdfPath] = process.argv.slice(2);
if (!flowPath || !outPath || !pdfPath) {
  console.error("usage: profile-inventory.mjs <flow.json> <out.json> <pdf>");
  process.exit(1);
}
const flow = JSON.parse(readFileSync(flowPath, "utf8")).flow;

const heads = (a, b, min, max, kinds = ["heading", "subhead"]) => {
  const out = [];
  for (const p of flow)
    if (p.page >= a && p.page <= b)
      for (const h of p.blocks)
        if (
          kinds.includes(h.kind) &&
          (h.size ?? 0) >= min &&
          (h.size ?? 0) < max
        )
          out.push({
            page: p.page,
            text: h.text.replace(/\s+/g, " ").trim(),
            y: h.y ?? 0,
          });
  return out.sort((x, y) => x.page - y.page || x.y - y.y);
};
// Merge consecutive large headings on the same page (wrapped names like "dwarves of / durin's folk").
const mergeWrapped = (hs, gap = 60) => {
  const merged = [];
  for (const h of hs) {
    const last = merged[merged.length - 1];
    if (last && last.page === h.page && Math.abs(h.y - last.y) < gap) {
      last.text += " " + h.text;
      continue;
    }
    merged.push({ ...h, text: h.text.toLowerCase() });
  }
  return merged;
};
// Item-level ALL-CAPS lead-in detector: bold entry names survive only as
// separate PDF text items (verified 2026-12-17); paragraph text never does.
const ITEMS = await textItems(pdfPath, 63, 94);
const capNames = (a, b, filter) => {
  const seen = new Map();
  for (const it of ITEMS) {
    if (it.page < a || it.page > b) continue;
    if (!(it.size >= 8 && it.size <= 9.5)) continue;
    const t = it.text.replace(/\s+/g, " ").trim();
    if (
      !/^[A-Z\u00C0-\u024F\x27’.-]{4,30}( [A-Z\u00C0-\u024F\x27’.-]{1,20}){0,4}$/.test(
        t,
      )
    )
      continue;
    const name = t.toLowerCase();
    if (!filter(name)) continue;
    if (seen.has(name)) seen.get(name).pages.push(it.page);
    else seen.set(name, { name, pages: [it.page] });
  }
  return [...seen.values()];
};

const GENERIC = new Set([
  "common virtues",
  "cultural virtues",
  "virtues",
  "rewards",
  "crafts",
  "shadow paths",
  "starting equipment",
  "adventuring gear",
  "items of superior worth",
  "named weapons",
  "ways of the wild",
]);

const units = [];
const add = (family, kind, milestone, name, pages, fidelity = "N") =>
  units.push({
    key: `${family}:${name}`,
    name,
    family,
    kind,
    milestone,
    fidelity,
    occurrences: [...new Set(pages)],
    disposition: { state: "in-scope" },
  });

// Cultures: page-dominating headings (>=29pt) in the cultures chapter.
for (const h of mergeWrapped(heads(28, 46, 29, 60, ["heading"])))
  add("culture", "culture", "P12", h.text, [h.page]);
// Callings: same rule, callings chapter.
for (const h of mergeWrapped(heads(46, 66, 29, 60, ["heading"])))
  add("calling", "class", "P13", h.text, [h.page]);
// Crafts: item-level ALL-CAPS on craft pages ending in -craft.
for (const c of capNames(63, 69, (n) => n.endsWith("-craft")))
  add("craft", "feature", "P13", c.name, c.pages);
// Virtues: item-level ALL-CAPS lead-ins in the virtues chapter.
for (const v of capNames(
  79,
  94,
  (n) => !GENERIC.has(n) && !n.endsWith("-craft"),
))
  add("virtue", "feature", "P12", v.name, v.pages);
// Adversaries: 13pt stat-block headings in the adversary chapter.
for (const h of heads(149, 170, 12.4, 14, ["heading", "subhead"])) {
  const n = h.text.toLowerCase();
  if (GENERIC.has(n) || n.split(" ").length > 5) continue;
  add("adversary", "npc", "P15", n, [h.page]);
}
// Named NPCs (patrons chapter): deferred — patrons do not use page-dominating
// headings (verified 2026-12-17); structural pass arrives with P15.

const counts = {};
for (const u of units) counts[u.family] = (counts[u.family] ?? 0) + 1;

const out = {
  schemaVersion: 1,
  inventoryVersion: "core-rulebook-p08-profile-v1",
  book: "lotr-core",
  edition: "one",
  synthetic: false,
  generatedFrom: flowPath,
  pendingFamilies: {
    equipment: "table rows, not headings — row detector arrives with P14",
    reward:
      "rewards split across hoards/treasure/artefact tables — structural pass with P12",
    npc: "named NPCs (patrons) do not use page-dominating headings — structural pass with P15",
    referenceText:
      "journal chunks generated deterministically at P16; page-anchored, not manually listed",
    adventure:
      "fellowship/journey mechanics are rule sections, not entry units",
  },
  units,
};
writeFileSync(outPath, JSON.stringify(out, null, 1));
console.log(JSON.stringify({ total: units.length, counts }, null, 1));
