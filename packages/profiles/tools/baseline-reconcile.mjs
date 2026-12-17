// P08 baseline: reconcile existing sample-bundle output against the seeded
// coverage inventory. Read-only; prints counts. Usage:
//   baseline-reconcile.mjs <inventory.json> <bundle.json...> [--in-scope family,family]
import { readFileSync } from "node:fs";

import { parseInventory, reconcile } from "@tomeshare/core";

const args = process.argv.slice(2);
const inScopeAt = args.indexOf("--in-scope");
const inScope = [];
if (inScopeAt >= 0)
  inScope.push(...(args.splice(inScopeAt, 2)[1] || "").split(","));
const [invPath, ...bundlePaths] = args;
const invDoc = JSON.parse(readFileSync(invPath, "utf8"));
const units = new Map(
  invDoc.units.map((u) => [u.name.toLowerCase().trim(), u]),
);
for (const f of inScope)
  for (const u of invDoc.units)
    if (u.family === f) u.disposition = { state: "in-scope" };
const parsed = parseInventory(invDoc);
if (!parsed.ok) {
  console.error("inventory invalid", parsed.errors.slice(0, 5));
  process.exit(1);
}
const produced = [];
for (const bp of bundlePaths) {
  let doc = JSON.parse(readFileSync(bp, "utf8"));
  while (Array.isArray(doc) && doc[0] && !("kind" in doc[0])) doc = doc[0];
  const entries = Array.isArray(doc) ? doc : (doc.entries ?? []);
  for (const e of entries) {
    const u = units.get(String(e.name).toLowerCase().trim());
    produced.push({ key: u ? u.key : "ghost:" + e.name, kind: e.kind });
  }
}
const r = reconcile(parsed.data, { synthetic: true, produced });
const fams = Object.fromEntries(
  Object.entries(r.families).filter(([, v]) => v.expected > 0),
);
console.log(
  JSON.stringify(
    {
      produced: produced.length,
      ghosts: produced.filter((p) => p.key.startsWith("ghost:")).length,
      summary: r.summary,
      families: fams,
      missingSample: r.details.missing
        .slice(0, 8)
        .map((m) => ({ family: m.family })),
    },
    null,
    1,
  ),
);
