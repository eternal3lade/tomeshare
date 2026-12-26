#!/usr/bin/env node
// P14 equipment-row inventory pass: runs the deterministic equipment row
// detector (src/equipment/rules.ts) over a real local flow and emits an
// aggregate inventory (table keys, pages, counts only — no printed names)
// OUTSIDE the repository, plus a companion units file with the structured
// rows preserved (cost/damage/properties/weight; missing vs printed-none
// distinguished; variant rows kept as distinct source-keyed units).
//
//   node packages/profiles/tools/equipment-inventory.mjs <flow.json> <out-prefix>
//
// Writes <out-prefix>.inventory.json and <out-prefix>.units.json.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { scanEquipmentTables } from "../dist/equipment/rules.js";

const INVENTORY_SCHEMA_VERSION = 1;
const UNITS_SCHEMA_VERSION = 1;

const [, , flowPath, outPrefix = "equipment-inventory"] = process.argv;
if (!flowPath) {
  console.error(
    "usage: node tools/equipment-inventory.mjs <flow.json> [out-prefix]",
  );
  process.exit(2);
}

const raw = readFileSync(flowPath);
const flow = JSON.parse(raw.toString());
const fingerprint =
  flow.fingerprint ?? createHash("sha256").update(raw).digest("hex");

const scan = scanEquipmentTables(flow, fingerprint);

const categoryOrder = [
  "weapon",
  "armor",
  "gear",
  "service",
  "mount",
  "valuables",
  "reference",
  "other",
];
const categories = {};
for (const category of categoryOrder) {
  const tables = scan.tables.filter((t) => t.category === category);
  if (tables.length === 0) continue;
  const units = scan.units.filter((u) => u.category === category);
  categories[category] = {
    tables: tables.length,
    rows: tables.reduce((n, t) => n + t.rowCount, 0),
    labelRows: tables.reduce((n, t) => n + t.labelRows, 0),
    orphanRows: tables.reduce((n, t) => n + t.orphanRows, 0),
    units: units.length,
    pages: [...new Set(tables.flatMap((t) => [t.page]))].sort((a, b) => a - b),
    unitPages: [...new Set(units.flatMap((u) => u.pages))].sort(
      (a, b) => a - b,
    ),
  };
}

const warningCounts = {};
for (const unit of scan.units) {
  for (const code of unit.warnings) {
    warningCounts[code] = (warningCounts[code] ?? 0) + 1;
  }
}

const inventory = {
  schemaVersion: INVENTORY_SCHEMA_VERSION,
  kind: "equipment-rows",
  generatedFrom: resolve(flowPath).replaceAll("\\", "/"),
  fingerprint,
  pages: flow.flow.length,
  categories,
  totals: {
    tables: scan.tables.length,
    rows: scan.tables.reduce((n, t) => n + t.rowCount, 0),
    labelRows: scan.tables.reduce((n, t) => n + t.labelRows, 0),
    orphanRows: scan.tables.reduce((n, t) => n + t.orphanRows, 0),
    units: scan.units.length,
    unclaimedRowBlocks: scan.unclaimedRowBlocks,
    rollSuppressedTables: scan.tables.filter((t) => t.rollSuppressed).length,
  },
  // keys/pages/counts only — never printed names.
  tables: scan.tables.map((t) => ({
    tableKey: t.tableKey,
    page: t.page,
    y: t.y,
    category: t.category,
    columns: t.columns,
    rows: t.rowCount,
    labelRows: t.labelRows,
    orphanRows: t.orphanRows,
    units: t.units,
    rollSuppressed: t.rollSuppressed,
  })),
  warnings: warningCounts,
};

const unitsDocument = {
  schemaVersion: UNITS_SCHEMA_VERSION,
  kind: "equipment-units",
  generatedFrom: resolve(flowPath).replaceAll("\\", "/"),
  fingerprint,
  count: scan.units.length,
  units: scan.units,
};

for (const [path, value] of [
  [`${outPrefix}.inventory.json`, inventory],
  [`${outPrefix}.units.json`, unitsDocument],
]) {
  const target = resolve(path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

console.log(
  JSON.stringify(
    {
      inventory: resolve(`${outPrefix}.inventory.json`),
      units: resolve(`${outPrefix}.units.json`),
      fingerprint,
      categories: Object.fromEntries(
        Object.entries(categories).map(([c, v]) => [c, v.units]),
      ),
      totals: inventory.totals,
      warnings: warningCounts,
    },
    null,
    2,
  ),
);
