import { afterEach, it, expect, vi } from "vitest";
import { enrichGear } from "../apps/foundry-module/src/enrich-gear.js";
import { gearStep } from "../apps/foundry-module/src/creator-gear.js";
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
function setup(values: string[] = []) {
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
  const wait = vi.fn(({ buttons }) =>
    buttons
      .find((b: { action: string }) => b.action === "apply")
      .callback(null, {
        form: { querySelector: () => ({ value: values.shift() ?? "0" }) },
      }),
  );
  vi.stubGlobal("foundry", { applications: { api: { DialogV2: { wait } } } });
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
      async (_type: string, data: (typeof calling)[]) => {
        actor.items.push(...data);
        return data;
      },
    ),
  };
  return {
    actor,
    calling,
    culture,
    rows,
    pack,
    wait,
    step: () =>
      gearStep(actor, rows, { calling, culture, background: undefined }),
  };
}
it("persists cultural silver once even after selling everything and reopening", async () => {
  const { actor, step, wait, calling, culture, rows } = setup([
    "2",
    "0",
    "0",
    "1",
    "1",
    "1",
  ]);
  await step();
  expect(actor.system.currency).toEqual({ sp: 17, gp: 4 });
  expect(wait.mock.calls[0]![0].content).toContain("17 sp");
  actor.system.currency.sp = 0;
  actor.items.splice(2);
  const reopened = { ...actor, flags: structuredClone(actor.flags) };
  expect(
    await gearStep(reopened, rows, { calling, culture, background: undefined }),
  ).toBe(true);
  expect(actor.system.currency.sp).toBe(0);
  expect(actor.createEmbeddedDocuments).toHaveBeenCalledTimes(1);
  expect(wait).toHaveBeenCalledTimes(1);
});
it("accepts hydrated proxy flags while retaining embedded identity checks", async () => {
  const { actor, calling, culture, rows } = setup();
  const bare = {
    ...culture,
    id: "embedded",
    flags: {
      tomeshare: { ...culture.flags.tomeshare, creatorGear: undefined },
    },
  };
  actor.items[1] = bare;
  const hydrated = new Proxy(bare, {
    get: (target, key) =>
      key === "flags" ? culture.flags : Reflect.get(target, key),
  });
  await gearStep(actor, rows, {
    calling,
    culture: hydrated,
    background: undefined,
  });
  expect(actor.system.currency.sp).toBe(17);
});
it("does not consume a one-time grant for an incomplete fixed package", async () => {
  const { actor, step, rows } = setup();
  rows.splice(3, 1);
  await expect(step()).rejects.toThrow();
  expect(actor.update).not.toHaveBeenCalled();
  expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
});
it("returns validation failures through DialogV2.wait rather than stranding a disabled form", async () => {
  const { wait, step, actor } = setup();
  let returned = false;
  wait.mockImplementationOnce(({ buttons }) => {
    const result = buttons[1].callback(null, {
      form: { querySelector: () => null },
    });
    returned = true;
    return result ?? buttons[1].action;
  });
  await expect(step()).rejects.toThrow();
  expect(returned).toBe(true);
  expect(actor.update).not.toHaveBeenCalled();
});
it("honors the actual cancel button even with nullish action fallback", async () => {
  const { actor, wait, step } = setup();
  wait.mockImplementationOnce(
    ({ buttons }) => buttons[0].callback() ?? buttons[0].action,
  );
  expect(await step()).toBe(false);
  expect(actor.update).not.toHaveBeenCalled();
});
it.each(["before", "during"])(
  "preserves silver set %s the claim and never pays it later",
  async (when) => {
    const { actor, step } = setup();
    if (when === "before") actor.system.currency.sp = 2;
    else
      actor.createEmbeddedDocuments.mockImplementationOnce(async (_, data) => {
        actor.system.currency.sp = 2;
        return data;
      });
    await step();
    expect(actor.system.currency.sp).toBe(2);
    actor.system.currency.sp = 0;
    await step();
    expect(actor.system.currency.sp).toBe(0);
  },
);
it("blocks a second selection after a partial item write", async () => {
  const { actor, step } = setup();
  actor.createEmbeddedDocuments.mockImplementationOnce(async (_, data) =>
    data.slice(1),
  );
  await expect(step()).rejects.toThrow();
  await expect(step()).rejects.toThrow(/interrupted/);
  expect(actor.createEmbeddedDocuments).toHaveBeenCalledTimes(1);
  expect(actor.system.currency.sp).toBe(0);
});
it("rejects a changed embedded source even behind a proxy", async () => {
  const { actor, culture, calling, rows, wait } = setup();
  const embedded = { ...culture, id: "source" };
  actor.items[1] = embedded;
  const proxy = new Proxy(embedded, {
    get: (target, key) =>
      key === "flags" ? culture.flags : Reflect.get(target, key),
  });
  const apply = wait.getMockImplementation()!;
  wait.mockImplementationOnce((config) => {
    actor.items[1] = { ...embedded };
    return apply(config);
  });
  await expect(
    gearStep(actor, rows, { culture: proxy, calling, background: undefined }),
  ).rejects.toThrow();
  expect(actor.update).not.toHaveBeenCalled();
});
it("keys complete book maps by base ID, not suffix, and ignores weight without silver", () => {
  const map = enrichGear(new Map(entries.map((e, i) => [i, e])));
  expect(map.get("folk").currency).toEqual({ sp: 17 });
  expect(map.get("job").currency).toBeUndefined();
  const changed = JSON.parse(
    JSON.stringify(entries).replace(" containing 17 s (total 8 lbs)", ""),
  );
  expect(enrichGear(changed).get("folk").currency).toBeUndefined();
});
it("resolves numbered alternatives, package units and repeated picks without stacking on rerun", async () => {
  const { actor, step } = setup(["2", "0", "0", "2", "0", "0"]);
  expect(await step()).toBe(true);
  expect(actor.items.slice(2)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        name: "Pole",
        system: { quantity: 2, equipped: true },
      }),
      expect.objectContaining({
        name: "Cap",
        system: expect.objectContaining({ quantity: 1, equipped: true }),
      }),
      expect.objectContaining({
        name: "Bolts (6)",
        system: { quantity: 1, equipped: false },
      }),
      expect.objectContaining({
        name: "Snacks (1 day)",
        system: { quantity: 3, equipped: false },
      }),
    ]),
  );
  await step();
  expect(actor.createEmbeddedDocuments).toHaveBeenCalledTimes(1);
});
it("matches a measured bundle and tools by source page", () => {
  const provenance = { pages: [{ start: 12 }] };
  const gear = enrichGear([
    { kind: "journal", body: [{ text: "TOOLS" }], provenance },
    { kind: "equipment", id: "pipe", name: "Hose (30 feet)", category: "gear" },
    {
      kind: "equipment",
      id: "tool",
      name: "Gauge",
      category: "gear",
      provenance,
    },
    {
      kind: "class",
      id: "j",
      body: [def("Starting Equipment", "30 feet of hose and any one tool")],
    },
  ]);
  expect(gear.get("j").groups[0][0]).toMatchObject([
    { quantity: 1, ids: ["pipe"] },
    { quantity: 1, ids: ["tool"] },
  ]);
});
it("rejects a substituted source before creating any inventory", async () => {
  const { actor, pack, step } = setup();
  const load = pack.getDocument.getMockImplementation()!;
  pack.getDocument.mockImplementationOnce(async (id) => {
    const doc = await load(id);
    return { ...doc, toObject: () => ({ ...doc.toObject(), name: "Swapped" }) };
  });
  await expect(step()).rejects.toThrow();
  expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
});
it("cancels without writing", async () => {
  const { actor, wait, step } = setup();
  wait.mockReturnValueOnce(null);
  expect(await step()).toBe(false);
  expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
});
it("checks pack again after loading", async () => {
  const { pack, actor, step } = setup();
  const load = pack.getDocument.getMockImplementation()!;
  pack.getDocument.mockImplementationOnce(async (id) => {
    pack.visible = false;
    return load(id);
  });
  await expect(step()).rejects.toThrow();
  expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
});
it("rejects out of range input", async () => {
  const { actor, step } = setup(["99"]);
  await expect(step()).rejects.toThrow();
  expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
});
