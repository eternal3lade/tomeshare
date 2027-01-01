import type { EquipmentEntry } from "@tomeshare/schema";
import type { EquipmentUnit } from "./rules.js";

// P14 bridge from detected equipment rows to schema equipment entries.
// Source-formatted price/burden strings are preserved verbatim (the adapter
// does the system-specific numeric parsing); printed stat columns are kept
// structured under `columns` so the adapter can prove column semantics.

export interface UnitToEntryOptions {
  bookTitle?: string;
  chapter?: string;
}

export function equipmentUnitsToEntries(
  fingerprint: string,
  units: EquipmentUnit[],
  options: UnitToEntryOptions = {},
): EquipmentEntry[] {
  return units.map((unit) => unitToEntry(fingerprint, unit, options));
}

export function unitToEntry(
  fingerprint: string,
  unit: EquipmentUnit,
  options: UnitToEntryOptions = {},
): EquipmentEntry {
  const entry: EquipmentEntry = {
    kind: "equipment",
    id: unit.id,
    name: unit.name,
    summary: [],
    body: [],
    tags: [],
    provenance: {
      book: {
        fingerprint,
        ...(options.bookTitle ? { title: options.bookTitle } : {}),
      },
      pages: unit.pages.map((page) => ({ start: page })),
      sectionPath: options.chapter ? [options.chapter] : [],
      sourceKey: { version: 1, key: unit.key },
    },
    warnings: unit.warnings.map((code) => ({
      code,
      message: code,
      page: unit.pages[0],
    })),
    automation: { enabled: false, payload: [] },
    links: [],
    category: unit.category,
    columns: { ...unit.columns },
  };
  if (unit.cost !== null) entry.price = unit.cost;
  if (unit.weight !== null) entry.burden = unit.weight;
  else if (unit.weightPrintedNone) entry.burden = "—";
  if (unit.duplicateRows > 0) {
    entry.warnings.push({
      code: "equipment.duplicate-rows-merged",
      message: `${unit.duplicateRows} additional identical-key rows merged`,
      page: unit.pages[0],
    });
  }
  return entry;
}
