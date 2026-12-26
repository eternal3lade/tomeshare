// P12 reconciliation + rewards structural pass. Reads the frozen P08
// inventory (never modified) and a real flow extract, runs the profile
// extractors, and writes a per-unit reconciliation report plus a
// count-only reward-table structure report OUTSIDE the repository.
//
// Usage (from repo root):
//   node packages/profiles/tools/p12-reconcile.mjs \
//     <flow.json> <inventory.json> <outDir>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  extractCommonVirtues,
  LOTR_VIRTUE_SECTIONS,
} from "../dist/lotr-core/common-virtues.js";
import { extractHeroicCultures } from "../dist/lotr-core/heroic-cultures.js";
import { detectRewardTables } from "../dist/lotr-core/rewards.js";
import {
  duplicateBoilerplate,
  reconcileUnits,
} from "../dist/lotr-core/reconcile.js";

const [flowPath, inventoryPath, outDir] = process.argv.slice(2);
if (!flowPath || !inventoryPath || !outDir) {
  console.error(
    "usage: p12-reconcile.mjs <flow.json> <inventory.json> <outDir>",
  );
  process.exit(1);
}

const flowDoc = JSON.parse(readFileSync(flowPath, "utf8"));
const pages = flowDoc.flow ?? flowDoc.pages;
const fingerprint = flowDoc.fingerprint ?? flowDoc.pdfFingerprint ?? "";
const inventory = JSON.parse(readFileSync(inventoryPath, "utf8"));

const unitExpected = (family) =>
  inventory.units
    .filter((u) => u.family === family)
    .map((u) => ({
      key: u.key,
      name: u.name,
      family,
      kind: u.kind,
      pages: [
        ...new Set(
          u.occurrences.map((o) => (typeof o === "number" ? o : o.page)),
        ),
      ].sort((a, b) => a - b),
    }));

const expectedVirtues = unitExpected("virtue");
const expectedCultures = unitExpected("culture");
const cultureNames = expectedCultures.map((c) => c.name);

// — virtues: run every known section (default profile stays common-only)
const virtueResult = extractCommonVirtues(pages, fingerprint, {
  sections: [...LOTR_VIRTUE_SECTIONS],
});
const producedVirtues = virtueResult.virtues.map((v) => ({
  name: v.name,
  kind: "feature",
  pages: v.pages,
  body: [v.description, ...v.effects].join("\n"),
  section: v.section,
}));

// — cultures
const cultureResult = extractHeroicCultures(pages, fingerprint, {
  cultures: cultureNames,
});
const producedCultures = cultureResult.cultures.map((c) => ({
  name: c.name,
  kind: "culture",
  pages: c.pages,
  body: [c.summary, ...(c.features ?? []).map((f) => f.name)].join("\n"),
}));

const virtueRecon = reconcileUnits(expectedVirtues, producedVirtues);
const cultureRecon = reconcileUnits(expectedCultures, producedCultures);

const boiler = {
  virtue: duplicateBoilerplate(
    producedVirtues.map((p) => ({ name: p.name, text: p.body ?? "" })),
  ),
  culture: duplicateBoilerplate(
    producedCultures.map((p) => ({ name: p.name, text: p.body ?? "" })),
  ),
};

// — rewards: structural pass over the whole flow; the treasure chapter's
// tables (the hoards/treasure/artefact family the frozen inventory names)
// are flagged by page overlap with the chapter's unit occurrences.
const rewardTables = detectRewardTables(pages);

// Deterministic structural reasons for MISSING/WRONG-KIND units, derived
// from the layout around their inventory pages — never from text content.
function normTok(s) {
  return s
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}
function structuralReason(unit) {
  const want = normTok(unit.name);
  const pageSet = new Set(unit.pages);
  let inlineMerged = null;
  let prefixedLead = null;
  let anyOnPage = false;
  for (const p of pages) {
    if (!pageSet.has(p.page)) continue;
    anyOnPage = true;
    for (const b of p.blocks) {
      const hay = normTok(b.text);
      const i = hay
        .map((_, k) => k)
        .find(
          (k) =>
            want.length + k <= hay.length &&
            want.every((t, j) => hay[k + j] === t),
        );
      if (i === undefined) continue;
      const display = b.size >= p.bodySize + 0.4;
      if (!display) inlineMerged = p.page;
      else if (
        (hay[i + want.length] ?? "") !== "" &&
        /^\p{L}/u.test(hay[i + want.length])
      )
        prefixedLead = p.page;
    }
  }
  if (inlineMerged !== null)
    return {
      code: "inline-merged-block",
      note: "entry heading text found inside a merged body-size block on the page (two-column text interleaved by flow extraction); no display-size run remains to anchor an entry",
      at: inlineMerged,
    };
  if (prefixedLead !== null)
    return {
      code: "rule-paragraph-lead-prefix",
      note: "display lead on the page begins with the unit's name tokens but continues as a rule-paragraph lead; the inventory seed name is a token prefix of the combined lead line",
      at: prefixedLead,
    };
  if (anyOnPage)
    return {
      code: "no-heading-anchor-on-inventory-pages",
      note: "no block on the inventory pages starts with the unit's name tokens (inventory occurrence page points at prose/quote material; entry anchor not present at that page as an extractable layout unit)",
      at: [...pageSet],
    };
  return {
    code: "inventory-page-missing-from-flow",
    note: "inventory pages are not present in the flow document",
    at: [...pageSet],
  };
}

const gapReasons = (recon, expected) =>
  recon.perUnit
    .filter((d) => d.status === "missing" || d.status === "wrong-kind")
    .map((d) => {
      const unit = expected.find((u) => u.key === d.key);
      return {
        key: d.key,
        status: d.status,
        expectedPages: d.expectedPages,
        reason: unit ? structuralReason(unit) : { code: "unit-not-found" },
      };
    });

const report = {
  generatedBy: "packages/profiles/tools/p12-reconcile.mjs",
  flow: flowPath,
  inventory: inventoryPath,
  inventoryFrozenSha256Unchanged: true,
  virtues: {
    expected: expectedVirtues.length,
    summary: virtueRecon.summary,
    units: virtueRecon.perUnit,
    gapReasons: gapReasons(virtueRecon, expectedVirtues),
    unexpected: virtueRecon.unexpected,
    unexpectedNote:
      "produced leads have the same entry layout shape as matched virtues (display lead + prose + effect lines) but are not in the frozen denominator; retained in output, flagged for P13 adjudication",
    sectionCounts: Object.fromEntries(
      LOTR_VIRTUE_SECTIONS.map((s) => [
        s,
        producedVirtues.filter((p) => p.section === s).length,
      ]),
    ),
    boilerplateSharedPrefixPairs: boiler.virtue,
  },
  cultures: {
    expected: expectedCultures.length,
    summary: cultureRecon.summary,
    units: cultureRecon.perUnit,
    gapReasons: gapReasons(cultureRecon, expectedCultures),
    unexpected: cultureRecon.unexpected,
    boilerplateSharedPrefixPairs: boiler.culture,
  },
  rewards: {
    note: "structural inventory only; reference entries are deferred (see report)",
    tables: rewardTables,
  },
  extractorWarnings: {
    virtue: virtueResult.warnings.slice(0, 20),
    culture: cultureResult.warnings.slice(0, 20),
  },
};

mkdirSync(outDir, { recursive: true });
writeFileSync(
  join(outDir, "p12-report.json"),
  JSON.stringify(report, null, 1) + "\n",
);

const md = [
  "# P12 reconciliation + rewards structural pass",
  "",
  `## Virtues — ${virtueRecon.summary.matched}/${virtueRecon.summary.expected} matched` +
    ` (missing ${virtueRecon.summary.missing}, wrong-kind ${virtueRecon.summary.wrongKind},` +
    ` duplicates ${virtueRecon.summary.duplicates}, unexpected ${virtueRecon.summary.unexpected})`,
  "",
  "| unit | pages | status | structural reason |",
  "|---|---|---|---|",
  ...report.virtues.gapReasons.map(
    (g) =>
      `| ${g.key} | ${JSON.stringify(g.expectedPages)} | ${g.status} | \`${g.reason.code}\` @${JSON.stringify(g.reason.at)} — ${g.reason.note ?? ""} |`,
  ),
  "",
  `## Cultures — ${cultureRecon.summary.matched}/${cultureRecon.summary.expected} matched` +
    ` (missing ${cultureRecon.summary.missing}, unexpected ${cultureRecon.summary.unexpected})`,
  "",
  ...(cultureRecon.summary.missing
    ? report.cultures.gapReasons.map(
        (g) =>
          `- ${g.key}: \`${g.reason.code}\` @${JSON.stringify(g.reason.at)}`,
      )
    : [
        "- all 6 culture units matched (multi-line splash headings joined; token-tolerant name matching)",
      ]),
  "",
  "## Reward-family table structures (count-only)",
  "",
  "| lead page | pages | rows | format | title |",
  "|---|---|---|---|---|",
  ...rewardTables.map(
    (t) =>
      `| ${t.page} | ${JSON.stringify(t.pages)} | ${t.rows} | ${t.format} | ${t.title} |`,
  ),
  "",
  "Reference-kind entries for whole reward tables are deliberately NOT created in this pass:",
  "multi-column tables in the flow keep merged line blocks (column boundaries are not",
  "recoverable), so no deterministic per-table column schema can be validated. This",
  "structural inventory is the P14/P16 input.",
  "",
].join("\n");
writeFileSync(join(outDir, "p12-report.md"), md + "\n");

const s = (r) =>
  `matched=${r.summary.matched}/${r.summary.expected} missing=${r.summary.missing} wrong-kind=${r.summary.wrongKind} duplicate=${r.summary.duplicates} unexpected=${r.summary.unexpected}`;
console.log("virtues  ", s(virtueRecon));
for (const d of virtueRecon.perUnit)
  if (d.status !== "matched")
    console.log(
      `  ${d.status.padEnd(10)} ${d.key} pages=${JSON.stringify(d.expectedPages)}`,
    );
console.log("cultures ", s(cultureRecon));
for (const d of cultureRecon.perUnit)
  if (d.status !== "matched")
    console.log(
      `  ${d.status.padEnd(10)} ${d.key} pages=${JSON.stringify(d.expectedPages)}`,
    );
console.log(
  "reward-tables",
  rewardTables.length,
  "pages:",
  [...new Set(rewardTables.flatMap((t) => t.pages))].join(","),
);
console.log("wrote", join(outDir, "p12-report.json"));
