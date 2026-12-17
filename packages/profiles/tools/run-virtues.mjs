// P04 end-to-end (local-only outputs): flow.json → LOTR Core common-virtues
// profile → schema-validated feature bundles written to the workspace.
// Copyrighted text never enters the repo; only this script and diagnostics counts do.
//
// node packages/profiles/tools/run-virtues.mjs <flow.json> <pdf> <out-dir> [--limit 3]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stableId, bundleId } from "@tomeshare/core";
import { extractCommonVirtues } from "../dist/lotr-core/common-virtues.js";
import { validateBundle } from "@tomeshare/schema";

const [flowPath, pdfPath, outDir, ...flags] = process.argv.slice(2);
if (!flowPath || !pdfPath || !outDir) {
  console.error(
    "usage: run-virtues.mjs <flow.json> <pdf> <out-dir> [--limit N]",
  );
  process.exit(2);
}
const limit = Number(
  flags.find((f) => f.startsWith("--limit="))?.slice(8) ?? 3,
);

// book fingerprint (streamed SHA-256)
const hash = createHash("sha256");
await new Promise((res, rej) => {
  createReadStream(pdfPath)
    .on("data", (c) => hash.update(c))
    .on("end", res)
    .on("error", rej);
});
const fingerprint = hash.digest("hex");

const flow = JSON.parse(readFileSync(flowPath, "utf8")).flow;
const result = extractCommonVirtues(flow, fingerprint);

const picked = result.virtues.slice(0, limit);
const buildEntry = (v) => ({
  id: stableId(fingerprint, "feature", v.name),
  kind: "feature",
  name: v.name,
  body: [
    ...(v.description ? [{ type: "paragraph", text: v.description }] : []),
    ...(v.effects.length
      ? [
          {
            type: "list",
            ordered: false,
            items: v.effects.map((text) => ({ text })),
          },
        ]
      : []),
  ],
  tags: ["virtue", "common", "lotr-core"],
  provenance: {
    book: {
      fingerprint,
      title: "The Lord of the Rings Roleplaying Core Rulebook",
    },
    pages: v.pages.map((p) => ({ start: p })),
    sectionPath: ["Virtues", "Common virtues"],
  },
  warnings: v.warnings,
});

const entries = picked.map(buildEntry);
const bundle = {
  schemaVersion: 1,
  bundleId: bundleId(
    fingerprint,
    entries.map((e) => e.id),
  ),
  generatedAt: new Date().toISOString(),
  book: {
    fingerprint,
    title: "The Lord of the Rings Roleplaying Core Rulebook",
  },
  entries,
};

const check = validateBundle(bundle);

// deterministic id-stability proof: build the same ids from a second pass
const rerun = extractCommonVirtues(flow, fingerprint);
const idsStable =
  picked.length === rerun.virtues.slice(0, limit).length &&
  picked.every(
    (v, i) =>
      stableId(fingerprint, "feature", v.name) ===
      stableId(fingerprint, "feature", rerun.virtues[i].name),
  );

mkdirSync(outDir, { recursive: true });
writeFileSync(
  join(outDir, "lotr-core-common-virtues-sample.json"),
  JSON.stringify(bundle, null, 2),
);

const diag = {
  fingerprint: fingerprint.slice(0, 12) + "…",
  stats: result.stats,
  totalVirtuesFound: result.virtues.length,
  exported: entries.map((e) => ({
    name: e.name,
    id: e.id,
    pages: e.provenance.pages,
    descriptionChars: e.body
      .filter((b) => b.type === "paragraph")
      .reduce((n, b) => n + b.text.length, 0),
    effectItems: e.body
      .filter((b) => b.type === "list")
      .reduce((n, b) => n + b.items.length, 0),
    warnings: e.warnings.map((w) => w.code),
  })),
  profileWarnings: result.warnings,
  schemaValid: check.ok,
  schemaErrors: check.ok ? [] : check.errors,
  idsStable,
};
writeFileSync(
  join(outDir, "p04-diagnostics.json"),
  JSON.stringify(diag, null, 2),
);
console.log(JSON.stringify(diag, null, 2));
