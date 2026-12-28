import { BOOKS } from "../apps/foundry-module/src/books.js";
import { afterEach, expect, it, vi } from "vitest";
import {
  gearModel,
  applyGear,
} from "../apps/foundry-module/src/creator-gear.js";
import { enrichGear } from "../apps/foundry-module/src/enrich-gear.js";

afterEach(() => vi.unstubAllGlobals());
function setup(lines: string[]) {
  const collection = "world.kit";
  const items = [
    ["Pike", "Martial Melee"],
    ["Axe", "Martial Melee"],
    ["Club", "Simple Melee"],
    ["Rod", "Simple Melee"],
    ["Dart", "Simple Ranged"],
    ["Sling", "Martial Ranged"],
    ["Cap", ""],
    ["Belt", ""],
    ["Bolts (6)", ""],
    ["Drill", "tool"],
    ["Chisel", "tool"],
  ] as const;
  const entries = items.map(([name, proficiency], i) => ({
    synthetic: true,
    name,
    kind: "equipment",
    category: proficiency === "tool" ? "tool" : proficiency ? "weapon" : "gear",
    id: `item${i}`,
    columns: { proficiency },
  }));
  const plan = enrichGear([
    ...entries,
    {
      synthetic: true,
      id: "job",
      kind: "class",
      body: lines.map((text) => ({
        type: "definition",
        term: "Starting Equipment",
        text,
      })),
    },
  ]).get("job");
  const flags = (entryId: string) => ({
    tomeshare: { schemaVersion: 1, bundleId: "book", entryId },
  });
  const calling = {
    name: "Guard",
    type: "class",
    flags: { tomeshare: { ...flags("job").tomeshare, creatorGear: plan } },
  };
  const rows = entries.map(({ name, id: entry, category }, i) => {
    const id = String(i).padStart(16, "a");
    return {
      name,
      entry,
      id,
      collection,
      uuid: `Compendium.${collection}.Item.${id}`,
      book: "book",
      type: category === "gear" ? "equipment" : category,
    };
  });
  const pack = {
    collection,
    visible: true,
    metadata: { packageType: "world" },
    testUserPermission: () => true,
    documentName: "Item",
    getDocument: async (id: string) => {
      const r = rows.find((x) => x.id === id)!;
      return {
        visible: true,
        uuid: r.uuid,
        pack: collection,
        toObject: () => ({
          _id: id,
          name: r.name,
          type: r.type,
          system: {},
          flags: flags(r.entry),
        }),
      };
    },
  };
  vi.stubGlobal("game", {
    system: { id: "dnd5e" },
    packs: new Map([[collection, pack]]),
  });
  const receipt = { startingGear: undefined as string | undefined };
  const actor = {
    type: "character",
    isOwner: true,
    items: [calling],
    flags: { "tomeshare-import": receipt },
    update: vi.fn(async (p: Record<string, string>) => {
      receipt.startingGear = p["flags.tomeshare-import.startingGear"];
    }),
    createEmbeddedDocuments: vi.fn(
      async (
        _: string,
        data: { name: string; system: { quantity: number } }[],
      ) => data,
    ),
  };
  return {
    actor,
    rows,
    model: (sel: Record<string, string>) =>
      gearModel(actor, rows, { calling }, sel),
    apply: (sel: Record<string, string>) =>
      applyGear(actor, rows, { calling }, sel),
  };
}
const kit = [
  "a martial melee weapon with a cap • a martial melee weapon and a simple melee weapon",
  "a sling with a belt and 6 bolts • two simple melee weapons",
];
it("renders only active slots with their own filtered choices and restores a draft", async () => {
  const { model } = setup(kit);
  const draft = {
    group0: "1",
    group1: "0",
    slot0_1_0: "item0",
    slot0_1_1: "item2",
    slot1_1_0: "item3",
  };
  const view = await model(structuredClone(draft));
  expect(view.html).not.toContain('data-gear="slot0_0_0"');
  expect(view.html).not.toContain('data-gear="slot1_1_0"');
  const selectors = [
    ...view.html.matchAll(
      /<select data-gear="(slot[^"]+)"[^>]*>(.*?)<\/select>/g,
    ),
  ];
  expect(selectors.map((m) => m[1])).toEqual(["slot0_1_0", "slot0_1_1"]);
  expect(selectors[0]![2]).toContain('value="item0" selected>Pike');
  expect(selectors[0]![2]).not.toMatch(/Club|Sling|Dart/);
  expect(selectors[1]![2]).toContain('value="item2" selected>Club');
  expect(selectors[1]![2]).not.toMatch(/Pike|Sling|Dart/);
  expect(view.html).toContain('value="1" selected>');
  expect(view.complete).toBe(true);
  expect(view.summary).toMatch(/Pike.*Club.*Sling.*Belt.*Bolts \(6\)/);
  expect(view.selection).toEqual({
    group0: "1",
    group1: "0",
    slot0_1_0: "item0",
    slot0_1_1: "item2",
  });
});

it("rejects a missing or out-of-pool active selection before reserving inventory", async () => {
  const { model, apply, actor } = setup(kit);
  for (const draft of [
    {},
    { group0: "0", group1: "1", slot0_0_0: "item0", slot1_1_0: "item2" },
    { group0: "1", group1: "0", slot0_1_0: "item5", slot0_1_1: "item2" },
  ]) {
    expect((await model(draft)).complete).toBe(false);
    await expect(apply(draft)).rejects.toThrow(/choose/i);
  }
  expect(actor.update).not.toHaveBeenCalled();
  expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
});
it("restores indexed drafts, stacks repeated picks and ignores inactive slot values", async () => {
  const { actor, model, apply } = setup(kit);
  const draft = {
    group0: "0",
    slot0_0_0: "1",
    group1: "1",
    slot1_1_0: "0",
    slot1_1_1: "0",
    slot0_1_1: "bogus",
  };
  const view = await model(draft);
  expect(view.complete).toBe(true);
  expect(view.selection).toEqual({
    group0: "0",
    slot0_0_0: "item0",
    group1: "1",
    slot1_1_0: "item2",
    slot1_1_1: "item2",
  });
  expect(view.summary).toContain("2 × Club");
  await apply(draft);
  expect(
    actor.createEmbeddedDocuments.mock.calls[0]![1].map((d) => [
      d.name,
      d.system.quantity,
    ]),
  ).toEqual([
    ["Pike", 1],
    ["Cap", 1],
    ["Club", 2],
  ]);
});
it("keeps tool picks separate from the weapon in a shared package", async () => {
  const { model, actor, apply } = setup([
    "a cap, two tools and a simple melee weapon",
    "a belt • a sling with 6 bolts",
  ]);
  const draft = { group1: "0", slot0_0_1: "item10", slot0_0_3: "item3" };
  expect((await model(draft)).complete).toBe(false);
  await expect(apply(draft)).rejects.toThrow(/choose/i);
  const full = { ...draft, slot0_0_2: "item9" };
  expect((await model(full)).complete).toBe(true);
  await apply(full);
  expect(
    actor.createEmbeddedDocuments.mock.calls[0]![1].map((d) => d.name),
  ).toEqual(["Cap", "Chisel", "Drill", "Rod", "Belt"]);
});
it("does not silently replace a missing pool pick with the sole surviving row", async () => {
  const { rows, model, apply, actor } = setup(kit);
  rows.splice(0, 1);
  const draft = { group0: "0", group1: "0", slot0_0_0: "item0" };
  expect((await model(draft)).complete).toBe(false);
  await expect(apply(draft)).rejects.toThrow(/choose/i);
  expect(actor.update).not.toHaveBeenCalled();
});
it("distinguishes a supplemental calling without a kit from a missing core import", async () => {
  const { actor, rows } = setup([]);
  const calling = actor.items[0]!;
  const book = {
    title: BOOKS.find((b) => b.id === "keepers-elven-rings")!.title,
  };
  Object.assign(calling.flags.tomeshare, { provenance: { book } });
  const model = await gearModel(actor, rows, { calling }, {});
  expect(model.complete).toBe(true);
  expect(model.html).toContain("No automatic starting gear");
  book.title = BOOKS.find((b) => b.id === "core")!.title;
  await expect(gearModel(actor, rows, { calling }, {})).rejects.toThrow(
    /unavailable/i,
  );
});
it("validates locked group indices even when all active picks are present", async () => {
  const { apply, actor } = setup(["a cap and a simple melee weapon"]);
  await expect(apply({ group0: "99", slot0_0_1: "item2" })).rejects.toThrow(
    /choose/i,
  );
  expect(actor.update).not.toHaveBeenCalled();
});
