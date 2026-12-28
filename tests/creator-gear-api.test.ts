import { afterEach, it, expect, vi } from "vitest";
import { enrichGear } from "../apps/foundry-module/src/enrich-gear.js";
import {
  gearModel,
  applyGear,
} from "../apps/foundry-module/src/creator-gear.js";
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
        actor.items.push(...(data as unknown as (typeof calling)[]));
        return data;
      },
    ),
  };
  return { actor, calling, culture, rows, pack };
}

// Both weapon selectors use the stable entry ID of Pole, not a sorted index.
const kit = { group1: "0", slot0_0_0: "4", slot0_0_1: "4" };
it.each([
  ["Sword, Short", "sword-short", "", "shortsword"],
  ["Sword", "sword", "", ""],
  ["Sword, Long", "sword-long", "", ""],
  ["Sword, Short", "sword", "", ""],
  ["Sword, Short", "sword-short", "custom", "custom"],
])(
  "embeds %s (%s) with base item %j → %j",
  async (name, key, baseItem, expected) => {
    const { actor, rows, calling, culture, pack } = setup();
    const row = rows[4]!;
    row.name = name;
    rows[0]!.name = "Zither"; // Keep the tested weapon first in the sorted picker.
    const get = pack.getDocument.getMockImplementation()!;
    pack.getDocument.mockImplementation(async (id) => {
      const doc = await get(id);
      if (id !== row.id) return doc;
      const source = doc.toObject();
      return {
        ...doc,
        toObject: () => ({
          ...source,
          system: { type: { value: "martialM", baseItem } },
          flags: {
            tomeshare: {
              ...source.flags.tomeshare,
              sourceKey: { version: 1, key: `equipment:weapon:${key}` },
            },
          },
        }),
      };
    });
    await applyGear(actor, rows, { calling, culture }, kit);
    expect(actor.createEmbeddedDocuments.mock.calls[0]![1]).toContainEqual(
      expect.objectContaining({
        name,
        system: expect.objectContaining({
          type: { value: "martialM", baseItem: expected },
        }),
      }),
    );
  },
);

it.each(["group", "slot"])(
  "refuses an out-of-range persisted %s selection before touching the actor",
  async (which) => {
    const { actor, rows, calling, culture } = setup();
    const context = { calling, culture };
    const selection =
      which === "group"
        ? { ...kit, group1: "99" }
        : { ...kit, slot0_0_0: "99" };
    await expect(applyGear(actor, rows, context, selection)).rejects.toThrow();
    expect(actor.update).not.toHaveBeenCalled();
    expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
  },
);

it("refuses to guess after the pending reservation was written but not acknowledged", async () => {
  const { actor, rows, calling, culture } = setup();
  const context = { calling, culture };
  const write = actor.update.getMockImplementation()!;
  actor.update.mockImplementationOnce(
    async (patch: Record<string, unknown>) => {
      await write(patch);
      throw Error("lost acknowledgment");
    },
  );
  await expect(applyGear(actor, rows, context, kit)).rejects.toThrow(
    "lost acknowledgment",
  );
  await expect(applyGear(actor, rows, context, kit)).rejects.toThrow(
    /interrupted/,
  );
  expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
  expect(actor.system.currency.sp).toBe(0);
});
it("keeps a lost completion acknowledgment from repeating the grant", async () => {
  const { actor, rows, calling, culture } = setup();
  const context = { calling, culture };
  const write = actor.update.getMockImplementation()!;
  let calls = 0;
  actor.update.mockImplementation(async (patch: Record<string, unknown>) => {
    calls += 1;
    await write(patch);
    if (calls === 2) throw Error("lost acknowledgment");
  });
  await expect(applyGear(actor, rows, context, kit)).rejects.toThrow(
    "lost acknowledgment",
  );
  expect(await applyGear(actor, rows, context, kit)).toBe(true);
  expect(actor.createEmbeddedDocuments).toHaveBeenCalledTimes(1);
  expect(actor.system.currency).toEqual({ sp: 17, gp: 4 });
  expect((await gearModel(actor, rows, context)).summary).toContain(
    "Already claimed",
  );
});
it("lets a duplicate click wait out the first in-flight apply without a second write", async () => {
  const { actor, rows, calling, culture } = setup();
  const context = { calling, culture };
  const first = applyGear(actor, rows, context, kit);
  await expect(applyGear(actor, rows, context, kit)).rejects.toThrow(
    /current gear choice/,
  );
  await expect(first).resolves.toBe(true);
  expect(actor.createEmbeddedDocuments).toHaveBeenCalledTimes(1);
});
it("skips items the actor already owns and leaves existing sheet items untouched", async () => {
  const { actor, rows, calling, culture } = setup();
  const context = { calling, culture };
  const owned = { type: "weapon", name: "Pole", flags: {} };
  actor.items.push(owned as unknown as (typeof actor.items)[number]);
  expect(await applyGear(actor, rows, context, kit)).toBe(true);
  const created = actor.createEmbeddedDocuments.mock.calls[0]![1] as {
    name: string;
    system: { quantity: number };
  }[];
  expect(created.map((d) => d.name)).toEqual(["Cap", "Snacks (1 day)"]);
  expect(created[1]!.system.quantity).toBe(3);
  expect(actor.items.slice(0, 3)).toEqual([calling, culture, owned]);
  expect(actor.system.currency.sp).toBe(17);
});
it("keeps the promised starting money when every gear item is already owned", async () => {
  const { actor, rows, calling, culture } = setup();
  const context = { calling, culture };
  // The player dragged the full default kit onto the sheet first. The model
  // still prints "Starting money: … added"; the apply path must keep that
  // promise instead of silently doing nothing.
  for (const [type, name] of [
    ["weapon", "Pole"],
    ["equipment", "Cap"],
    ["equipment", "Snacks (1 day)"],
  ] as const)
    actor.items.push({ type, name, flags: {} } as never);
  expect(await applyGear(actor, rows, context, kit)).toBe(true);
  expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
  expect(actor.system.currency.sp).toBe(17);
  expect((await gearModel(actor, rows, context)).summary).toContain(
    "Already claimed",
  );
});
it("gearModel and applyGear API export validation", async () => {
  const { actor, rows, calling, culture } = setup();
  const context = { calling, culture };
  const model = await gearModel(actor, rows, context);
  expect(typeof model.html).toBe("string");
  expect(model.html).toContain("select data-gear");
  expect(model.valid).toBe(true);
  expect(typeof model.summary).toBe("string");

  expect(model.complete).toBe(false);
  await expect(applyGear(actor, rows, context, {})).rejects.toThrow();
  expect(actor.update).not.toHaveBeenCalled();
  const success = await applyGear(actor, rows, context, kit);
  expect(success).toBe(true);
  expect(actor.system.currency.sp).toBe(17);
});
