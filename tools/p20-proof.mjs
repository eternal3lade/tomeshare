import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { join } from "node:path";
import {
  readFileSync as read,
  writeFileSync as write,
  readdirSync,
  mkdtempSync,
  mkdirSync,
  existsSync,
} from "node:fs";
import {
  mapEntries,
  mapEquipmentEntry,
} from "../packages/foundry-adapter/dist/index.js";
import { normalize, hash, audit } from "./p20-proof-lib.mjs";
const w = "F:/Projects/TomeShare-workspace";
const pdf = join(
  w,
  "sources/The Lord of the Rings Roleplaying - Core Rulebook.pdf",
);
const inv = join(w, "inventory/core-rulebook-p08-frozen-1.json");
const profile = join(w, "profile-data/lotr-core-one.json");
const cli = "packages/cli/dist/main.js";
const json = (p) => JSON.parse(read(p));
const inventory = json(inv);
assert.equal(
  hash(read(inv)),
  "dc3e0d199b74e38f8da673789a4d7cab9377ec7c5c69c733d45acbb6531c8abd",
);
const aliasFile = "tools/p08-frozen-1-aliases.json";
const aliases = existsSync(aliasFile) ? json(aliasFile) : [];
const root = mkdtempSync(join(w, "p20-proof-"));
console.log(root);
const save = (f, x) =>
  write(join(root, f + ".json"), JSON.stringify(x, null, 2));
function tree(dir, prefix = "") {
  const files = new Map();
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const k = prefix + d.name,
      p = join(dir, d.name);
    if (d.isDirectory()) {
      for (const pair of tree(p, k + "/")) files.set(...pair);
    } else {
      assert(d.isFile());
      files.set(k, read(p));
    }
  }
  return files;
}
const hashes = (files) =>
  Object.fromEntries([...files].map(([k, v]) => [k, hash(v)]));
function snapshot() {
  return {
    head: execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim(),
    node: process.version,
    inputs: hashes(
      [
        pdf,
        inv,
        profile,
        ...(existsSync(aliasFile) ? [aliasFile] : []),
        "pnpm-lock.yaml",
        "tools/p20-proof.mjs",
        "tools/p20-proof-lib.mjs",
        ...readdirSync("packages/pdf")
          .filter((n) => n.endsWith(".mjs"))
          .map((n) => "packages/pdf/" + n),
      ].map((p) => [p, read(p)]),
    ),
    build: Object.fromEntries(
      ["cli", "profiles", "core", "schema", "foundry-adapter"].map((p) => [
        p,
        hashes(tree(`packages/${p}/dist`)),
      ]),
    ),
  };
}
const start = snapshot();
save("freeze", start);
function run(label) {
  const out = join(root, label);
  mkdirSync(out);
  function step(name, ...args) {
    console.log(label, name);
    const r = spawnSync(process.execPath, args, {
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    });
    save(label + "-" + name, {
      args,
      status: r.status,
      stdout: r.stdout,
      stderr: r.stderr,
    });
    assert.equal(r.status, 0, `${label}-${name} failed; see external log`);
    return r.stdout;
  }
  const layout = step("layout", "packages/pdf/layout.mjs", pdf, out, "--flow");
  assert.deepEqual(
    json(join(out, "layout.json")).pages.map((p) => p.page),
    Array.from({ length: 240 }, (_, i) => i + 1),
  );
  const stdout = step(
    "extract",
    cli,
    "extract",
    "--book",
    "lotr-core",
    "--edition",
    "one",
    "--pdf",
    pdf,
    "--flow",
    join(out, "flow.json"),
    "--out",
    out,
    "--profile-data",
    profile,
    "--inventory",
    inv,
  );
  const { runDir: dir, ...summary } = JSON.parse(stdout);
  assert.deepEqual(summary, json(join(dir, "summary.json")));
  const check = JSON.parse(
    step("validate", cli, "validate", dir, "--inventory", inv),
  );
  assert.equal(check.manifest, join(dir, "manifest.json"));
  assert.equal(check.ok, true);
  check.manifest = "manifest.json";
  const validation = JSON.stringify([
    layout,
    check,
    ...["layout", "extract", "validate"].map(
      (n) => json(join(root, label + "-" + n + ".json")).stderr,
    ),
  ]);
  const files = tree(out);
  const prefix = dir.slice(out.length + 1) + "/";
  const normalized = normalize(files, prefix);
  const m = json(join(dir, "manifest.json"));
  const entries = m.chunks.flatMap(
    (c) => json(join(dir, "chunks", `chunk-${c.chunkId}.json`)).entries,
  );
  assert.equal(entries.length, m.counts.entries);
  assert.equal(m.counts.chunks, m.chunks.length);
  const coverage = audit(inventory.units, entries, aliases);
  const mapping = entries.map((raw) => {
    const parsed = validateEntry(raw);
    assert(parsed.ok);
    const e = parsed.data;
    const gear =
      e.kind === "equipment" ? mapEquipmentEntry(e, m.libraryKey) : null;
    const types = (gear?.documents ?? mapEntries(e, m.libraryKey)).map(
      (d) => d.documentType,
    );
    return {
      id: e.id,
      name: e.name,
      kind: e.kind,
      category: e.category,
      tags: e.tags,
      types,
      warnings: gear?.warnings ?? e.warnings,
    };
  });
  const journals = mapping.filter((x) => x.types.includes("JournalEntry"));
  const companions = journals.filter(
    (x) =>
      x.types.includes("Item") &&
      ["class", "subclass", "background"].includes(x.kind),
  );
  const exceptions = journals.filter(
    (x) => x.kind !== "journal" && !companions.includes(x),
  );
  const unexpected = exceptions.filter(
    (x) => x.kind !== "equipment" || !["service", "mount"].includes(x.category),
  );
  const report = {
    ...coverage,
    mapping,
    journals,
    companions,
    exceptions,
    unexpected,
    pending: inventory.pendingFamilies,
  };
  save(label + "-coverage", report);
  const raw = hashes(files);
  const stable = Object.fromEntries(normalized);
  save(label + "-files", { raw, stable });
  const stats = {
    files: files.size,
    entries: entries.length,
    chunks: m.chunks.length,
    matched: coverage.matched,
    gaps: coverage.gaps.length,
    extras: coverage.extras.length,
    journals: journals.length,
    exceptions: exceptions.length,
    unexpected: unexpected.length,
  };
  console.log(stats);
  return {
    raw,
    stable,
    stats,
    validation,
    report: hash(JSON.stringify(report)),
  };
}
const a = run("A"),
  b = run("B");
assert.deepEqual(snapshot(), start);
function diff(x, y) {
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].filter(
    (k) => x[k] !== y[k],
  );
}
const changed = diff(a.stable, b.stable);
const deterministic =
  !changed.length && a.validation === b.validation && a.report === b.report;
const pass = deterministic && !a.stats.gaps && !a.stats.unexpected;
const result = {
  pass,
  deterministic,
  rawChanges: diff(a.raw, b.raw),
  changed,
  validationEqual: a.validation === b.validation,
  coverageEqual: a.report === b.report,
  A: a.stats,
  B: b.stats,
};
save("result", result);
console.log({ pass, deterministic, changed });
if (!pass) process.exitCode = 1;
import { validateEntry } from "@tomeshare/schema";
