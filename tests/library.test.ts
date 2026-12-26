import { it, expect } from "vitest";
import { readLibrary } from "../apps/foundry-module/src/library.js";
it("groups world indexes by book, not pack title; reports partial reads and missing revisions", async () => {
  const row = (bundleId: string, mapperVersion?: string) => ({
    synthetic: true,
    flags: { tomeshare: { bundleId, entryId: "entry", mapperVersion } },
  });
  const pack = {
    synthetic: true,
    collection: "world.custom",
    ownership: { PLAYER: "OBSERVER" },
    getIndex: async () => [row("a", "2"), row("b"), {}],
  };
  const result = await readLibrary(
    [
      pack,
      { ...pack, collection: "module.x" },
      {
        ...pack,
        collection: "world.private",
        ownership: { PLAYER: "NONE" },
        getIndex: async () => [row("a", "1")],
      },
      {
        ...pack,
        collection: "world.bad",
        getIndex: async () => {
          throw Error();
        },
      },
    ],
    { a: "Alpha" },
    "2",
  );
  expect(result).toMatchObject({
    failed: ["world.bad"],
    books: [
      {
        title: "Alpha",
        count: 2,
        stale: 1,
        packs: [
          { count: 1, access: "Player: OBSERVER" },
          { count: 1, access: "Player: NONE" },
        ],
      },
      { title: "b", count: 1, stale: 1 },
    ],
  });
});
it("uses per-document provenance for legacy mixed destinations without changing settings", async () => {
  const titles = {};
  const result = await readLibrary(
    [
      {
        collection: "world.mixed",
        getIndex: async () =>
          ["A", "B"].map((title) => ({
            flags: {
              tomeshare: {
                entryId: "e",
                bundleId: "id" + title,
                provenance: { book: { title } },
              },
            },
          })),
      },
    ],
    titles,
    "2",
  );
  expect(result.books.map((b) => b.title)).toEqual(["A", "B"]);
  expect(titles).toEqual({});
});
