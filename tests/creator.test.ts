import { afterEach, expect, it, vi } from "vitest";
const { openWorkspace } = vi.hoisted(() => ({
  openWorkspace: vi.fn(async () => {}),
}));
vi.mock("../apps/foundry-module/src/creator-workspace.js", () => ({
  openCreatorWorkspace: openWorkspace,
}));
import {
  catalog,
  applyChoice,
  registerCreator,
  mergedCustomLanguages,
} from "../apps/foundry-module/src/creator.js";
afterEach(() => vi.unstubAllGlobals());
function setup() {
  const collection = "world.tomeshare-test";
  function item(type: string, id: string, advancement: object = {}) {
    const data = {
      _id: id,
      type,
      name: "Synthetic " + id,
      flags: { tomeshare: { entryId: id, bundleId: "book", schemaVersion: 1 } },
      system: { advancement },
    };
    return {
      ...data,
      id,
      uuid: `Compendium.${collection}.Item.${id}`,
      pack: collection,
      visible: true,
      toObject: () => structuredClone(data),
    };
  }
  const feat = item("feat", "a".repeat(16));
  const docs = [feat];
  const pack = {
    collection,
    metadata: { packageType: "world", label: "Book" },
    documentName: "Item",
    visible: true,
    testUserPermission: () => true,
    getIndex: vi.fn(async () => docs),
    getDocument: vi.fn(async (id: string) => docs.find((d) => d.id === id)),
  };
  const actor = {
    type: "character",
    isOwner: true,
    items: [] as object[],
    createEmbeddedDocuments: vi.fn(async (_type: string, items: object[]) => {
      actor.items.push(...items);
      return items;
    }),
  };
  vi.stubGlobal("game", {
    system: { id: "dnd5e" },
    user: {},
    packs: new Map([[collection, pack]]),
    settings: { get: () => false },
  });
  return { actor, pack, docs, feat, item };
}
it("lists only flagged visible world items for character owners", async () => {
  const { actor, pack, feat, docs, item } = setup();
  const other = item("spell", "b".repeat(16));
  other.flags.tomeshare.entryId = "";
  docs.push(other);
  expect(await catalog(actor)).toMatchObject([{ id: feat.id }]);
  pack.visible = false;
  expect(await catalog(actor)).toEqual([]);
  pack.visible = true;
  pack.metadata.packageType = "module";
  expect(await catalog(actor)).toEqual([]);
  actor.isOwner = false;
  await expect(catalog(actor)).rejects.toThrow(/owner/i);
});
it("rechecks inputs, refuses forged UUIDs and prevents concurrent or repeated copies", async () => {
  const { actor, pack, feat } = setup();
  const [row] = await catalog(actor);
  await expect(
    applyChoice(actor, { ...row, uuid: "Item.outside" }),
  ).rejects.toThrow();
  pack.visible = false;
  await expect(applyChoice(actor, row)).rejects.toThrow();
  pack.visible = true;
  feat.visible = false;
  await expect(applyChoice(actor, row)).rejects.toThrow();
  feat.visible = true;
  const first = applyChoice(actor, row);
  await expect(applyChoice(actor, row)).rejects.toThrow();
  await first;
  expect(actor.items).toMatchObject([
    { _stats: { compendiumSource: feat.uuid } },
  ]);
  expect(actor.items[0]).not.toHaveProperty("_id");
  await expect(applyChoice(actor, row)).rejects.toThrow();
  expect(actor.createEmbeddedDocuments).toHaveBeenCalledTimes(1);
});
it("losing ownership during lookup stops the write", async () => {
  const { actor, pack, feat } = setup();
  const [row] = await catalog(actor);
  pack.getDocument.mockImplementationOnce(async () => {
    actor.isOwner = false;
    return feat;
  });
  await expect(applyChoice(actor, row)).rejects.toThrow();
  expect(actor.items).toEqual([]);
});
function native(tamper = false, extra?: () => object) {
  const hooks = new Map<string, (...args: unknown[]) => unknown>();
  vi.stubGlobal("Hooks", {
    on: (key: string, fn: (...args: unknown[]) => unknown) => {
      hooks.set(key, fn);
      return key;
    },
    off: (key: string) => hooks.delete(key),
  });
  const forNewItem = vi.fn((_actor: object, data: object) => {
    const manager = {
      steps: [{}],
      async render() {
        const created = extra ? [data, extra()] : tamper ? [data, {}] : [data];
        const allowed = hooks.get("dnd5e.preAdvancementManagerComplete")?.(
          manager,
          {},
          created,
          [],
          [],
        );
        if (allowed !== false)
          hooks.get("dnd5e.advancementManagerComplete")?.(manager);
        hooks.get("closeAdvancementManager")?.(manager);
      },
    };
    return manager;
  });
  vi.stubGlobal("dnd5e", {
    applications: { advancement: { AdvancementManager: { forNewItem } } },
  });
  return { forNewItem, hooks };
}
it.each([false, true])(
  "hands closed choices to native manager and vetoes extra items: tamper=%s",
  async (tamper) => {
    const { actor, docs, item, feat } = setup();
    const { forNewItem, hooks } = native(tamper);
    docs.push(
      item("class", "b".repeat(16), {
        x: {
          type: "ItemChoice",
          configuration: {
            type: "feat",
            allowDrops: false,
            pool: [{ uuid: feat.uuid }],
          },
        },
      }),
    );
    const row = (await catalog(actor)).find((r) => r.type === "class");
    const result = applyChoice(actor, row);
    if (tamper) await expect(result).rejects.toThrow();
    else expect(await result).toBe(true);
    expect(forNewItem).toHaveBeenCalledTimes(1);
    expect(actor.items).toEqual([]);
    expect(hooks.size).toBe(0);
  },
);
it.each([
  "Item.external",
  "Compendium.world.other.Item.aaaaaaaaaaaaaaaa",
  "missing",
  "unflagged",
  "nested",
])("blocks unsafe grants: %s", async (mode) => {
  const { actor, docs, item, feat } = setup();
  const { forNewItem } = native();
  if (mode === "unflagged") feat.flags.tomeshare.bundleId = "";
  if (mode === "nested")
    Object.assign(feat.system.advancement, {
      bad: { type: "ItemGrant", configuration: { items: ["Item.outside"] } },
    });
  const uuid =
    mode === "missing"
      ? feat.uuid.replace(feat.id, "c".repeat(16))
      : mode.includes(".")
        ? mode
        : feat.uuid;
  docs.push(
    item("class", "b".repeat(16), {
      x: { type: "ItemGrant", configuration: { items: [{ uuid }] } },
    }),
  );
  await expect(
    applyChoice(
      actor,
      (await catalog(actor)).find((r) => r.type === "class"),
    ),
  ).rejects.toThrow();
  expect(forNewItem).not.toHaveBeenCalled();
  expect(actor.items).toEqual([]);
});
it("keeps a single Creator click out of Foundry header drag capture", async () => {
  const { actor } = setup();
  const on = vi.fn();
  vi.stubGlobal("Hooks", { on });
  registerCreator();
  const mount = on.mock.calls.find(
    ([key]) => key === "renderCharacterActorSheet",
  )![1];
  const button = {
    className: "",
    style: {},
    dataset: {},
    addEventListener: vi.fn(),
  };
  vi.stubGlobal("document", { createElement: () => button });
  const header = { querySelector: () => null, insertBefore: vi.fn() };
  mount({ actor }, { querySelector: () => header });
  // ApplicationV2 captures pointer movement unless the target is a header-control.
  expect(button.className.split(" ")).toContain("header-control");
  const click = button.addEventListener.mock.calls.find(
    ([type]) => type === "click",
  )![1];
  openWorkspace.mockClear();
  await click({ stopPropagation: vi.fn() });
  expect(openWorkspace).toHaveBeenCalledExactlyOnceWith(actor);
  openWorkspace.mockClear();
});
it("offers a sheet action to owners only; review and cancel do not mutate", async () => {
  const { actor, docs, item } = setup();
  const calling = item("class", "c".repeat(16));
  Object.assign(calling.system, {
    description: { value: "Synthetic details" },
  });
  docs.push(calling, item("spell", "s".repeat(16)));
  expect((await catalog(actor)).some((r) => r.type === "spell")).toBe(false);
  const on = vi.fn();
  vi.stubGlobal("Hooks", { on });
  registerCreator();
  const [key, add] = on.mock.calls[0]!;
  expect(key).toBe("getHeaderControlsActorSheetV2");
  const controls: { onClick: () => Promise<void> }[] = [];
  add({ actor: { ...actor, isOwner: false } }, controls);
  add({ actor: { ...actor, type: "npc" } }, controls);
  expect(controls).toHaveLength(0);
  add({ actor }, controls);
  await controls[0]!.onClick();
  expect(controls[0]).toMatchObject({ label: "Character Creator" });
  expect(openWorkspace).toHaveBeenCalledTimes(1);
  expect(openWorkspace).toHaveBeenCalledWith(actor);
  expect(actor.items).toEqual([]);
});
it.each(["good", "revoked", "duplicate", "wrongSource"])(
  "checks native grants at completion: %s",
  async (mode) => {
    const { actor, docs, item, feat, pack } = setup();
    docs.push(
      item("class", "b".repeat(16), {
        x: {
          type: "ItemGrant",
          configuration: { items: [{ uuid: feat.uuid }] },
        },
      }),
    );
    if (mode === "duplicate") actor.items.push(feat);
    native(false, () => {
      if (mode === "revoked") pack.visible = false;
      return {
        ...feat.toObject(),
        _stats: {
          compendiumSource: mode === "wrongSource" ? "Item.other" : feat.uuid,
        },
        flags: { ...feat.flags, dnd5e: { sourceId: feat.uuid } },
      };
    });
    const result = applyChoice(
      actor,
      (await catalog(actor)).find((r) => r.type === "class"),
    );
    if (mode === "good") expect(await result).toBe(true);
    else await expect(result).rejects.toThrow();
  },
);
it("applies printed book languages as custom languages without duplicates", () => {
  expect(mergedCustomLanguages("", ["Westron", "Sindarin"])).toBe(
    "Westron, Sindarin",
  );
  expect(mergedCustomLanguages("Elvish", ["elvish", "Khuzdul"])).toBe(
    "Elvish, Khuzdul",
  );
  expect(mergedCustomLanguages("Westron, Sindarin", ["Sindarin"])).toBeNull();
});
