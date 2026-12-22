import { afterEach, expect, it, vi } from "vitest";
import { streamImport } from "../apps/foundry-module/src/stream.js";

const book = { title: "Synthetic", fingerprint: "a".repeat(64) };
const item = {
  id: "1".repeat(16),
  kind: "feature",
  name: "Lamp",
  tags: [],
  links: [],
  choices: [],
  provenance: { book, pages: [{ start: 1 }], sectionPath: ["Room"] },
  body: [{ type: "paragraph", text: "Glow" }],
};
const page = { ...item, kind: "journal", id: "2".repeat(16) };
const old = { ...page, id: item.id };
class Doc {
  id = "";
  declare name: string;
  declare flags: {
    tomeshare: { baselineHash: string | null; entryId: string };
  };
  declare pages?: { _id: string }[];
  constructor(data: object) {
    Object.assign(this, data);
    if (this.pages) this.pages[0]!._id = "child";
  }
  toObject() {
    return structuredClone({ ...this });
  }
  async update(data: object) {
    Object.assign(this, data);
    return this;
  }
}
function pack(collection: string, documentName: string) {
  const docs = new Map<string, Doc>();
  let serial = 0;
  return {
    collection,
    documentName,
    docs,
    locked: false,
    metadata: { packageType: "world" },
    ownership: { PLAYER: "NONE" },
    getIndex: async () =>
      new Map(
        [...docs].map(([_id, d]) => [
          _id,
          { _id, flags: structuredClone(d.flags) },
        ]),
      ),
    getDocument: async (id: string) => docs.get(id),
    importDocument: async (doc: Doc) => {
      doc.id = String(++serial);
      docs.set(doc.id, doc);
      return doc;
    },
    deleteAll: vi.fn(async (q: { _id: { $in: string[] } }) => {
      for (const id of q._id.$in) docs.delete(id);
    }),
  };
}
function setup() {
  const items = pack("world.audit", "Item");
  const pages = pack("world.audit-journalentry", "JournalEntry");
  vi.stubGlobal("game", { packs: [items, pages] });
  vi.stubGlobal("localStorage", undefined);
  const run = (
    entries: (typeof item)[],
    dryRun = false,
    kind = "bundle",
    options = {},
  ) =>
    streamImport(
      {
        kind,
        libraryKey: "3".repeat(16),
        manifestDigest: "b".repeat(64),
        chunks: 1,
        entries: entries.length,
        read: async () => ({ entries: structuredClone(entries) }),
      },
      "audit",
      { dryRun, ...options },
      { notify: vi.fn(), getDocumentClass: () => Doc, createPack: vi.fn() },
    );
  return { items, pages, run };
}
afterEach(() => vi.unstubAllGlobals());

it("does not retire the old copy if the replacement changes during verification", async () => {
  const { run, items, pages } = setup();
  await run([old]);
  await expect(
    run([item], false, "bundle", {
      onProgress: ({ phase }: { phase: string }) => {
        if (phase === "verify") items.docs.get("1")!.name = "Concurrent edit";
      },
    }),
  ).rejects.toThrow(/verification/);
  expect(pages.docs.size).toBe(1);
});

it("rejects duplicate identities even when Item subtypes differ", async () => {
  const { run, items } = setup();
  await run([item]);
  const doc = items.docs.get("1")!;
  await items.importDocument(new Doc({ ...doc.toObject(), type: "equipment" }));
  items.getIndex = async () =>
    new Map(
      [...items.docs].map(([_id, d]) => [
        _id,
        { _id, flags: d.flags, type: _id === "1" ? "feat" : "equipment" },
      ]),
    );
  await expect(run([item])).rejects.toThrow(/ambiguous/i);
});

it("protects an existing document if only its baseline disappears before update", async () => {
  const { run, items } = setup();
  await run([item]);
  const doc = items.docs.get("1")!;
  await expect(
    run([{ ...item, name: "Revision" }], false, "bundle", {
      onProgress: ({ phase }: { phase: string }) => {
        if (phase === "features") doc.flags.tomeshare.baselineHash = null;
      },
    }),
  ).rejects.toThrow(/verification/);
  expect(doc.name).toBe(item.name);
});

it("keeps omitted entries on explicitly partial bundle replay", async () => {
  const { run, pages } = setup();
  await run([item, page]);
  expect(
    (await run([item], false, "bundle", { partial: true })).actions.removed,
  ).toBe(0);
  expect(pages.docs.size).toBe(1);
});

it("uses document deletion when available and checks that it persisted", async () => {
  const { run, pages } = setup();
  await run([old]);
  const remove = vi.fn(async () => {});
  Object.defineProperty(pages.docs.get("1")!, "delete", { value: remove });
  await expect(run([item])).rejects.toThrow(/verification/);
  expect(remove).toHaveBeenCalledOnce();
  expect(pages.deleteAll).not.toHaveBeenCalled();
});

it("protects an old remap when the replacement has local edits", async () => {
  const { run, items, pages } = setup();
  await run([item]);
  items.docs.get("1")!.name = "GM edit";
  await run([old]);
  expect((await run([item])).actions.removed).toBe(0);
  expect(pages.docs.size).toBe(1);
});

it.each([true, false])(
  "previews, prunes and replays a remap (orphan: %s)",
  async (orphan) => {
    const { run, pages } = setup();
    const keep = orphan ? [] : [page];
    await run([old, ...keep]);
    const next = [item, ...keep];
    expect.soft((await run(next, true)).actions.removed).toBe(1);
    expect(pages.deleteAll).not.toHaveBeenCalled();
    expect((await run(next)).actions.removed).toBe(1);
    expect(pages.docs.has("1")).toBe(false);
    expect((await run(next)).actions).toMatchObject({
      removed: 0,
      update: 0,
      create: 0,
    });
  },
);

it.each(["edited", "unstamped", "locked"])(
  "preserves %s orphan output",
  async (mode) => {
    const { run, pages } = setup();
    await run([old]);
    const doc = pages.docs.get("1")!;
    if (mode === "edited") doc.name = "GM notes";
    if (mode === "unstamped") doc.flags.tomeshare.baselineHash = null;
    if (mode === "locked") pages.locked = true;
    for (const dry of [true, false])
      expect
        .soft((await run([item], dry)).actions)
        .toMatchObject({ removed: 0, protected: 1 });
    expect(pages.docs.get("1")).toBe(doc);
  },
);

it("does not retire unselected manifest entries in active or orphan packs", async () => {
  const { run, pages, items } = setup();
  const retained = { ...item, id: "4".repeat(16) };
  await run([item, retained, page], false, "manifest");
  for (const dry of [true, false])
    expect.soft((await run([item], dry, "manifest")).actions.removed).toBe(0);
  expect([items.docs.size, pages.docs.size]).toEqual([2, 1]);
});

it("does not prune before all planned pack identities verify", async () => {
  const { run, pages, items } = setup();
  await run([item, page, { ...item, id: "4".repeat(16) }]);
  await expect(
    run([item, page], false, "bundle", {
      onProgress: ({ phase }: { phase: string }) => {
        if (phase === "verify") pages.docs.clear();
      },
    }),
  ).rejects.toThrow(/verification/);
  expect(items.docs.size).toBe(2);
});
