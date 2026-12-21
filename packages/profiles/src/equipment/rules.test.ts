import { describe, expect, it } from "vitest";
import type { FlowBlock, FlowPage } from "../flow.js";
import { scanEquipmentTables } from "./rules.js";

const FP = "a".repeat(64);

function block(
  kind: FlowBlock["kind"],
  x: number,
  y: number,
  size: number,
  text: string,
): FlowBlock {
  return { kind, col: 0, x, y, size, text };
}

function page(pageNo: number, blocks: FlowBlock[]): FlowPage {
  return {
    page: pageNo,
    half: 0,
    width: 612,
    height: 790,
    bodySize: 10,
    blocks,
  };
}

function flow(...pages: FlowPage[]) {
  return { flow: pages };
}

// Synthetic fixture: a two-band weapon table. Printed column schema only.
function weaponPage(pageNo = 5, offset = 0): FlowPage {
  const y = (n: number) => 683 - n * 18 + offset;
  return page(pageNo, [
    block("small", 79, y(0), 7.0, "WEAPON COST"),
    block("small", 250, y(0), 7.0, "DAMAGE PROPERTIES WEIGHT"),
    block("body", 79, y(1), 8.0, "Group Label One"),
    block("body", 79, y(2), 8.0, "Fakehammer 2 c"),
    block("body", 235, y(2), 8.0, "1d6 bludgeoning - 3 lbs"),
    block("body", 79, y(3), 8.0, "Fakeblade 5 s"),
    block(
      "body",
      235,
      y(3),
      8.0,
      "1d4 piercing Finesse, light, thrown (range 20/60) 1 lb.",
    ),
    block("body", 79, y(4), 8.0, "Fakepike, Long 20 s"),
    block(
      "body",
      235,
      y(4),
      8.0,
      "1d8 piercing Ammunition (range 150/600), heavy, 3 lbs two-handed",
    ),
  ]);
}

describe("table detection by printed column schema", () => {
  it("carries a printed section band into weapon rows as proficiency", () => {
    const y = (n: number) => 683 - n * 18;
    const scan = scanEquipmentTables(
      flow(
        page(5, [
          block("small", 79, y(0), 7.0, "WEAPON COST"),
          block("small", 250, y(0), 7.0, "DAMAGE PROPERTIES WEIGHT"),
          block("body", 79, y(1), 8.0, "Simple Melee Weapons"),
          block("body", 79, y(2), 8.0, "Fakehammer 2 c"),
          block("body", 235, y(2), 8.0, "1d6 bludgeoning - 3 lbs"),
          block("body", 79, y(3), 8.0, "MARTIAL MELEE WEAPONS"),
          block("body", 79, y(4), 8.0, "Fakemattock 20 s"),
          block(
            "body",
            235,
            y(4),
            8.0,
            "1d12 piercing Heavy, two-handed 8 lbs",
          ),
        ]),
      ),
      FP,
    );
    const units = scan.units.filter((u) => u.category === "weapon");
    expect(
      units.find((u) => u.name === "Fakehammer")!.columns["proficiency"],
    ).toBe("Simple Melee");
    expect(
      units.find((u) => u.name === "Fakemattock")!.columns["proficiency"],
    ).toBe("Martial Melee");
  });

  it("classifies a weapon table from its DAMAGE column", () => {
    const scan = scanEquipmentTables(flow(weaponPage()), FP);
    expect(scan.tables).toHaveLength(1);
    expect(scan.tables[0]!.category).toBe("weapon");
    expect(scan.tables[0]!.columns).toContain("damage");
  });

  it("classifies armor / gear / service / mount / valuables", () => {
    const mk = (headers: [number, number, string][], pageNo: number) =>
      page(
        pageNo,
        headers.map(([x, y, t]) => block("small", x, y, 7.0, t)),
      );
    const scan = scanEquipmentTables(
      flow(
        mk(
          [
            [79, 683, "ARMOUR COST"],
            [259, 683, "ARMOUR CLASS WEIGHT"],
          ],
          1,
        ),
        mk([[79, 683, "ITEM COST WEIGHT"]], 2),
        mk([[79, 683, "ITEM OR SERVICE COST"]], 3),
        mk(
          [
            [79, 683, "MOUNT COST"],
            [274, 683, "SPEED CARRYING CAPACITY"],
          ],
          4,
        ),
        mk([[79, 683, "DESCRIPTION VALUE"]], 5),
      ),
      FP,
    );
    expect(scan.tables.map((t) => t.category)).toEqual([
      "armor",
      "gear",
      "service",
      "mount",
      "valuables",
    ]);
  });

  it("ignores non-header blocks (titles, prose) as table heads", () => {
    const scan = scanEquipmentTables(
      flow(
        page(1, [
          block("body", 79, 685, 9.0, "SOME SECTION TITLE"),
          block("body", 79, 650, 8.0, "Fake thing 1 c —"),
        ]),
      ),
      FP,
    );
    expect(scan.tables).toHaveLength(0);
    expect(scan.unclaimedRowBlocks).toBe(1);
  });
});

describe("row assembly", () => {
  it("pairs name and value cells by matching y and reports group labels", () => {
    const scan = scanEquipmentTables(flow(weaponPage()), FP);
    const units = scan.units.filter((u) => u.category === "weapon");
    expect(units).toHaveLength(3);
    const table = scan.tables[0]!;
    expect(table.rowCount).toBe(4); // 3 item rows + 1 group-label row
    expect(table.labelRows).toBe(1);
  });

  it("does not pair cells more than the tolerance apart", () => {
    const p = page(5, [
      block("small", 79, 683, 7.0, "WEAPON COST"),
      block("small", 250, 683, 7.0, "DAMAGE WEIGHT"),
      block("body", 79, 665, 8.0, "Fakeblade 5 s"),
      block("body", 235, 647, 8.0, "1d4 piercing 1 lb."), // one pitch away
    ]);
    const scan = scanEquipmentTables(flow(p), FP);
    const u = scan.units[0]!;
    expect(u.cost).toBe("5 s");
    expect(u.columns.damage).toBeUndefined();
    expect(u.warnings).toContain("value-row-unaligned");
  });

  it("continues a table onto the next page when rows start at the top", () => {
    const scan = scanEquipmentTables(
      flow(
        page(1, [
          block("small", 79, 491, 7.0, "ITEM COST WEIGHT"),
          block("body", 79, 473, 8.0, "Fake widget 1 c —"),
        ]),
        page(2, [
          block("body", 79, 652, 8.0, "Fake gadget 2 s 5 lbs"),
          block("body", 79, 634, 8.0, "Fake widget 1 c —"),
        ]),
      ),
      FP,
    );
    expect(scan.tables).toHaveLength(1);
    // "Fake widget" continues onto page 2 and merges into one unit.
    expect(scan.units).toHaveLength(2);
    const continued = scan.units.find((u) => u.slug === "fake-gadget")!;
    expect(continued.pages).toEqual([2]);
  });

  it("does not continue a table when rows start mid-page", () => {
    const scan = scanEquipmentTables(
      flow(
        page(1, [
          block("small", 79, 491, 7.0, "ITEM COST WEIGHT"),
          block("body", 79, 473, 8.0, "Fake widget 1 c —"),
        ]),
        page(2, [block("body", 79, 300, 8.0, "Fake gadget 2 s 5 lbs")]),
      ),
      FP,
    );
    expect(scan.units).toHaveLength(1);
    expect(scan.unclaimedRowBlocks).toBe(1);
  });
});

describe("value parsing", () => {
  const gearRow = (text: string) =>
    scanEquipmentTables(
      flow(
        page(1, [
          block("small", 79, 683, 7.0, "ITEM COST WEIGHT"),
          block("body", 79, 665, 8.0, text),
        ]),
      ),
      FP,
    ).units[0];

  it("parses inline name, cost and weight", () => {
    const u = gearRow("Fake lantern 5 c 1 lb.")!;
    expect(u.name).toBe("Fake lantern");
    expect(u.cost).toBe("5 c");
    expect(u.weight).toBe("1 lb.");
    expect(u.weightPrintedNone).toBe(false);
  });

  it("distinguishes printed-none weight from a numeric weight", () => {
    const dashed = gearRow("Fake bell 1 s —")!;
    expect(dashed.weight).toBeNull();
    expect(dashed.weightPrintedNone).toBe(true);
    const zero = gearRow("Fake ring 5 s 0 lbs")!;
    expect(zero.weight).toBe("0 lbs");
  });

  it("parses a cost printed inside a trailing parenthetical", () => {
    const u = gearRow("Fake stabling (per beast, per day, 5 c includes feed)")!;
    expect(u.name).toBe("Fake stabling");
    expect(u.cost).toBe("5 c");
    expect(u.notes.join(" ")).toContain("includes feed");
  });

  it("keeps quantity-bearing name text intact", () => {
    const u = gearRow("Fake arrows (20) 1 s 1 lb.")!;
    expect(u.name).toBe("Fake arrows (20)");
    expect(u.cost).toBe("1 s");
  });

  it("parses weapon damage exactly as printed and mid-row weight", () => {
    const scan = scanEquipmentTables(flow(weaponPage()), FP);
    const byName = new Map(scan.units.map((u) => [u.name, u]));
    const hammer = byName.get("Fakehammer")!;
    expect(hammer.columns.damage).toBe("1d6 bludgeoning");
    expect(hammer.weight).toBe("3 lbs");
    expect(hammer.columns.properties).toBeUndefined(); // printed "-" is absence
    const long = byName.get("Fakepike, Long")!;
    expect(long.columns.damage).toBe("1d8 piercing");
    expect(long.weight).toBe("3 lbs");
    expect(long.columns.properties).toBe(
      "Ammunition (range 150/600), heavy, two-handed",
    );
  });

  it("parses armor columns including AC with dex cap and relative AC", () => {
    const p = page(1, [
      block("small", 79, 683, 7.0, "ARMOUR COST"),
      block("small", 259, 683, 7.0, "ARMOUR CLASS FATIGUE WEIGHT"),
      block("body", 79, 665, 8.0, "Fake hide 10 s"),
      block("body", 259, 665, 8.0, "12 + Dex mod. (max 2) — 12 lbs"),
      block("body", 79, 647, 8.0, "Fake shield 10 s"),
      block("body", 259, 647, 8.0, "+2 — 6 lbs"),
      block("body", 79, 629, 8.0, "Fake mail 20 g"),
      block("body", 259, 629, 8.0, "15 Disadvantage 50 lbs"),
    ]);
    const scan = scanEquipmentTables(flow(p), FP);
    const byName = new Map(scan.units.map((u) => [u.name, u]));
    const hide = byName.get("Fake hide")!;
    expect(hide.columns.ac).toBe("12 + Dex mod. (max 2)");
    expect(hide.weight).toBe("12 lbs");
    expect(hide.columns.fatigue).toBeUndefined();
    const shield = byName.get("Fake shield")!;
    expect(shield.columns.ac).toBe("+2");
    const mail = byName.get("Fake mail")!;
    expect(mail.columns.ac).toBe("15");
    expect(mail.columns.fatigue).toBe("Disadvantage");
    expect(mail.cost).toBe("20 g");
  });

  it("parses mount stat columns", () => {
    const p = page(1, [
      block("small", 80, 587, 7.0, "MOUNT COST"),
      block("small", 274, 587, 7.0, "SPEED CARRYING CAPACITY CONSTITUTION"),
      block("small", 80, 569, 8.0, "Fake beast 50 s"),
      block("small", 275, 569, 8.0, "40 ft. 540 lbs 13 (+1)"),
    ]);
    const u = scanEquipmentTables(flow(p), FP).units[0]!;
    expect(u.columns.speed).toBe("40 ft.");
    expect(u.columns.carryingCapacity).toBe("540 lbs");
    expect(u.columns.constitution).toBe("13 (+1)");
  });

  it("extracts embedded sub-table rows carried inside a value cell", () => {
    const p = page(1, [
      block("small", 79, 671, 7.0, "ITEM"),
      block("small", 208, 671, 7.0, "COST WEIGHT Other Gear"),
      block("body", 79, 653, 8.0, "Fake tools"),
      block("body", 79, 635, 8.0, "Fake supplies"),
      block("small", 210, 636, 8.0, "20 s 9 lbs Fake kit 5 s 3 lbs"),
    ]);
    const scan = scanEquipmentTables(flow(p), FP);
    const names = scan.units.map((u) => u.name).sort();
    expect(names).toEqual(["Fake kit", "Fake supplies"]);
    const kit = scan.units.find((u) => u.name === "Fake kit")!;
    expect(kit.cost).toBe("5 s");
    expect(kit.weight).toBe("3 lbs");
    expect(scan.tables[0]!.labelRows).toBe(1); // Fake tools: no value cell
  });

  it("treats a value cell without a name row as an orphan, never a unit", () => {
    const p = page(1, [
      block("small", 79, 671, 7.0, "ITEM"),
      block("small", 208, 671, 7.0, "COST WEIGHT"),
      block("small", 210, 500, 8.0, "25 s 2 lbs"),
    ]);
    const scan = scanEquipmentTables(flow(p), FP);
    expect(scan.units).toHaveLength(0);
    expect(scan.tables[0]!.orphanRows).toBe(1);
  });
});

describe("table suppression and identity", () => {
  it("suppresses roll tables (numeric or dice first cells) to zero units", () => {
    const p = page(1, [
      block("small", 79, 672, 7.0, "D20 VALUE ROLLS"),
      block("small", 79, 653, 8.0, "1-14 -"),
      block("small", 79, 635, 8.0, "15-17 Fake wonder"),
      block("small", 79, 617, 8.0, "18-19 Fake relic"),
      block("small", 79, 599, 8.0, "20 Fake treasure"),
    ]);
    const scan = scanEquipmentTables(flow(p), FP);
    expect(scan.tables[0]!.category).toBe("reference");
    expect(scan.units).toHaveLength(0);
    expect(scan.tables[0]!.rollSuppressed).toBe(true);
  });

  it("keeps variant rows distinct by key", () => {
    const p = page(1, [
      block("small", 79, 683, 7.0, "WEAPON COST"),
      block("small", 235, 683, 7.0, "DAMAGE WEIGHT"),
      block("body", 79, 665, 8.0, "Fake spear 1 s"),
      block("body", 235, 665, 8.0, "1d6 piercing 3 lbs"),
      block("body", 79, 647, 8.0, "Fake spear, Short 5 c"),
      block("body", 235, 647, 8.0, "1d6 piercing 2 lbs"),
    ]);
    const scan = scanEquipmentTables(flow(p), FP);
    expect(scan.units).toHaveLength(2);
    expect(new Set(scan.units.map((u) => u.key)).size).toBe(2);
    expect(scan.units.every((u) => u.id.match(/^[0-9a-f]{16}$/))).toBe(true);
  });

  it("merges duplicate rows onto one unit with both pages", () => {
    const p = page(1, [
      block("small", 79, 683, 7.0, "ITEM COST WEIGHT"),
      block("body", 79, 665, 8.0, "Fake rope 1 s 10 lbs"),
      block("body", 79, 647, 8.0, "Fake rope 1 s 10 lbs"),
    ]);
    const scan = scanEquipmentTables(flow(p), FP);
    expect(scan.units).toHaveLength(1);
    expect(scan.units[0]!.pages).toEqual([1]);
    expect(scan.units[0]!.duplicateRows).toBe(1);
  });

  it("is deterministic: identical input yields identical output", () => {
    const f = flow(weaponPage(5), weaponPage(6, -30));
    const a = scanEquipmentTables(f, FP);
    const b = scanEquipmentTables(f, FP);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});
