import { afterEach, expect, it, vi } from "vitest";
import { enrichBackgrounds } from "../apps/foundry-module/src/enrich-background.js";
import { backgroundRows } from "../apps/foundry-module/src/creator-background.js";

afterEach(() => vi.unstubAllGlobals());
function entry(
  id: string,
  start: number,
  end = start,
  tag = "backgrounds",
  fingerprint = "a",
) {
  return {
    id,
    kind: "background",
    tags: [tag],
    provenance: { book: { fingerprint }, pages: [{ start, end }] },
  };
}
const north = entry("north", 6, 8, "heroic-culture");
const south = entry("south", 9, 10, "heroic-culture");
const scout = entry("scout", 8);
const guard = entry("guard", 9);
const culture = {
  type: "race",
  flags: {
    tomeshare: {
      entryId: "north:culture",
      bundleId: "demo",
      provenance: north.provenance,
    },
  },
};
const row = (id: string) => ({
  type: "background",
  entry: `${id}:background`,
  collection: "world.test",
  book: "demo",
  id,
});
function setup(metadata: Map<string, unknown>, visible = true) {
  const getDocument = vi.fn(async (id: string) => ({
    visible: true,
    type: "background",
    flags: {
      tomeshare: {
        entryId: `${id}:background`,
        bundleId: "demo",
        creatorBackground: metadata.get(id),
      },
    },
    system: { source: { custom: `Example, pp. ${id === "scout" ? 8 : 9}` } },
  }));
  vi.stubGlobal("game", {
    packs: new Map([
      [
        "world.test",
        {
          visible,
          documentName: "Item",
          testUserPermission: () => true,
          getDocument,
        },
      ],
    ]),
  });
  return getDocument;
}
it("matches only unambiguous same-source pages without relying on order or names", () => {
  const map = enrichBackgrounds([
    guard,
    north,
    entry("foreign", 7, 7, "backgrounds", "b"),
    scout,
    south,
    entry("outside", 11),
  ]);
  expect(map).toEqual(
    new Map([
      ["scout", { cultureId: "north" }],
      ["guard", { cultureId: "south" }],
    ]),
  );
  expect(
    enrichBackgrounds([north, scout, entry("other", 8, 9, "heroic-culture")])
      .size,
  ).toBe(0);
});
it("keeps original catalog rows, respecting explicit associations before citations", async () => {
  const read = setup(
    new Map([
      ["guard", { cultureId: "north" }],
      ["scout", { cultureId: "south" }],
    ]),
  );
  const keep = row("guard");
  const rows = [
    row("scout"),
    keep,
    { ...keep, book: "other" },
    { ...keep, type: "race" },
  ];
  expect(await backgroundRows(rows, undefined)).toEqual([]);
  expect(await backgroundRows(rows, culture)).toEqual([keep]);
  expect(read).toHaveBeenCalledTimes(2);
});
it("matches unversioned legacy citations across discrete pages but never reads hidden packs", async () => {
  const rows = [row("guard"), row("scout")];
  setup(new Map());
  expect(await backgroundRows(rows, culture)).toEqual([rows[1]]);
  const read = setup(new Map(), false);
  expect(await backgroundRows(rows, culture)).toEqual([]);
  expect(read).not.toHaveBeenCalled();
});
