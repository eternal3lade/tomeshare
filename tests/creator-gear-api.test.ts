import { afterEach, it, expect, vi } from "vitest";
import { enrichGear } from "../apps/foundry-module/src/enrich-gear.js";
import { gearModel, applyGear } from "../apps/foundry-module/src/creator-gear.js";
afterEach(() => vi.unstubAllGlobals());
const def = (term: string, text: string) => ({
  type: "definition",
  term,
  text,
});
const entries = [
  {
    id: "job",
    kind: "class",
    body: [
      def("Starting Equipment", "Two simple melee weapons"),
      def(
        "Starting Equipment — choice",
        "Choose 1 of: a cap • a rod or (c) 6 bolts",
      ),
    ],
  },
  {
    id: "folk",
    kind: "background",
    body: [def("Standard of Living", "Modest. More.")],
  },
  {
    kind: "journal",
    body: [
      {
        type: "table",
        header: ["Standard of Living Cultures", "Starting Gear"],
        rows: [
          [
            { text: "Modest Folk" },
            { text: "3 days of snacks, a cap containing 17 s (total 8 lbs)" },
          ],
        ],
      },
    ],
  },
  ...["Rod", "Cap", "Bolts (6)", "Snacks (1 day)", "Pole"].map((name, i) => ({
    name,
    id: String(i),
    kind: "equipment",
    category: i === 1 ? "armor" : i === 0 || i === 4 ? "weapon" : "gear",
    columns: { proficiency: "Simple Melee" },
  })),
];
function setup() {
  const collection = "world.sample";
  const gear = enrichGear(entries);
  const flags = (entryId: string) => ({
    tomeshare: {
      entryId,
      bundleId: "b",
      schemaVersion: 1,
      creatorGear: gear.get(entryId),
    },
  });
  const calling = { type: "class", name: "<job>", flags: flags("job") },
    culture = { type: "race", name: "folk", flags: flags("folk") };
  const rows = entries.slice(3).map((e, i) => {
    const id = String(i).padStart(16, "a");
    return {
      id,
      collection,
      uuid: `Compendium.${collection}.Item.${id}`,
      entry: String(i),
      type: i === 0 || i === 4 ? "weapon" : "equipment",
      name: "name" in e ? e.name : "",
      book: "b",
    };
  });
  const pack = {
    collection,
    documentName: "Item",
    metadata: { packageType: "world" },
    testUserPermission: () => true,
    visible: true,
    getDocument: vi.fn(async (id: string) => {
      const r = rows.find((x) => x.id === id)!;
      return {
        pack: collection,
        uuid: r.uuid,
        visible: true,
        toObject: () => ({
          _id: id,
          type: r.type,
          name: r.name,
          flags: flags(r.entry),
          system: r.entry === "1" ? { type: { value: "light" } } : {},
        }),
      };
    }),
  };
  vi.stubGlobal("game", {
    system: { id: "dnd5e" },
    packs: new Map([[collection, pack]]),
  });
  const currency = { sp: 0, gp: 4 };
  const moduleFlags: Record<string, unknown> = {};
  const actor = {
    system: { currency },
    flags: { "tomeshare-import": moduleFlags },
    update: vi.fn(async (patch: Record<string, unknown>) => {
      for (const [path, value] of Object.entries(patch)) {
        if (path === "system.currency.sp") currency.sp = Number(value);
        else if (path.startsWith("flags.tomeshare-import."))
          moduleFlags[path.split(".")[2]!] = value;
        else throw Error(path);
      }
    }),
    isOwner: true,
    type: "character",
    items: [calling, culture],
    createEmbeddedDocuments: vi.fn(
      async (_type: string, data: Record<string, unknown>[]) => {
        actor.items.push(...(data as unknown as typeof calling[]));
        return data;
      },
    ),
  };
  return { actor, calling, culture, rows, pack };
}

it("gearModel and applyGear API export validation", async () => {
  const { actor, rows, calling, culture } = setup();
  const context = { calling, culture };
  const model = await gearModel(actor, rows, context);
  expect(typeof model.html).toBe("string");
  expect(model.html).toContain("select data-gear");
  expect(model.valid).toBe(true);
  expect(typeof model.summary).toBe("string");

  const selection = { group0: "0", slot0_0_0: "0" };
  const success = await applyGear(actor, rows, context, selection);
  expect(success).toBe(true);
  expect(actor.system.currency.sp).toBe(17);
});
