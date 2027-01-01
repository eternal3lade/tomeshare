import { expect, it, vi, afterEach } from "vitest";
import {
  enrichStyles,
  stylesStep,
  registerStyles,
} from "../apps/foundry-module/src/creator-styles.js";
const feature = {
  kind: "feature",
  id: "feat",
  name: "Fighting Style",
  body: [
    { type: "paragraph", text: "Pick one. ARCHERY: Aim. DEFENCE: Guard." },
  ],
};
const base = {
  kind: "class",
  id: "a",
  name: "Alpha",
  links: [{ role: "grants-feature", target: "feat", note: "2" }],
};
it("compiles only linked feature options at the specific grant level", () => {
  const out = enrichStyles([
    base,
    feature,
    {
      ...base,
      id: "b",
      kind: "subclass",
      classRef: "c",
      links: [{ ...base.links[0], note: "3" }],
    },
  ]);
  expect([...out.keys()]).toEqual(["a", "b"]);
  expect(out.get("a")).toMatchObject({
    level: 2,
    options: [
      { key: "archery", text: "Aim." },
      { key: "defence", text: "Guard." },
    ],
  });
  expect(out.get("b")).toMatchObject({ level: 3, parent: "c" });
  expect(enrichStyles([base]).size).toBe(0);
});
afterEach(() => vi.unstubAllGlobals());
it("rechecks a stale level read without repeating a dismissed choice", async () => {
  const { actor, calling, wait } = fixture();
  calling.system.levels = 1;
  const first = stylesStep(actor);
  await Promise.resolve();
  await Promise.resolve();
  calling.system.levels = 2;
  wait.mockResolvedValue("");
  await Promise.all([first, stylesStep(actor, true)]);
  expect(wait).toHaveBeenCalledTimes(1);
});
it("asserts exactly one prompt when advancement completes while the first dialog is open", async () => {
  const { actor, calling, wait } = fixture();
  calling.system.levels = 1;
  const first = stylesStep(actor);
  await Promise.resolve();
  calling.system.levels = 2;
  wait.mockResolvedValueOnce(""); // first dialog dismissed (returns empty string)
  wait.mockResolvedValueOnce("archery"); // subsequent choice if retried
  const second = stylesStep(actor, true);
  await Promise.all([first, second]);
  expect(wait).toHaveBeenCalledTimes(1);
});
function fixture() {
  const pool = enrichStyles([base, feature]).get("a");
  const mk = (id: string, name: string, type: string, entryId: string) => ({
    id,
    name,
    type,
    pack: "world.book",
    uuid: "Compendium.world.book.Item." + id,
    visible: true,
    flags: {
      tomeshare: {
        entryId,
        schemaVersion: 1,
        bundleId: "book",
        creatorStyles: type === "class" ? pool : null,
      },
    },
  });
  const feat = mk("f".repeat(16), feature.name, "feat", "feat");
  const cls = {
    ...mk("c".repeat(16), "Alpha", "class", "a:native"),
    system: {
      identifier: "a",
      levels: 2,
      advancement: {
        x: {
          type: "ItemGrant",
          level: 2,
          configuration: { items: [{ uuid: feat.uuid }] },
        },
      },
    },
  };
  const pack = {
    collection: "world.book",
    metadata: { packageType: "world" },
    documentName: "Item",
    visible: true,
    testUserPermission: () => true,
    getDocument: async (id: string) => [feat, cls].find((x) => x.id === id),
  };
  vi.stubGlobal("game", {
    system: { id: "dnd5e" },
    packs: new Map([[pack.collection, pack]]),
  });
  const wait = vi.fn(async () => "archery");
  vi.stubGlobal("foundry", { applications: { api: { DialogV2: { wait } } } });
  const grant = {
    ...structuredClone(feat),
    _stats: { compendiumSource: feat.uuid },
    update: vi.fn(),
  };
  const calling = {
    ...structuredClone(cls),
    _stats: { compendiumSource: cls.uuid },
  };
  const actor = { isOwner: true, type: "character", items: [calling, grant] };
  return { grant, actor, pack, calling, wait };
}
it("repairs a prior grant using live pack rather than actor pool", async () => {
  const { actor, grant, calling } = fixture();
  calling.flags.tomeshare.creatorStyles = null;
  await stylesStep(actor);
  expect(grant.update).toHaveBeenCalledWith(
    expect.objectContaining({ name: "Fighting Style: Archery" }),
  );
});
it("requires level and rechecks access after prompt", async () => {
  const { actor, grant, pack, calling, wait } = fixture();
  calling.system.levels = 1;
  await stylesStep(actor);
  expect(wait).not.toHaveBeenCalled();
  calling.system.levels = 2;
  wait.mockImplementationOnce(async () => {
    pack.visible = false;
    return "archery";
  });
  await stylesStep(actor);
  expect(grant.update).not.toHaveBeenCalled();
});
it("applies only the eligible style to native weapon rolls", () => {
  const { actor, grant, calling } = fixture();
  const hooks = new Map<string, (...args: unknown[]) => void>();
  vi.stubGlobal("Hooks", {
    on: (key: string, fn: (...args: unknown[]) => void) => hooks.set(key, fn),
  });
  registerStyles();
  const item = {
    id: "w",
    type: "weapon",
    system: {
      equipped: true,
      type: { value: "simpleM" },
      properties: new Set(["ver"]),
    },
  };
  const subject = {
    actor,
    item,
    attack: { type: { classification: "weapon" } },
  };
  function roll(key: string, attackMode: string, kind = "Damage", base = true) {
    Object.assign(grant.flags.tomeshare, {
      style: { source: calling._stats.compendiumSource, key, level: 2 },
    });
    const r = { parts: ["1d8"], base, data: { mod: 3 } };
    hooks.get(`dnd5e.postBuild${kind}RollConfig`)!(
      { subject, attackMode },
      r,
      0,
    );
    return r.parts;
  }
  expect(roll("duelling", "oneHanded")).toEqual(["1d8", "2"]);
  expect(roll("duelling", "twoHanded")).toEqual(["1d8"]);
  expect(roll("duelling", "oneHanded", "Damage", false)).toEqual(["1d8"]);
  expect(roll("two-weapon fighting", "offhand")).toEqual(["1d8", "@mod"]);
  expect(roll("two-weapon fighting", "oneHanded")).toEqual(["1d8"]);
  expect(roll("great weapon fighting", "twoHanded")).toEqual(["1d8min5"]);
  expect(roll("great weapon fighting", "oneHanded")).toEqual(["1d8"]);
  expect(roll("archery", "thrown", "Attack")).toEqual(["1d8"]);
  item.system.type.value = "simpleR";
  expect(roll("archery", "twoHanded", "Attack")).toEqual(["1d8", "2"]);
  calling.system.levels = 1;
  expect(roll("archery", "twoHanded", "Attack")).toEqual(["1d8"]);
});
it("uses a validated inline fighting style instead of opening the dialog", async () => {
  const { actor, calling, wait, grant } = fixture();
  Object.assign(calling.flags.tomeshare, { creatorStylePick: "defence" });
  await stylesStep(actor);
  expect(wait).not.toHaveBeenCalled();
  expect(grant.update).toHaveBeenCalledWith(
    expect.objectContaining({ name: "Fighting Style: Defence" }),
  );
});
