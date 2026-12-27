import { afterEach, expect, it, vi } from "vitest";
import { applyChoice, catalog } from "../apps/foundry-module/src/creator.js";

afterEach(() => vi.unstubAllGlobals());

it.each([
  "valid",
  "missing schema",
  "renamed",
  "missing source",
  "foreign book",
])("checks native create provenance: %s", async (mode) => {
  const collection = "world.test";
  function source(type: string, advancement: object = {}) {
    const id = type[0]!.repeat(16);
    const data = {
      _id: id,
      name: type,
      type,
      system: { advancement },
      flags: { tomeshare: { schemaVersion: 1, entryId: id, bundleId: "book" } },
    };
    return {
      ...data,
      visible: true,
      pack: collection,
      uuid: `Compendium.${collection}.Item.${id}`,
      toObject: () => structuredClone(data),
    };
  }
  const feat = source("feat");
  if (mode === "foreign book") feat.flags.tomeshare.bundleId = "other";
  const calling = source("class", {
    grant: {
      type: "ItemGrant",
      configuration: { items: [{ uuid: feat.uuid }] },
    },
  });
  const docs = new Map([calling, feat].map((d) => [d._id, d]));
  const pack = {
    collection,
    metadata: { packageType: "world" },
    visible: true,
    documentName: "Item",
    testUserPermission: () => true,
    getIndex: async () => docs,
    get: (id: string) => docs.get(id),
    getDocument: async (id: string) => docs.get(id),
  };
  vi.stubGlobal("game", {
    system: { id: "dnd5e" },
    settings: { get: () => false },
    packs: new Map([[collection, pack]]),
  });
  const actor = { type: "character", isOwner: true, items: [] };
  const hooks = new Map<string, (...args: unknown[]) => unknown>();
  vi.stubGlobal("Hooks", {
    on: (key: string, fn: (...args: unknown[]) => unknown) =>
      hooks.set(key, fn),
    off: (key: string) => hooks.delete(key),
  });
  const forNewItem = vi.fn((_actor: object, data: object) => ({
    steps: [{}],
    step: {
      flow: { advancement: { type: "Trait" }, submit: vi.fn() },
    },
    render() {
      const submit = this.step.flow.submit;
      const pre = hooks.get("dnd5e.preAdvancementManagerRender")!;
      pre({ step: this.step });
      expect(this.step.flow.submit).toBe(submit);
      pre(this);
      expect(this.step.flow.submit).not.toBe(submit);
      const grant = {
        ...feat.toObject(),
        flags: {
          ...structuredClone(feat.flags),
          dnd5e: { sourceId: feat.uuid },
        },
        _stats: { compendiumSource: feat.uuid },
      };
      if (mode === "missing schema")
        Reflect.deleteProperty(grant.flags.tomeshare, "schemaVersion");
      if (mode === "renamed") grant.name = "different";
      if (mode === "missing source")
        Reflect.deleteProperty(grant._stats, "compendiumSource");
      const ok = hooks.get("dnd5e.preAdvancementManagerComplete")!(
        this,
        {},
        [data, grant],
        [],
        [],
      );
      if (ok !== false) hooks.get("dnd5e.advancementManagerComplete")!(this);
    },
  }));
  vi.stubGlobal("dnd5e", {
    applications: { advancement: { AdvancementManager: { forNewItem } } },
  });
  const result = applyChoice(
    actor,
    (await catalog(actor)).find((row) => row.type === "class"),
  );
  if (mode === "valid") await expect(result).resolves.toBe(true);
  else await expect(result).rejects.toThrow();
  if (mode === "foreign book") expect(forNewItem).not.toHaveBeenCalled();
  expect(hooks.size).toBe(0);
});
