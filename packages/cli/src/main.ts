#!/usr/bin/env node
/**
 * tomeshare — the one configurable local command (P10).
 *
 *   tomeshare inspect  <flow.json> --pdf <book.pdf> [--out <dir>] [...]
 *   tomeshare extract  --pdf <book.pdf> --flow <flow.json> --out <dir>
 *                      --book lotr-core --edition one --profile-data <json>
 *                      [--chunk-size N] [--synthetic-tables N] [--inventory <inv>]
 *   tomeshare extract  --book keepers-elven-rings --edition one --pdf <book.pdf>
 *                      --flow <flow.json> --out <dir> [--chunk-size N] [--inventory <inv>]
 *   tomeshare validate <bundle.json|manifest.json|dir> [--inventory <inv>]
 *
 * Checks before doing work: edition is known for the book, the output
 * location is writable and OUTSIDE the repository (copyrighted text must
 * never land in git), and the flow/pdf pair is what it claims to be.
 * Outputs: manifest.json + chunks/*.json (transport, P09) + summary.json
 * (redacted: counts and codes only). Older v1 single-file bundles remain
 * accepted by `validate` and by the module (compatibility path).
 */

import { createHash } from "node:crypto";
import {
  realpathSync,
  accessSync,
  constants,
  createReadStream,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  assignIds,
  bundleId,
  libraryKey,
  parseInventory,
  planChunks,
  reconcile,
} from "@tomeshare/core";
import {
  validateBundle,
  validateEntry,
  validateManifest,
} from "@tomeshare/schema";
import type { Bundle, ContentEntry } from "@tomeshare/schema";
import {
  assembleAdversaries,
  assembleProgression,
  assembleCrafts,
  assembleHeroicCultures,
  assembleVirtues,
  backgroundEntries,
  equipmentUnitsToEntries,
  extractAdversaries,
  extractCallings,
  extractCommonVirtues,
  extractCrafts,
  extractHeroicCultures,
  extractPatronEntries,
  extractReferenceJournals,
  extractReferenceTables,
  LOTR_VIRTUE_INLINE_REGIONS,
  LOTR_VIRTUE_SECTIONS,
  scanEquipmentTables,
  syntheticTables,
  type FlowPage,
} from "@tomeshare/profiles";

/* ------------------------------- utilities -------------------------------- */

const MAPPER_VERSION = "dnd5e-p07-1";
const REPO_ROOT = resolve(import.meta.dirname, "../../..");

function fail(message: string): never {
  console.error(`tomeshare: ${message}`);
  process.exit(1);
}

type Opts = Record<string, string | boolean>;
function parseArgs(argv: string[]): { positional: string[]; opts: Opts } {
  const positional: string[] = [];
  const opts: Opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq > 0) opts[a.slice(2, eq)] = a.slice(eq + 1);
      else if (argv[i + 1] && !argv[i + 1]!.startsWith("--"))
        opts[a.slice(2)] = argv[++i]!;
      else opts[a.slice(2)] = true;
    } else positional.push(a);
  }
  return { positional, opts };
}

async function sha256File(path: string): Promise<string> {
  const h = createHash("sha256");
  await new Promise<void>((res, rej) =>
    createReadStream(path)
      .on("data", (c) => h.update(c))
      .on("end", () => res())
      .on("error", rej),
  );
  return h.digest("hex");
}

function checkCommon(opts: Opts): { out: string } {
  const book = String(opts.book ?? "");
  const edition = String(opts.edition ?? "");
  if (!Object.hasOwn(KNOWN_BOOKS, book))
    fail(
      `unknown --book ${JSON.stringify(book)} (known: ${Object.keys(KNOWN_BOOKS).join(", ")})`,
    );
  if (!KNOWN_BOOKS[book]!.editions.includes(edition))
    fail(
      `edition ${JSON.stringify(edition)} is not known for ${book} (known: ${KNOWN_BOOKS[book]!.editions.join(", ")})`,
    );
  if (typeof opts.out !== "string" || !isAbsolute(opts.out))
    fail("--out must be an absolute directory");
  let out: string;
  try {
    out = realpathSync(opts.out);
    if (!statSync(out).isDirectory()) fail("--out must be a directory");
    accessSync(out, constants.W_OK | constants.X_OK);
  } catch {
    fail("--out is not an existing writable directory");
  }
  const rel = relative(realpathSync(REPO_ROOT), out);
  if (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`))
    fail("--out must be OUTSIDE the repository");
  return { out };
}
function count(
  opts: Opts,
  key: string,
  fallback: number,
  min: number,
  max: number,
) {
  const raw = opts[key] ?? String(fallback);
  const n = Number(raw);
  if (typeof raw !== "string" || !/^\d+$/.test(raw) || n < min || n > max)
    fail(`--${key} must be an integer from ${min} to ${max}`);
  return n;
}

const KNOWN_BOOKS: Record<
  string,
  { editions: string[]; profileVersion: string }
> = {
  "lotr-core": { editions: ["one"], profileVersion: "lotr-core-p31-2" },
  "keepers-elven-rings": {
    editions: ["one"],
    profileVersion: "keepers-elven-rings-p25-1",
  },
  "ruins-eriador": {
    editions: ["one"],
    profileVersion: "ruins-eriador-p32-5",
  },
  "trials-of-saruman": {
    editions: ["one"],
    profileVersion: "trials-saruman-p34-1",
  },
};

/* -------------------------------- inspect --------------------------------- */

function readFlow(path: string, fingerprint: string | null): FlowPage[] {
  const doc = JSON.parse(readFileSync(path, "utf8"));
  if (fingerprint && doc.fingerprint !== fingerprint)
    fail(
      "flow fingerprint missing or different from PDF; regenerate with layout.mjs --flow",
    );
  if (!Array.isArray(doc.flow)) fail("invalid flow");
  return doc.flow;
}

async function cmdInspect(positional: string[], opts: Opts): Promise<void> {
  const flowPath = positional[0];
  if (!flowPath)
    fail("usage: tomeshare inspect <flow.json> [--pdf <book.pdf>]");
  const pdf = opts.pdf ? String(opts.pdf) : undefined;
  const fingerprint = pdf ? await sha256File(pdf) : null;
  const flow = readFlow(flowPath, fingerprint);
  const kinds = new Map<string, number>();
  for (const page of flow)
    for (const b of page.blocks ?? [])
      kinds.set(b.kind, (kinds.get(b.kind) ?? 0) + 1);
  if (opts.out) checkCommon(opts); // same permission/edition checks apply
  console.log(
    JSON.stringify(
      {
        flow: flowPath,
        pdf: pdf ?? null,
        fingerprint,
        pages: flow.length,
        blocksByKind: Object.fromEntries(kinds),
        ...(opts.out ? { outputCheck: "ok" } : {}),
      },
      null,
      2,
    ),
  );
}

/* -------------------------------- extract ---------------------------------- */

type ProfileData = {
  bookTitle: string;
  cultures: string[];
  callings?: string[];
  crafts?: string[];
};

function assembleCore(
  flow: FlowPage[],
  fingerprint: string,
  edition: string,
  pd: ProfileData,
  opts: Opts,
) {
  const o = { fingerprint, bookTitle: pd.bookTitle, edition };
  const virtues = extractCommonVirtues(flow, fingerprint, {
    sections: LOTR_VIRTUE_SECTIONS,
    inlineRegions: LOTR_VIRTUE_INLINE_REGIONS,
  });
  const cultures = extractHeroicCultures(flow, fingerprint, {
    cultures: pd.cultures,
  });
  const adversaries = extractAdversaries(flow, fingerprint, {});
  const entries: ContentEntry[] = [
    ...assembleVirtues(virtues, o),
    ...assembleHeroicCultures(cultures, o),
    ...assembleAdversaries(adversaries, o),
    ...syntheticTables(o, count(opts, "synthetic-tables", 0, 0, 2000)),
  ];
  const profileWarnings = [
    ...virtues.warnings,
    ...cultures.warnings,
    ...adversaries.warnings,
  ];
  // P13: callings/crafts names are book knowledge and arrive only through
  // profile-data, like cultures.
  if (pd.callings?.length) {
    const callings = extractCallings(flow, fingerprint, {
      callings: pd.callings,
    });
    entries.push(...assembleProgression(flow, { ...o, callings: pd.callings }));
    profileWarnings.push(...callings.warnings);
  }
  if (pd.crafts?.length) {
    const crafts = extractCrafts(flow, fingerprint, { crafts: pd.crafts });
    entries.push(...assembleCrafts(crafts, o));
    profileWarnings.push(...crafts.warnings);
  }
  // P14: the row detector is layout rules (no names), so it runs whenever
  // enabled; units become structured equipment entries.
  if (opts["no-equipment"] === undefined) {
    const equipment = scanEquipmentTables({ flow }, fingerprint);
    entries.push(...equipmentUnitsToEntries(fingerprint, equipment.units, {}));
    console.error(
      `tomeshare: equipment detector: ${equipment.tables.length} tables, ` +
        `${equipment.units.length} units, ` +
        `${equipment.unclaimedRowBlocks} unclaimed row-band blocks`,
    );
  }
  // P12: printed backgrounds are found by chapter layout + the printed
  // proficiencies labels alone (no book knowledge in the repository).
  if (opts["no-backgrounds"] === undefined) {
    const bgs = backgroundEntries(flow, fingerprint, o);
    entries.push(...bgs);
    console.error(`tomeshare: backgrounds: ${bgs.length} entries`);
  }
  // P31: the appendix Patron chapter + the p.19 STARTING PATRONS table
  // become patron-flagged feats (creator Identity offers them, mirroring
  // the Keepers Celeborn/Galadriel feat).
  const patrons = extractPatronEntries(flow, o);
  entries.push(...patrons);
  console.error(`tomeshare: patrons: ${patrons.length} entries`);

  // Collision policy (P09): never ship partial identity.
  const { ids, collisions } = assignIds(
    fingerprint,
    entries.map((e) => ({
      kind: e.kind,
      name: e.name,
      id: e.id,
      sourceKey: e.provenance.sourceKey,
    })),
  );
  if (collisions.length)
    fail(
      `unresolved identity collisions (add provenance.sourceKey in the profile): ${JSON.stringify(collisions).slice(0, 500)}`,
    );
  entries.forEach((e, i) => (e.id = ids[i]!));
  // Canonical links require final, collision-resolved IDs.
  entries.push(...extractReferenceTables({ flow }, o));
  entries.push(...extractReferenceJournals(flow, o, entries));
  return { entries, profileWarnings };
}

async function cmdExtract(_positional: string[], opts: Opts): Promise<void> {
  const t0 = performance.now();
  const { out } = checkCommon(opts);
  const book = String(opts.book);
  const edition = String(opts.edition);
  const flowPath = String(opts.flow ?? "");
  const pdfPath = String(opts.pdf ?? "");
  const pdPath = String(opts["profile-data"] ?? "");
  if (!flowPath || !pdfPath) fail("extract requires --flow and --pdf");
  if (book === "lotr-core" && !pdPath)
    fail(
      `extract --book ${book} requires --profile-data <json> (book knowledge stays out of the repository)`,
    );
  const fingerprint = await sha256File(pdfPath);
  const flow = readFlow(flowPath, fingerprint);
  const profileVersion = KNOWN_BOOKS[book]!.profileVersion;
  let bookTitle: string;
  let entries: ContentEntry[];
  let profileWarnings: { code: string }[] = [];
  if (book === "keepers-elven-rings") {
    // Keepers already resolves IDs and emits references. Only transport is shared.
    const { assembleKeepers } = await import("@tomeshare/profiles");
    bookTitle = "Keepers of the Elven Rings";
    entries = assembleKeepers(flow, { fingerprint, bookTitle, edition });
  } else if (book === "ruins-eriador") {
    // Eriador is a self-contained supplement profile (P32): no profile-data.
    const { assembleEriador } = await import("@tomeshare/profiles");
    bookTitle = "Ruins of Eriador";
    entries = assembleEriador(flow, { fingerprint, bookTitle, edition });
  } else if (book === "trials-of-saruman") {
    // P34: self-contained adventure-book profile; no profile-data.
    const { assembleSarumanTrials } = await import("@tomeshare/profiles");
    bookTitle = "Trials of Saruman";
    entries = assembleSarumanTrials(flow, { fingerprint, bookTitle, edition });
  } else {
    const pd: ProfileData = JSON.parse(readFileSync(pdPath, "utf8"));
    bookTitle = pd.bookTitle;
    ({ entries, profileWarnings } = assembleCore(
      flow,
      fingerprint,
      edition,
      pd,
      opts,
    ));
  }
  if (new Set(entries.map((e) => e.id)).size !== entries.length)
    fail("reference identity collision");
  for (const e of entries) {
    const v = validateEntry(e);
    if (!v.ok)
      fail(
        `entry ${e.name} invalid: ${JSON.stringify(v.errors).slice(0, 300)}`,
      );
  }

  // Chunking + manifest (P09 transport). Chunk identity = internal bundleId.
  const chunkSize = count(opts, "chunk-size", 24, 1, 2000);
  const byId = new Map(entries.map((e) => [e.id, e]));
  const sortedIds = [...new Set(entries.map((e) => e.id))].sort();
  const plans = planChunks(
    libraryKey(fingerprint, book, edition),
    sortedIds,
    chunkSize,
  );
  const runDir = join(
    out,
    `${book}-${edition}-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}`,
  );
  if (!/^[0-9a-f]{16}$/.test(String(opts["library-key"] ?? "0".repeat(16))))
    fail("invalid --library-key");
  const report = opts.inventory
    ? coverage(String(opts.inventory), entries)
    : undefined;
  try {
    mkdirSync(runDir);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST")
      fail("run already exists; choose a fresh --out directory");
    throw e;
  }
  mkdirSync(join(runDir, "chunks"));
  // --library-key pins libraryKey for deterministic replay tests; a value
  // that differs from the derived key is loud, never silent (P10 exit).
  const derivedKey = libraryKey(fingerprint, book, edition);
  const libKey = opts["library-key"] ? String(opts["library-key"]) : derivedKey;
  if (opts["library-key"] && libKey !== derivedKey)
    console.warn(
      `tomeshare: WARNING pinned libraryKey ${libKey} differs from derived ${derivedKey}`,
    );
  const manifestChunks: {
    chunkId: string;
    digest: string;
    bytes: number;
    entries: string[];
  }[] = [];
  const edges: { from: string; to: string }[] = [];
  for (const e of entries) {
    for (const f of (e as unknown as { features?: string[] }).features ?? [])
      if (byId.has(f)) edges.push({ from: e.id, to: f });
    for (const l of e.links ?? [])
      if (l.role !== "optional" && l.target && byId.has(l.target))
        edges.push({ from: e.id, to: l.target });
    for (const r of (e as unknown as { relationships?: { entryId?: string }[] })
      .relationships ?? [])
      if (r.entryId && byId.has(r.entryId))
        edges.push({ from: e.id, to: r.entryId });
  }
  for (const ids of plans) {
    const cid = bundleId(fingerprint, ids);
    const bundle = {
      schemaVersion: 1,
      bundleId: cid,
      generatedAt: new Date().toISOString(),
      book: { fingerprint, title: bookTitle, edition },
      entries: ids.map((id) => byId.get(id)!),
    };
    const file = join(runDir, "chunks", `chunk-${cid}.json`);
    writeFileSync(file, JSON.stringify(bundle, null, 2));
    manifestChunks.push({
      chunkId: cid,
      digest: await sha256File(file),
      bytes: statSync(file).size,
      entries: ids,
    });
  }
  const manifest = {
    manifestVersion: 1,
    libraryKey: libKey,
    book: { fingerprint, title: bookTitle, edition },
    profileVersion,
    schemaVersion: 1,
    mapperVersion: MAPPER_VERSION,
    generatedAt: new Date().toISOString(),
    counts: { chunks: manifestChunks.length, entries: sortedIds.length },
    chunks: manifestChunks,
    edges: [...new Map(edges.map((e) => [`${e.from}>${e.to}`, e])).values()],
  };
  const mv = validateManifest(manifest);
  if (!mv.ok)
    fail(`manifest invalid: ${JSON.stringify(mv.errors).slice(0, 400)}`);
  writeFileSync(
    join(runDir, "manifest.json"),
    JSON.stringify(manifest, null, 2),
  );

  // Redacted summary: counts and codes only, never book text.
  const byKind: Record<string, number> = {};
  for (const e of entries) byKind[e.kind] = (byKind[e.kind] ?? 0) + 1;
  const warnCodes: Record<string, number> = {};
  for (const w of [
    ...profileWarnings,
    ...entries.flatMap((e) => e.warnings ?? []),
  ])
    warnCodes[w.code] = (warnCodes[w.code] ?? 0) + 1;
  const summary = {
    mode: "redacted",
    book,
    edition,
    fingerprint: fingerprint.slice(0, 12) + "…",
    profileVersion,
    libraryKey: libKey,
    chunks: manifestChunks.length,
    entries: sortedIds.length,
    byKind,
    warningsByCode: warnCodes,
    timing: {
      totalMs: Math.round(performance.now() - t0),
      peakRssMb: Math.round(process.memoryUsage.rss() / 1e6),
    },
    coverage: report,
  };
  writeFileSync(join(runDir, "summary.json"), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ runDir, ...summary }, null, 2));
}

function coverage(inventoryPath: string, entries: ContentEntry[]): unknown {
  const invDoc = JSON.parse(readFileSync(inventoryPath, "utf8"));
  const parsed = parseInventory(invDoc);
  if (!parsed.ok) fail("inventory invalid");
  const units = new Map<string, { key: string }>(
    invDoc.units.map((u: { name: string; key: string }) => [
      String(u.name).toLowerCase().trim(),
      u,
    ]),
  );
  const produced = entries.map((e) => {
    const u = units.get(String(e.name).toLowerCase().trim());
    return { key: u ? u.key : "ghost:" + e.name, kind: e.kind };
  });
  const r = reconcile(parsed.data, { synthetic: true, produced });
  return {
    produced: produced.length,
    ghosts: produced.filter((p) => p.key.startsWith("ghost:")).length,
    summary: r.summary,
    families: r.families,
  };
}

/* ------------------------------- validate ---------------------------------- */

async function cmdValidate(positional: string[], opts: Opts): Promise<void> {
  const target = positional[0];
  if (!target)
    fail(
      "usage: tomeshare validate <bundle.json|manifest.json|dir> [--inventory inv.json]",
    );
  let stat;
  try {
    stat = statSync(target);
  } catch {
    fail(`no such file or directory: ${target}`);
  }
  if (stat.isDirectory()) {
    const manifestPath = join(target, "manifest.json");
    if (!existsSyncSafe(manifestPath)) fail("directory has no manifest.json");
    return validateManifestRun(manifestPath, opts);
  }
  const doc = JSON.parse(readFileSync(target, "utf8"));
  if (doc.manifestVersion === 1) return validateManifestRun(target, opts);
  const r = validateBundle(doc);
  if (!r.ok) fail(`bundle invalid: ${JSON.stringify(r.errors).slice(0, 400)}`);
  console.log(
    JSON.stringify(
      {
        file: target,
        ok: true,
        mode: "single-bundle (compatibility path)",
        entries: (r.data as Bundle).entries.length,
        ...(opts.inventory
          ? {
              coverage: coverage(
                String(opts.inventory),
                (r.data as Bundle).entries,
              ),
            }
          : {}),
      },
      null,
      2,
    ),
  );
}

function existsSyncSafe(p: string): boolean {
  try {
    statSync(p);
    return true;
  } catch {
    return false;
  }
}

async function validateManifestRun(
  manifestPath: string,
  opts: Opts,
): Promise<void> {
  const dir = resolve(manifestPath, "..");
  const parsed = validateManifest(
    JSON.parse(readFileSync(manifestPath, "utf8")),
  );
  if (!parsed.ok)
    fail(`manifest invalid: ${JSON.stringify(parsed.errors).slice(0, 400)}`);
  const m = parsed.data;
  const seen = new Set<string>();
  const allEntries: ContentEntry[] = [];
  for (const c of m.chunks) {
    const file = join(dir, "chunks", `chunk-${c.chunkId}.json`);
    if (!existsSyncSafe(file)) fail(`missing chunk file for ${c.chunkId}`);
    const digest = await sha256File(file);
    if (digest !== c.digest) fail(`digest mismatch for chunk ${c.chunkId}`);
    if (statSync(file).size !== c.bytes)
      fail(`size mismatch for chunk ${c.chunkId}`);
    const doc = JSON.parse(readFileSync(file, "utf8"));
    const r = validateBundle(doc);
    if (!r.ok)
      fail(
        `chunk ${c.chunkId} invalid: ${JSON.stringify(r.errors).slice(0, 300)}`,
      );
    const source = (r.data as Bundle).book;
    if (
      source.fingerprint !== m.book.fingerprint ||
      source.title !== m.book.title ||
      source.edition !== m.book.edition
    )
      fail(`chunk ${c.chunkId}: book mismatch`);
    if ((r.data as Bundle).bundleId !== c.chunkId)
      fail(`chunk ${c.chunkId} internal bundleId differs`);
    for (const id of c.entries) {
      if (seen.has(id)) fail(`entry ${id} appears in more than one chunk`);
      seen.add(id);
    }
    const ids = (r.data as Bundle).entries.map((e) => e.id);
    if (
      ids.length !== c.entries.length ||
      !c.entries.every((id) => ids.includes(id))
    )
      fail(`chunk ${c.chunkId} contents differ from manifest listing`);
    allEntries.push(...((r.data as Bundle).entries as ContentEntry[]));
  }
  console.log(
    JSON.stringify(
      {
        manifest: manifestPath,
        ok: true,
        mode: "manifest+chunks",
        libraryKey: m.libraryKey,
        chunks: m.chunks.length,
        entries: seen.size,
        edges: m.edges.length,
        ...(opts.inventory
          ? { coverage: coverage(String(opts.inventory), allEntries) }
          : {}),
      },
      null,
      2,
    ),
  );
}

/* --------------------------------- main ----------------------------------- */

const HELP = `usage:
  tomeshare inspect <flow.json> [--pdf <book.pdf>] [--book B --edition E --out DIR]
  tomeshare extract --book lotr-core --edition one --pdf <book.pdf> --flow <flow.json>
                    --out <dir> --profile-data <json> [--chunk-size 24]
                    [--synthetic-tables N] [--inventory <inv.json>]
  tomeshare extract --book keepers-elven-rings --edition one --pdf <book.pdf>
                    --flow <flow.json> --out <dir> [--chunk-size 24] [--inventory <inv.json>]
  tomeshare validate <bundle.json|manifest.json|dir> [--inventory <inv.json>]`;

const [cmd, ...rest] = process.argv.slice(2);
const { positional, opts } = parseArgs(rest);
if (cmd === "inspect") await cmdInspect(positional, opts);
else if (cmd === "extract") await cmdExtract(positional, opts);
else if (cmd === "validate") await cmdValidate(positional, opts);
else {
  console.log(HELP);
  process.exit(cmd ? 2 : 0);
}
