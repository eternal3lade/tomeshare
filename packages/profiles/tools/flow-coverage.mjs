// P11 coverage audit (local-only outputs): flow.json + the entries the
// pipeline actually claims → claim/gap/integrity report with ONLY numbers,
// ids and page ranges (never any extracted prose — Content Handling Policy).
//
//   node packages/profiles/tools/flow-coverage.mjs <flow.json> [--entries RUN_DIR]
//     [--live] [--out OUT_DIR]
//
// --entries  a run directory (manifest.json + chunks/*.json) or a single
//            bundle/chunk JSON — the claimed entries currently exported.
// --live     additionally run the real cultures+adversaries profile
//            extraction over the flow and audit those claims too.
// --out      absolute dir OUTSIDE the repository; default:
//            <workspace>/diagnostics/p11-audit (workspace = repo dir's
//            sibling "<repo>-workspace").
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { auditCoverage } from "../dist/coverage.js";
import { extractHeroicCultures } from "../dist/lotr-core/heroic-cultures.js";
import { extractAdversaries } from "../dist/lotr-core/adversaries.js";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");
const WORKSPACE_DEFAULT = REPO_ROOT + "-workspace";

const args = process.argv.slice(2);
const positional = [];
const flags = {};
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith("--")) {
    if (args[i] === "--live") flags.live = true;
    else flags[args[i].slice(2)] = args[++i];
  } else positional.push(args[i]);
}
const flowPath = positional[0];
if (!flowPath) {
  console.error(
    "usage: flow-coverage.mjs <flow.json> [--entries RUN_DIR] [--live] [--out DIR]",
  );
  process.exit(2);
}

// ---- out dir: absolute + outside the repo (same guard as the CLI) --------
const outDir = resolve(
  flags.out ?? `${WORKSPACE_DEFAULT}/diagnostics/p11-audit`,
);
if (!isAbsolute(outDir)) {
  console.error("--out must be an absolute directory");
  process.exit(2);
}
{
  const rel = relative(REPO_ROOT, outDir);
  if (rel !== "" && !relative(REPO_ROOT, outDir).startsWith("..")) {
    if (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`)) {
      console.error("--out must be OUTSIDE the repository");
      process.exit(2);
    }
  }
}
mkdirSync(outDir, { recursive: true });

// ---- claimed-entry extraction helpers (schema entries → ClaimedEntry) ----
const collectTexts = (node, out) => {
  if (node == null) return;
  if (Array.isArray(node)) {
    for (const n of node) collectTexts(n, out);
    return;
  }
  if (typeof node !== "object") return;
  if (typeof node.text === "string") out.push(node.text);
  if (typeof node.term === "string") out.push(node.term);
  for (const key of ["body", "items", "traits", "attacks", "results"])
    if (node[key] != null) collectTexts(node[key], out);
};

const entryToClaim = (e) => {
  const texts = [];
  // relationship notes are truncated duplicates — excluded on purpose
  collectTexts(
    { body: e.body, traits: e.traits, attacks: e.attacks, results: e.results },
    texts,
  );
  for (const t of [e.name, ...(e.traits ?? []).map((x) => x.name)])
    if (typeof t === "string") texts.push(t);
  return {
    id: String(e.id),
    pages: (e.provenance?.pages ?? [])
      .map((p) => p.start)
      .filter(Number.isFinite),
    texts,
  };
};

const listJson = (dir) => {
  const out = [];
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    const fp = `${dir}/${f.name}`;
    if (f.isDirectory()) out.push(...listJson(fp));
    else if (f.name.endsWith(".json") && f.name !== "summary.json")
      out.push(fp);
  }
  return out;
};

const loadRunEntries = (dirOrFile) => {
  const abs = resolve(dirOrFile);
  if (!existsSync(abs)) {
    console.error(`--entries path not found: ${abs}`);
    process.exit(2);
  }
  const files = [];
  let isFile = true;
  try {
    readFileSync(abs);
  } catch {
    isFile = false;
  }
  if (isFile) files.push(abs);
  else files.push(...listJson(abs));
  const entries = [];
  for (const fp of files) {
    const doc = JSON.parse(readFileSync(fp, "utf8"));
    for (const e of doc.entries ?? []) entries.push(entryToClaim(e));
  }
  return { entries, sources: files };
};

// ---- flow -----------------------------------------------------------------
const flowRaw = readFileSync(flowPath, "utf8");
const flow = JSON.parse(flowRaw).flow;
const fingerprint = createHash("sha256").update(flowRaw).digest("hex");

// ---- claim sources ----------------------------------------------------------
const claimed = [];
const entrySources = [];
if (flags.entries) {
  const loaded = loadRunEntries(resolve(flags.entries));
  claimed.push(...loaded.entries);
  entrySources.push(...loaded.sources);
}
if (flags.live) {
  const cultures = extractHeroicCultures(flow, fingerprint, {
    cultures: [
      "bardings",
      "dwarves of durin's folk",
      "elves of lindon",
      "hobbits of the shire",
      "men of bree",
      "rangers of the north",
    ],
  });
  const adversaries = extractAdversaries(flow, fingerprint, {});
  const textsFor = (parts) =>
    parts.filter((t) => typeof t === "string" && t.length > 0);
  for (const c of cultures.cultures) {
    claimed.push({
      id: `live:culture:${c.name}`,
      pages: c.pages ?? [],
      texts: textsFor([
        c.intro,
        c.description,
        c.typicalNames,
        ...(c.quotes ?? []),
        ...(c.features ?? []).flatMap((f) => [f.name, f.text]),
        ...(c.traits ?? []).flatMap((t) => [t.lead, t.text]),
        ...(c.backgrounds ?? []).flatMap((b) => [b.name, b.text]),
      ]),
    });
  }
  for (const a of adversaries.adversaries) {
    claimed.push({
      id: `live:adversary:${a.name}`,
      pages: a.pages ?? [],
      texts: textsFor([
        a.name,
        ...(a.traits ?? []).flatMap((t) => [t.name, t.text]),
        ...(a.attacks ?? []).flatMap((x) => [x.name, x.text]),
      ]),
    });
  }
  entrySources.push("live:heroic-cultures+adversaries");
}
if (claimed.length === 0) {
  console.error("nothing to audit: pass --entries and/or --live");
  process.exit(2);
}
// merge duplicate ids (live + run dir) by concatenating texts
const byId = new Map();
for (const c of claimed) {
  if (!byId.has(c.id))
    byId.set(c.id, { ...c, texts: [...c.texts], pages: [...c.pages] });
  else {
    const prev = byId.get(c.id);
    prev.texts.push(...c.texts);
    prev.pages.push(...c.pages);
  }
}

// ---- audit + write ----------------------------------------------------------
const report = auditCoverage(flow, [...byId.values()]);
const auditDoc = {
  audit: "p11-coverage",
  schemaVersion: 2,
  synthetic: false,
  generatedAt: new Date().toISOString(),
  flowFile: resolve(flowPath),
  flowSha256: createHash("sha256").update(flowRaw).digest("hex"),
  entrySources,
  claimedEntryCount: byId.size,
  report,
};
// guard: the report itself must not carry extracted prose (only ids/numbers)
const outPath = `${outDir}/coverage-audit.json`;
writeFileSync(outPath, JSON.stringify(auditDoc, null, 1));

// ---- console summary (numbers only) -----------------------------------------
const top = Object.entries(report.unclaimed.byClass)
  .map(([cls, g]) => ({
    cls,
    blocks: g.blocks,
    chars: g.chars,
    clusters: g.clusters.length,
    pageRanges: g.clusters
      .sort((a, b) => b.blocks - a.blocks)
      .slice(0, 10)
      .map((c) => ({
        pages: [c.pageStart, c.pageEnd],
        halves: [c.halfStart, c.halfEnd],
        blocks: c.blocks,
        chars: c.chars,
        sizeRange: c.sizeRange,
        kinds: c.kinds,
      })),
  }))
  .sort((a, b) => b.chars - a.chars);
const entryCoverage = Object.entries(report.perEntry)
  .map(([id, e]) => ({ id, ...e }))
  .sort((a, b) => b.chars - a.chars || a.id.localeCompare(b.id));
console.log(
  JSON.stringify(
    {
      out: outPath,
      totals: report.totals,
      claims: {
        exact: report.claims.exact,
        fuzzy: report.claims.fuzzy,
        ref: report.claims.ref,
        claimedBlocks: report.claims.claimedBlocks,
        claimedChars: report.claims.claimedChars,
      },
      boilerplate: {
        minEntries: report.boilerplate.minEntries,
        blocks: report.boilerplate.blocks,
        chars: report.boilerplate.chars,
        byFanOut: report.boilerplate.byFanOut,
      },
      unclaimed: {
        blocks: report.unclaimed.blocks,
        chars: report.unclaimed.chars,
      },
      conflicts: report.multiClaimed.length,
      entryCoverage: {
        entriesWithClaims: entryCoverage.filter((e) => e.blocks > 0).length,
        entriesWithZeroClaims: entryCoverage.filter((e) => e.blocks === 0)
          .length,
        top: entryCoverage.slice(0, 15),
      },
      defects: Object.fromEntries(
        Object.entries(report.defects).map(([c, d]) => [c, d.count]),
      ),
      topGapClasses: top,
    },
    null,
    1,
  ),
);
