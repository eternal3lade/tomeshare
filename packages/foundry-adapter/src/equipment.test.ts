import type { EquipmentEntry } from "@tomeshare/schema";
import { describe, expect, it } from "vitest";
import { FLAG_KEY, mapEntries } from "./map.js";
import { mapEquipmentEntry } from "./equipment.js";

const BUNDLE = "core";

function entry(over: Partial<EquipmentEntry>): EquipmentEntry {
  return {
    kind: "equipment",
    id: "0123456789abcdef",
    name: "Fakeblade",
    summary: [],
    body: [],
    tags: [],
    provenance: {
      book: {
        fingerprint: "a".repeat(64),
        title: "Fake Rulebook",
      },
      pages: [{ start: 75 }],
      sectionPath: [],
      sourceKey: { version: 1, key: "equipment:weapon:fakeblade" },
    },
    warnings: [],
    automation: { enabled: false, payload: [] },
    links: [],
    category: "weapon",
    ...over,
  } as EquipmentEntry;
}

const flagsOf = (data: Record<string, unknown>) =>
  (data.flags as Record<string, Record<string, unknown>>)[FLAG_KEY];

type ItemSystem = {
  damage?: {
    value?: string;
    parts?: {
      types?: string[];
      number?: number;
      denomination?: number;
      bonus?: string;
    }[];
  };
  price?: { value?: number; unit?: string };
  weight?: number;
  weapon?: {
    properties?: string[];
    propertiesRaw?: string[];
    range?: { normal?: number; long?: number };
  };
  armor?: { ac?: { value?: number }; value?: number; dex?: number | null };
  type: { value?: string; baseItem?: string };
};

const systemOf = (data: Record<string, unknown>) => data.system as ItemSystem;

describe("weapon rows map to native weapon Items", () => {
  it("maps printed damage exactly, without invented modifiers", () => {
    const result = mapEquipmentEntry(
      entry({
        price: "5 s",
        burden: "1 lb.",
        columns: {
          damage: "1d6 piercing",
          properties: "Finesse, light, thrown (range 20/60)",
          proficiency: "Simple Melee",
        },
      }),
      BUNDLE,
    );
    expect(result.warnings).toEqual([]);
    expect(result.documents).toHaveLength(1);
    const doc = result.documents[0]!;
    expect(doc.documentType).toBe("Item");
    const data = doc.data as Record<string, unknown>;
    expect(data.type).toBe("weapon");
    const system = systemOf(data);
    // dnd5e 6.x derives rolls from system.damage.base; flat value/parts are
    // inert there (live-probed: base round-trips, parts are ignored).
    expect(system.damage.base).toMatchObject({
      number: 1,
      denomination: 6,
      bonus: "",
      types: ["piercing"],
      custom: { enabled: false },
      scaling: { number: 1 },
    });
    expect(system.price).toEqual({ value: 5, denomination: "sp" });
    expect(system.weight).toBe(1);
    expect(system.properties).toEqual(["fin", "lgt", "thr"]);
    expect(system.range).toEqual({ value: 20, long: 60, units: "ft" });
    expect(system.weapon).toBeUndefined();
    expect(flagsOf(data).entryId).toBe("0123456789abcdef");
    expect(flagsOf(data).source).toContain("Fake Rulebook");
  });

  it("keeps printed provenance fields structured in flags", () => {
    const result = mapEquipmentEntry(
      entry({
        columns: {
          damage: "1d8 piercing",
          properties:
            "Ammunition (range 150/600), heavy, versatile (1d10), two-handed",
          proficiency: "Martial Ranged",
        },
      }),
      BUNDLE,
    );
    const data = result.documents[0]!.data as Record<string, unknown>;
    const system = systemOf(data);
    expect(system.type.value).toBe("martialR");
    expect(system.properties).toEqual(["amm", "hvy", "ver", "two"]);
    expect(system.damage.versatile).toMatchObject({
      number: 1,
      denomination: 10,
    });
    expect(system.range).toEqual({ value: 150, long: 600, units: "ft" });
    const structured = flagsOf(data).structured as Record<string, unknown>;
    expect(structured.properties).toEqual([
      "Ammunition (range 150/600)",
      "heavy",
      "versatile (1d10)",
      "two-handed",
    ]);
    expect(result.warnings).toEqual([]);
  });

  it("reports unrecognized property text and never drops it", () => {
    const result = mapEquipmentEntry(
      entry({
        columns: {
          damage: "1d4 bludgeoning",
          properties: "Fakeproperty, light",
        },
      }),
      BUNDLE,
    );
    expect(result.warnings.map((w) => w.code)).toContain(
      "equipment.property-deferred",
    );
    const data = result.documents[0]!.data as Record<string, unknown>;
    const system = systemOf(data);
    expect(system.properties).toEqual(["lgt"]);
    expect(system.weapon).toBeUndefined();
  });

  it("falls back to a journal reference when the damage formula is unparseable", () => {
    const result = mapEquipmentEntry(
      entry({ columns: { damage: "special, see description" } }),
      BUNDLE,
    );
    expect(result.warnings.map((w) => w.code)).toContain(
      "equipment.damage-unparsed",
    );
    expect(result.documents[0]!.documentType).toBe("JournalEntry");
  });
});

describe("armor rows map to equipment Items only with absolute printed AC (dnd5e v6 has no armor type)", () => {
  it("maps an absolute AC and keeps the dex cap structured", () => {
    const result = mapEquipmentEntry(
      entry({
        category: "armor",
        name: "Fake corselet",
        price: "20 g",
        burden: "12 lbs",
        columns: { ac: "12 + Dex mod. (max 2)" },
      }),
      BUNDLE,
    );
    expect(result.warnings).toEqual([]);
    const data = result.documents[0]!.data as Record<string, unknown>;
    expect(data.type).toBe("equipment");
    const system = systemOf(data);
    expect(system.armor).toMatchObject({ value: 12, dex: 2 });
    expect(system.type.value).toBe("medium");
    expect(system.price).toEqual({ value: 20, denomination: "gp" });
    expect(system.weight).toBe(12);
    const structured = flagsOf(data).structured as Record<string, unknown>;
    expect(structured.acPrinted).toBe("12 + Dex mod. (max 2)");
    expect(structured.dexMax).toBe(2);
  });

  it("refuses a relative AC and emits a reference instead", () => {
    const result = mapEquipmentEntry(
      entry({
        category: "armor",
        name: "Fake ward",
        price: "10 s",
        burden: "6 lbs",
        columns: { ac: "+2" },
      }),
      BUNDLE,
    );
    expect(result.warnings.map((w) => w.code)).toContain(
      "equipment.ac-not-absolute",
    );
    expect(result.documents[0]!.documentType).toBe("JournalEntry");
  });

  it("maps the printed shield bonus (+N) to the flat shield AC convention", () => {
    const result = mapEquipmentEntry(
      entry({
        category: "armor",
        name: "Fake Shield",
        price: "10 s",
        burden: "6 lbs",
        columns: { ac: "+2" },
      }),
      BUNDLE,
    );
    expect(result.warnings).toEqual([]);
    const data = result.documents[0]!.data as Record<string, unknown>;
    expect(data.type).toBe("equipment");
    const system = systemOf(data);
    // Native dnd5e 6.1.2 Shield item shape, decoded from the equipment24
    // pack: type.value "shield" (NOT an armor class — the module treats any
    // other type as the character's whole armor) and a null dex rule.
    expect(system.armor).toMatchObject({ value: 2, dex: null });
    expect(system.type.value).toBe("shield");
    const structured = flagsOf(data).structured as Record<string, unknown>;
    expect(structured.acPrinted).toBe("+2");
  });

  it("keeps an uncapped printed dex rule null and infers the armor class", () => {
    // "13 + Dex modifier" (no max) is the book's Mail Shirt; "16" with no
    // Dex is its Coat of Mail. dnd5e zeroes the mod via type heavy or a
    // numeric armor.dex — emitting dex:0 for the mail shirt would silently
    // cap dexterity the book never capped (and vice versa).
    const light = mapEquipmentEntry(
      entry({
        category: "armor",
        name: "Fake mail shirt",
        price: "25 g",
        burden: "20 lbs",
        columns: { ac: "13 + Dex modifier" },
      }),
      BUNDLE,
    );
    expect(light.warnings).toEqual([]);
    const lightSystem = systemOf(
      light.documents[0]!.data as Record<string, unknown>,
    );
    expect(lightSystem.armor).toMatchObject({ value: 13, dex: null });
    expect(lightSystem.type.value).toBe("light");

    const heavy = mapEquipmentEntry(
      entry({
        category: "armor",
        name: "Fake coat of mail",
        price: "30 g",
        burden: "40 lbs",
        columns: { ac: "16" },
      }),
      BUNDLE,
    );
    expect(heavy.warnings).toEqual([]);
    const heavySystem = systemOf(
      heavy.documents[0]!.data as Record<string, unknown>,
    );
    expect(heavySystem.armor).toMatchObject({ value: 16, dex: null });
    expect(heavySystem.type.value).toBe("heavy");
  });
});

describe("non-item categories and unproven columns yield references, never guessed Items", () => {
  it("gear becomes a native equipment Item carrying printed cost and burden", () => {
    const result = mapEquipmentEntry(
      entry({
        category: "gear",
        name: "Fake backpack",
        price: "2 c",
        burden: "5 lbs",
      }),
      BUNDLE,
    );
    expect(result.warnings).toEqual([]);
    expect(result.documents).toHaveLength(1);
    const data = result.documents[0]!.data as Record<string, unknown>;
    expect(data.documentType ?? result.documents[0]!.documentType).toBeTruthy();
    expect(data.type).toBe("equipment");
    const system = systemOf(data);
    expect(system.price).toEqual({ value: 2, denomination: "cp" });
    expect(system.weight).toBe(5);
    expect(JSON.stringify(data)).toContain("Fake backpack");
  });

  it("maps a martial-band weapon as martial", () => {
    const result = mapEquipmentEntry(
      entry({
        name: "Fake heavy hammer",
        columns: {
          damage: "1d8 bludgeoning",
          properties: "Heavy, versatile (1d10)",
          proficiency: "Martial Melee",
        },
      }),
      BUNDLE,
    );
    expect(result.warnings).toEqual([]);
    const system = systemOf(
      result.documents[0]!.data as Record<string, unknown>,
    );
    expect(system.type.value).toBe("martialM");
  });

  it("defaults to simple with an audit warning when no band is in scope", () => {
    const result = mapEquipmentEntry(
      entry({ name: "Forgotten blade", columns: { damage: "1d6 slashing" } }),
      BUNDLE,
    );
    expect(result.warnings.map((w) => w.code)).toContain(
      "equipment.proficiency-band-missing",
    );
    const system = systemOf(
      result.documents[0]!.data as Record<string, unknown>,
    );
    expect(system.type.value).toBe("simpleM");
  });

  it("missing category is reported, not guessed", () => {
    const result = mapEquipmentEntry(entry({ category: undefined }), BUNDLE);
    expect(result.warnings.map((w) => w.code)).toContain(
      "equipment.category-missing",
    );
    expect(result.documents[0]!.documentType).toBe("JournalEntry");
  });

  it("distinguishes printed-none weight from absent weight on mapped items", () => {
    const none = mapEquipmentEntry(
      entry({
        name: "Fake thing",
        price: "1 s",
        burden: "—",
        columns: { damage: "1d4 bludgeoning" },
      }),
      BUNDLE,
    );
    const noneSystem = systemOf(
      none.documents[0]!.data as Record<string, unknown>,
    );
    expect(noneSystem.weight).toBe(0);
    expect(none.warnings.map((w) => w.code)).not.toContain(
      "equipment.burden-unparsed",
    );
    const absent = mapEquipmentEntry(
      entry({
        name: "Fake thing",
        price: "1 s",
        columns: { damage: "1d4 bludgeoning" },
      }),
      BUNDLE,
    );
    const absentSystem = systemOf(
      absent.documents[0]!.data as Record<string, unknown>,
    );
    expect("weight" in absentSystem).toBe(false);
    expect(absent.warnings.map((w) => w.code)).not.toContain(
      "equipment.burden-unparsed",
    );
  });

  it("a price that cannot be parsed keeps printed text and warns", () => {
    const result = mapEquipmentEntry(
      entry({ category: "gear", name: "Fake thing", price: "barter only" }),
      BUNDLE,
    );
    const warn = result.warnings.map((w) => w.code);
    expect(warn).toContain("equipment.price-unparsed");
    const content = JSON.stringify(result.documents[0]!.data);
    expect(content).toContain("barter only");
  });
});

describe("mapEntries routes equipment through the P14 mapper", () => {
  it("produces the same documents as mapEquipmentEntry (no journal fallback duplication)", () => {
    const e = entry({ columns: { damage: "1d8 + 3 piercing" } });
    const viaEntries = mapEntries(e, BUNDLE);
    const direct = mapEquipmentEntry(e, BUNDLE).documents;
    expect(viaEntries.length).toBe(direct.length);
    expect(viaEntries.map((p) => p.documentType)).toEqual(
      direct.map((p) => p.documentType),
    );
    expect(viaEntries[0]?.documentType).toBe("Item");
  });

  it("unproven rows route to exactly one journal reference", () => {
    const docs = mapEntries(
      entry({ category: "service", columns: { cost: "2s" } }),
      BUNDLE,
    );
    expect(docs.map((p) => p.documentType)).toEqual(["JournalEntry"]);
  });
});

describe("magic items → dnd5e Item with descriptions and active effects (P27)", () => {
  const nenya = entry({
    id: "0000000000000001",
    name: "Nenya, the Ring of Water",
    category: "ring",
    tags: ["magic-item"],
    columns: {},
    body: [
      {
        type: "paragraph",
        text: "Ring, requires attunement. Your Wisdom increases by 2, to a maximum of 22. Your Constitution increases by 2, to a maximum of 22. You have immunity to the poisoned condition and resistance to poison damage.",
      },
    ],
  });

  it("maps printed magic-item categories to Item, not a journal entry", () => {
    const mapped = mapEquipmentEntry(nenya, BUNDLE);
    expect(mapped.documents.map((d) => d.documentType)).toEqual(["Item"]);
    const doc = mapped.documents[0]!.data as unknown as {
      type: string;
      system: { type: { value: string }; description: { value: string } };
    };
    expect(doc.type).toBe("equipment");
    expect(doc.system.type.value).toBe("ring");
    // The printed prose is the item description.
    expect(doc.system.description.value).toContain(
      "Your Wisdom increases by 2",
    );
  });

  it("parses ability increases with caps and resistances/immunities into one effect", () => {
    const doc = mapEquipmentEntry(nenya, BUNDLE).documents[0]!
      .data as unknown as { effects: unknown[] };
    expect(doc.effects).toHaveLength(1);
    const changes = (doc.effects[0] as { changes: unknown }).changes as Record<
      string,
      unknown
    >[];
    const keyOf = (c: Record<string, unknown>) =>
      `${c.key}:${c.mode}:${c.value}`;
    expect(changes.map(keyOf)).toEqual(
      expect.arrayContaining([
        // Wisdom +2 with a cap of 22 (Add@20 + Downgrade@30), and Constitution.
        "system.abilities.wis.value:2:2",
        "system.abilities.wis.value:3:22",
        "system.abilities.con.value:2:2",
        "system.abilities.con.value:3:22",
        // Condition immunity ("the poisoned condition" → key "poisoned")
        // + damage resistance ("poison damage" → key "poison").
        "system.traits.ci.value:2:poisoned",
        "system.traits.dr.value:2:poison",
      ]),
    );
  });

  it("maps a magic item whose category has no direct counterpart to trinket with a warning", () => {
    const mapped = mapEquipmentEntry(
      entry({
        id: "0000000000000002",
        name: "Dragon-belt",
        category: "marvellous-artefact",
        tags: ["magic-item"],
        columns: {},
        body: [{ type: "paragraph", text: "This belt is a magical item." }],
      }),
      BUNDLE,
    );
    expect(mapped.documents[0]!.documentType).toBe("Item");
    expect(
      (
        mapped.documents[0]!.data as unknown as {
          system: { type: { value: string } };
        }
      ).system.type.value,
    ).toBe("trinket");
    expect(mapped.warnings.map((w) => w.code)).toContain(
      "equipment.magic-category-generic",
    );
  });

  it("non-magic equipment carries no magic-item effect", () => {
    const mapped = mapEquipmentEntry(
      entry({
        id: "0000000000000003",
        name: "Fake rope",
        category: "gear",
        tags: ["herb"],
        columns: { cost: "1s", burden: "10 lb." },
        body: [{ type: "paragraph", text: "Fifty feet of hempen rope." }],
      }),
      BUNDLE,
    );
    const doc = mapped.documents[0]!.data as unknown as { effects?: unknown[] };
    expect(doc.effects ?? []).toEqual([]);
  });
});
