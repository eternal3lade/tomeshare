import { describe, expect, it } from "vitest";
import type { EquipmentUnit } from "./rules.js";
import { equipmentUnitsToEntries, unitToEntry } from "./entries.js";

const FINGERPRINT = "b".repeat(64);

function unit(over: Partial<EquipmentUnit>): EquipmentUnit {
  return {
    id: "0123456789abcdef",
    key: "equipment:weapon:fakeblade",
    category: "weapon",
    name: "Fakeblade",
    slug: "fakeblade",
    pages: [75],
    cost: "5 s",
    weight: "1 lb.",
    weightPrintedNone: false,
    columns: { damage: "1d6 piercing" },
    notes: [],
    warnings: [],
    tableKey: "t1",
    duplicateRows: 0,
    ...over,
  };
}

describe("equipment unit to entry bridge", () => {
  it("keeps source-formatted price/burden and printed columns verbatim", () => {
    const entry = unitToEntry(FINGERPRINT, unit({}));
    expect(entry.kind).toBe("equipment");
    expect(entry.price).toBe("5 s");
    expect(entry.burden).toBe("1 lb.");
    expect(entry.category).toBe("weapon");
    expect(entry.columns).toEqual({ damage: "1d6 piercing" });
    expect(entry.provenance.book.fingerprint).toBe(FINGERPRINT);
    expect(entry.provenance.pages).toEqual([{ start: 75 }]);
    expect(entry.provenance.sourceKey).toEqual({
      version: 1,
      key: "equipment:weapon:fakeblade",
    });
  });

  it("distinguishes a printed-none weight from an absent weight", () => {
    const printedNone = unitToEntry(
      FINGERPRINT,
      unit({ weight: null, weightPrintedNone: true }),
    );
    expect(printedNone.burden).toBe("—");
    const absent = unitToEntry(FINGERPRINT, unit({ weight: null }));
    expect(absent.burden).toBeUndefined();
  });

  it("surfaces detector warnings and merged duplicates as entry warnings", () => {
    const entry = unitToEntry(
      FINGERPRINT,
      unit({ warnings: ["sub-column-cell"], duplicateRows: 1 }),
    );
    expect(entry.warnings.map((w) => w.code)).toEqual([
      "sub-column-cell",
      "equipment.duplicate-rows-merged",
    ]);
  });

  it("keeps variant identity as distinct source keys", () => {
    const entries = equipmentUnitsToEntries(FINGERPRINT, [
      unit({}),
      unit({
        id: "9999999999999999",
        key: "equipment:weapon:fakeblade,-2",
        slug: "fakeblade,-2",
        columns: { damage: "1d8 slashing" },
      }),
    ]);
    const keys = entries.map((e) => e.provenance.sourceKey?.key);
    expect(new Set(keys).size).toBe(2);
    expect(new Set(entries.map((e) => e.id)).size).toBe(2);
  });
});
