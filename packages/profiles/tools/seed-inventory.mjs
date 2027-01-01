// P08 seed-inventory: derives page accounting and candidate content units from
// a full-book flow.json. Book structure (section titles) is profile data; no
// book prose is emitted into the repository. Output stays in the local
// workspace: {book, edition, inventoryVersion, pages:[...], units:[...]}.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

import { normalizeName } from "@tomeshare/core";

const [flowPath, outPath] = process.argv.slice(2);
if (!flowPath || !outPath) {
  console.error("usage: seed-inventory.mjs <flow.json> <inventory.json>");
  process.exit(2);
}
const flow = JSON.parse(readFileSync(flowPath, "utf8")).flow;
const sha = (s, n) => createHash("sha256").update(s).digest("hex").slice(0, n);

// Structural anchors (section titles as data, DL-008): set the region until
// the next anchor. NATIVE = what a full entry of that family maps to.
const NATIVE = {
  culture: { kind: "background", milestone: "P12", fidelity: "N" },
  calling: { kind: "class", milestone: "P13", fidelity: "N" },
  craft: { kind: "feature", milestone: "P13", fidelity: "N" },
  equipment: { kind: "feature", milestone: "P14", fidelity: "N" },
  reward: { kind: "feature", milestone: "P12", fidelity: "N" },
  virtue: { kind: "feature", milestone: "P12", fidelity: "N" },
  adversary: { kind: "adversary", milestone: "P15", fidelity: "N" },
  npc: { kind: "adversary", milestone: "P15", fidelity: "N" },
};
const ANCHOR_TITLES = [
  ["heroic cultures", "culture"],
  ["callings", "calling"],
  ["crafts", "craft"],
  ["equipment", "equipment"],
  ["treasure", "equipment"],
  ["rewards", "reward"],
  ["virtues", "virtue"],
  ["adversaries", "adversary"],
  ["nonplayer characters", "npc"],
];
const REFERENCE_TITLES = [
  "index",
  "landmarks",
  "patrons",
  "shadow points",
  "structure of the game",
  "in the third age",
  "the company",
  "journey",
  "council",
  "how a fellowship",
  "phase works",
  "the middle-earth loremaster",
  "adventuring",
  "middle-earth",
  "eriador",
  "the star of the mist",
  "more than one calling",
  "beyond 10th level",
  "additional rules variants",
  "new skills",
  "adventuring in",
];
const norm = (s) => normalizeName(s);
const anchorFamily = (text) => {
  const n = norm(text);
  return (
    ANCHOR_TITLES.find(([t]) => n === norm(t))?.[1] ??
    (REFERENCE_TITLES.some((t) => n === norm(t)) ? "reference" : undefined)
  );
};
const NAME_LIKE = /^[\p{L}][\p{L}\p{N}\u2019'(). -]{1,60}$/u;
const looksLikeName = (t) =>
  NAME_LIKE.test(t) &&
  !/^\d/.test(t) &&
  t === t.replace(/\s+/g, " ").trim() &&
  t
    .split(" ")
    .some(
      (w) =>
        (w[0] && w[0] === w[0].toUpperCase() && w !== w.toUpperCase()) ||
        /[-\u2019']/.test(w),
    ) &&
  !/[.\u2011-]$/.test(t);

// ---- page accounting (merge halves into pages) ----
const byPage = new Map();
for (const p of flow) {
  const e = byPage.get(p.page) ?? { blocks: 0, body: 0, chars: 0 };
  e.blocks += p.blocks.length;
  e.body += p.blocks.filter((b) => b.kind === "body").length;
  e.chars += p.blocks.reduce((s, b) => s + b.text.length, 0);
  byPage.set(p.page, e);
}
const halves = new Map();
for (const p of flow) halves.set(p.page, (halves.get(p.page) ?? 0) + 1);
const pages = [...byPage.entries()]
  .sort((a, b) => a[0] - b[0])
  .map(([page, e]) => ({
    page,
    class:
      halves.get(page) > 1
        ? "spread"
        : e.chars === 0
          ? "image-only"
          : page <= 6
            ? "front-matter"
            : e.body === 0
              ? "decorative-or-index"
              : "content",
    chars: e.chars,
  }));

// ---- headings in reading order ----
const headings = [];
for (const p of flow)
  for (const b of p.blocks)
    headings.push({
      page: p.page,
      y: b.y ?? 0,
      text: b.text,
      size: b.size,
      tier:
        b.kind === "subhead" ? "subhead" : b.size >= 25 ? "chapter" : "section",
    });
headings.sort((a, b) => a.page - b.page || a.y - b.y);

// Table-of-contents pages: >3 known anchor/reference titles on one page.
const anchorHits = new Map();
for (const h of headings)
  if (anchorFamily(h.text))
    anchorHits.set(h.page, (anchorHits.get(h.page) ?? 0) + 1);
const tocPages = new Set(
  [...anchorHits].filter(([, n]) => n > 3).map(([p]) => p),
);

const units = [];
const seen = new Map();
const region = { family: "unclassified" };
const pageRegion = new Map();
const add = (u) => {
  let key = `unit:${u.page}:${sha(u.kind + "|" + norm(u.name), 12)}`;
  for (let i = 2; seen.has(key); i++) key = `${key}#${i}`;
  const dup = seen.get(norm(u.name) + "|" + u.kind);
  if (dup && u.page - dup.page <= 3) {
    dup.occurrences.push(u.page);
    return;
  } // running-head repeat
  const rec = {
    key,
    name: u.name,
    kind: u.kind,
    family: u.family,
    milestone: u.milestone,
    fidelity: u.fidelity,
    disposition: { state: "unreviewed" },
    review: "seeded-candidate",
    occurrences: [u.page],
  };
  seen.set(key, rec);
  seen.set(norm(u.name) + "|" + u.kind, rec);
  units.push(rec);
};

for (const h of headings) {
  if (tocPages.has(h.page)) continue;
  const fam = h.tier !== "subhead" ? anchorFamily(h.text) : undefined;
  if (fam) {
    region.family = fam;
    pageRegion.set(h.page, fam);
    add({
      page: h.page,
      name: h.text,
      kind: "journal",
      family: "section",
      milestone: "P16",
      fidelity: "R",
    });
    continue;
  }
  if (h.tier === "subhead" && NATIVE[region.family]) {
    const n = NATIVE[region.family];
    add({
      page: h.page,
      name: h.text,
      kind: n.kind,
      family: region.family,
      milestone: n.milestone,
      fidelity: "R",
    });
    continue;
  }
  if (
    (h.tier === "chapter" || h.tier === "section") &&
    NATIVE[region.family] &&
    looksLikeName(h.text)
  ) {
    const n = NATIVE[region.family];
    add({
      page: h.page,
      name: h.text,
      kind: n.kind,
      family: region.family,
      milestone: n.milestone,
      fidelity: n.fidelity,
    });
    continue;
  }
  if (h.tier === "chapter") {
    add({
      page: h.page,
      name: h.text,
      kind: "journal",
      family: "chapter",
      milestone: "P16",
      fidelity: "R",
    });
    continue;
  }
  if (h.tier === "section" && region.family !== "unclassified") {
    add({
      page: h.page,
      name: h.text,
      kind: "journal",
      family: region.family === "reference" ? "reference" : "section",
      milestone: "P16",
      fidelity: "R",
    });
  }
}

// Entry names often appear as bold ALL-CAPS prefixes inside body paragraphs
// (virtues, rewards, equipment). Extract as candidates in native regions.
const cumRegion = new Map();
{
  let cur = "unclassified";
  const maxPage = Math.max(...pages.map((p) => p.page));
  for (let pg = 1; pg <= maxPage; pg++) {
    if (pageRegion.has(pg)) cur = pageRegion.get(pg);
    cumRegion.set(pg, cur);
  }
}
const BOLD_PREFIX =
  /^((?:[A-Z\u00C0-\u024F][A-Z\u00C0-\u024F\x27.\u2019-]{1,25}\s+){0,3}[A-Z\u00C0-\u024F][A-Z\u00C0-\u024F\x27.\u2019-]{1,25})\s+(?=[A-Z][a-z])/;
for (const p of flow)
  for (const b of p.blocks) {
    if (b.kind !== "body" || !(b.size > 8 && b.size < 11)) continue;
    const m = BOLD_PREFIX.exec(b.text);
    const fam = cumRegion.get(p.page);
    if (!m || !NATIVE[fam]) continue;
    const n = NATIVE[fam];
    add({
      page: p.page,
      name: m[1].toLowerCase(),
      kind: n.kind,
      family: fam,
      milestone: n.milestone,
      fidelity: "R",
    });
  }

const inventory = {
  synthetic: false,
  local: true,
  book: "The Lord of the Rings Roleplaying \u2014 Core Rulebook",
  edition: "p08-seed",
  inventoryVersion: "p08-seed-2",
  generatedFrom: {
    flow: flowPath,
    tool: "packages/profiles/tools/seed-inventory.mjs",
  },
  pages,
  units,
};
writeFileSync(outPath, JSON.stringify(inventory, null, 1));
const classes = Object.groupBy(pages, (p) => p.class);
const byFam = Object.groupBy(units, (u) => u.family);
console.log(
  JSON.stringify(
    {
      tocPages: [...tocPages],
      pages: Object.fromEntries(
        Object.entries(classes).map(([k, v]) => [k, v.length]),
      ),
      unitsTotal: units.length,
      byFamily: Object.fromEntries(
        Object.entries(byFam)
          .map(([k, v]) => [k, v.length])
          .sort(),
      ),
    },
    null,
    1,
  ),
);
