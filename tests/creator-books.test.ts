import { afterEach, expect, it, vi } from "vitest";
import { catalog, applyChoice } from "../apps/foundry-module/src/creator.js";
afterEach(() => vi.unstubAllGlobals());
function setup() {
  const packs = new Map();
  const user = { isGM: false };
  vi.stubGlobal("game", {
    system: { id: "dnd5e" },
    packs,
    user,
    settings: { get: () => false },
  });
  const actor = {
    isOwner: true,
    type: "character",
    items: [] as object[],
    createEmbeddedDocuments: vi.fn(async () => [{}]),
  };
  function add(
    book: string,
    flags: object = {},
    name = "Synthetic",
    type = "feat",
  ) {
    const collection = "world." + book,
      _id = "a".repeat(16);
    const data = {
      synthetic: true,
      _id,
      name,
      type,
      flags: {
        tomeshare: {
          schemaVersion: 1,
          entryId: "same",
          bundleId: book,
          contentHash: "a".repeat(64),
          ...flags,
        },
      },
      system: {},
    };
    const doc = {
      ...data,
      pack: collection,
      uuid: `Compendium.${collection}.Item.${_id}`,
      visible: true,
      toObject: () => structuredClone(data),
    };
    const pack = {
      collection,
      metadata: { packageType: "world" },
      documentName: "Item",
      visible: true,
      testUserPermission: () => true,
      getIndex: async () => [doc],
      getDocument: async () => doc,
    };
    packs.set(collection, pack);
    return { pack, doc };
  }
  return { actor, user, add };
}
it("P25.4 ignores same-book peers even across packs", async () => {
  const { actor, add } = setup();
  add("a");
  add("b", { bundleId: "a" });
  add("c", { bundleId: "a", contentHash: "c".repeat(64) });
  expect(await catalog(actor)).toMatchObject(
    Array(3).fill({ duplicate: false, revision: false }),
  );
});
it("distinguishes exact copies from revisions while retaining source UUIDs", async () => {
  const { actor, add } = setup();
  add("a");
  add("b");
  add("c", { contentHash: "b".repeat(64) });
  expect(await catalog(actor)).toMatchObject([
    { duplicate: true, revision: true },
    { duplicate: true, revision: true },
    { duplicate: false, revision: true },
  ]);
});

it("rechecks patron approval, visibility and revisions", async () => {
  const { actor, add } = setup();
  const { doc, pack } = add("a", { patron: true });
  add("b", { gmOnly: true });
  add("c", { creatorAllowed: false });
  expect(await catalog(actor)).toMatchObject([{ patron: true }]);
  const [row] = await catalog(actor);
  doc.flags.tomeshare.contentHash = "c".repeat(64);
  await expect(applyChoice(actor, row)).rejects.toThrow(/changed/);
  pack.visible = false;
  expect(await catalog(actor)).toEqual([]);
});
it("blocks a missing required book", async () => {
  const { actor, add } = setup();
  add("a", { requiresBooks: ["b"] });
  const rows = await catalog(actor);
  expect(rows.find((r: { book: string }) => r.book === "a")?.blocked).toMatch(
    /missing/i,
  );
});
it("gates the Elf-lord calling by both culture and level and rechecks before applying", async () => {
  const { actor, add } = setup();
  add("c", {}, "Elf-lord", "class");
  const sheet = Object.assign(actor, { system: { details: { level: 11 } } });
  const race = { type: "race", name: "Bardings" };
  actor.items.push(race);
  const gate = async () => (await catalog(sheet))[0];
  expect((await gate()).blocked).toMatch(/Elven culture/i);
  race.name = "Wood-elves";
  const eligible = await gate();
  expect(eligible.blocked).toBeFalsy();
  sheet.system.details.level = 10;
  expect((await gate()).blocked).toMatch(/11/);
  await expect(applyChoice(sheet, eligible)).rejects.toThrow(/11/);
  expect(sheet.createEmbeddedDocuments).not.toHaveBeenCalled();
});
