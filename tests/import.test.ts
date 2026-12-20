import { afterEach, expect, it, vi } from "vitest";
const book = { fingerprint: "a".repeat(64), title: "Synthetic" };
const feature = {
  kind: "feature",
  name: "Synthetic",
  id: "1".repeat(16),
  provenance: { book, pages: [{ start: 1 }], sectionPath: ["Demo"] },
  body: [{ type: "paragraph", text: "Sample" }],
};
const journal = { ...feature, kind: "journal", id: "2".repeat(16) };
const culture = {
  ...feature,
  kind: "background",
  id: "4".repeat(16),
  tags: ["heroic-culture"],
  skillProficiencies: ["Arcana"],
  toolProficiencies: [],
  features: [],
  relationships: [],
  body: [
    { type: "heading", text: "Cultural Traits", level: 2 },
    { type: "definition", term: "Size", text: "Your size is Small." },
    {
      type: "definition",
      term: "Speed",
      text: "Your base walking speed is 20 feet.",
    },
  ],
};
const bundle = {
  synthetic: true,
  schemaVersion: 1,
  bundleId: "3".repeat(16),
  book,
  generatedAt: new Date().toISOString(),
  entries: [feature, journal],
};
function pack(collection: string, documentName: string) {
  const docs: Record<string, unknown>[] = [];
  return {
    collection,
    documentName,
    metadata: { packageType: "world" },
    getDocuments: async () => [...docs],
    importDocument: vi.fn(async (doc: object) => {
      docs.push(doc as Record<string, unknown>);
      return doc;
    }),
  };
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it("mounts one importer per GM settings render even when the tab appears after ready", async () => {
  vi.resetModules();
  const hooks: Record<string, (app?: object, el?: object) => void> = {};
  vi.stubGlobal("Hooks", {
    on: (name: string, cb: (typeof hooks)[string]) => {
      hooks[name] = cb;
    },
  });
  const user = { isGM: true };
  vi.stubGlobal("game", { user });
  vi.stubGlobal("ui", {});
  vi.stubGlobal("document", {
    querySelector: () => null,
    createElement: () => ({ style: {}, addEventListener: vi.fn() }),
  });
  await import("../apps/foundry-module/src/main.js");
  hooks.ready();
  const buttons: object[] = [];
  const section = {
    querySelector: () => buttons[0],
    appendChild: (b: object) => buttons.push(b),
  };
  const render = () =>
    hooks.renderSettings?.(
      {},
      {
        querySelector: (s: string) =>
          s === "section.settings" ? section : null,
      },
    );
  render();
  render();
  expect(buttons).toHaveLength(1);
  buttons.pop();
  render();
  expect(buttons).toHaveLength(1);
  buttons.pop();
  user.isGM = false;
  render();
  expect(buttons).toHaveLength(0);
});
it("writes a heroic culture to its journal and its race companion to the item pack", async () => {
  const data = { ...bundle, entries: [culture] };
  const { item, page, run, notifications } = await setup(data);
  expect(await run(true)).toMatchObject({
    actions: { create: 2, protected: 0 },
  });
  const r1 = (await run()) as { actions: Record<string, number> };
  console.log(
    "DOCS",
    JSON.stringify({
      j: (await page.getDocuments()).map((d) => d.flags?.tomeshare),
      i: (await item.getDocuments()).map((d) => d.flags?.tomeshare),
    }),
  );
  expect(notifications.warn.mock.calls).toEqual([]);
  expect(notifications.error.mock.calls).toEqual([]);
  expect(r1.actions.create).toBe(2);
  expect(page.importDocument).toHaveBeenCalledTimes(1);
  expect(item.importDocument).toHaveBeenCalledTimes(1);
  expect((await item.getDocuments())[0].flags.tomeshare.entryId).toBe(
    `${culture.id}:culture`,
  );
  const r2 = (await run()) as { actions: Record<string, number> };
  expect(r2.actions).toMatchObject({ create: 0, update: 0, unchanged: 2 });
  expect(item.importDocument).toHaveBeenCalledTimes(1);
  expect(
    notifications.info.mock.calls.some((c) =>
      String(c[0]).includes("verification mismatch"),
    ),
  ).toBe(false);
});
it("shows persistent preview results with destinations without writing", async () => {
  const { item, page } = await setup();
  const dialogs: {
    title: string;
    content: string;
    buttons: Record<string, { callback: (html: object) => Promise<void> }>;
    default: string;
  }[] = [];
  vi.stubGlobal(
    "Dialog",
    class {
      constructor(d: (typeof dialogs)[number]) {
        dialogs.push(d);
      }
      render() {}
    },
  );
  vi.stubGlobal("FilePicker", {
    browse: async () => ({ files: ["test.json"] }),
  });
  const { openDialog } = await import("../apps/foundry-module/src/main.js");
  await openDialog();
  const form = {
    find: (s: string) => ({
      val: () => (s.includes("file") ? "test.json" : "audit"),
    }),
  };
  await dialogs[0].buttons.preview.callback(form);
  expect(dialogs[1]?.content).toContain("No changes made");
  expect(dialogs[1].content).toContain("world.audit-journalentry");
  expect(dialogs[1].content).toContain("Create: 2");
  expect(dialogs[0].default).toBe("preview");
  expect(item.importDocument).not.toHaveBeenCalled();
  expect(page.importDocument).not.toHaveBeenCalled();
});
async function setup(data = bundle) {
  vi.resetModules();
  const item = pack("world.audit", "Item"),
    page = pack("world.audit-journalentry", "JournalEntry");
  const notifications = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("ui", { notifications });
  vi.stubGlobal("game", { user: { isGM: true }, packs: [item, page] });
  const config = {
    documentClass: class {
      id = "synthetic";
      toObject() {
        return { ...this };
      }
      async update(delta: object) {
        Object.assign(this, delta);
        return this;
      }
      constructor(data: object) {
        Object.assign(this, data);
        if ("pages" in data && Array.isArray(data.pages))
          data.pages[0]._id = "page1";
      }
    },
  };
  vi.stubGlobal("CONFIG", { Item: config, JournalEntry: config });
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify(data)));
  vi.stubGlobal("document", { querySelector: () => null });
  vi.stubGlobal("Hooks", {
    on: (_name: string, ready: () => void) => queueMicrotask(ready),
  });
  await import("../apps/foundry-module/src/main.js");
  return {
    item,
    page,
    notifications,
    run: (dryRun = false) =>
      (
        globalThis as typeof globalThis & {
          __tomeshareImport: (
            file: string,
            slug: string,
            options: { dryRun: boolean },
          ) => Promise<unknown>;
        }
      ).__tomeshareImport(
        "modules/tomeshare-import/bundles/test.json",
        "audit",
        { dryRun },
      ),
  };
}
it("rejects unsupported versions before writing", async () => {
  const { run, item, notifications } = await setup({
    ...bundle,
    schemaVersion: 99,
  });
  await run();
  expect(item.importDocument).not.toHaveBeenCalled();
  expect(notifications.error).toHaveBeenCalled();
});
it("checks all pack types before the first write", async () => {
  const { run, item, page } = await setup();
  page.documentName = "Actor";
  await run();
  expect(item.importDocument).not.toHaveBeenCalled();
});
it("reports per-pack results and skips unchanged entries", async () => {
  const { run, item, page, notifications } = await setup();
  await run();
  await run();
  expect(item.importDocument).toHaveBeenCalledTimes(1);
  expect(page.importDocument).toHaveBeenCalledTimes(1);
  expect(notifications.info).toHaveBeenCalledWith(
    expect.stringContaining(
      "world.audit-journalentry → created 1, updated 0, skipped 0",
    ),
  );
  expect(notifications.info).toHaveBeenCalledWith(
    expect.stringContaining(
      "world.audit-journalentry → created 0, updated 0, skipped 1",
    ),
  );
});
it("detects wrong identity even with the expected document count", async () => {
  const { run, item, notifications } = await setup();
  const save = item.importDocument.getMockImplementation()!;
  item.importDocument.mockImplementation(async () =>
    save({
      flags: { tomeshare: { entryId: journal.id, bundleId: bundle.bundleId } },
    }),
  );
  await run();
  expect(notifications.warn).toHaveBeenCalledWith(
    expect.stringContaining("verification mismatch"),
  );
});
it("refreshes corrected text once, preserving identity", async () => {
  const data = structuredClone(bundle);
  const { item, run, notifications } = await setup(data);
  await run();
  const doc = (await item.getDocuments())[0]!;
  data.entries[0]!.body[0]!.text = "Corrected";
  await run();
  expect(JSON.stringify(doc.system)).toContain("Corrected");
  expect((await item.getDocuments())[0]).toBe(doc);
  await run();
  expect(notifications.info).toHaveBeenCalledWith(
    expect.stringContaining("world.audit → created 0, updated 0, skipped 1"),
  );
  expect(notifications.warn).not.toHaveBeenCalled();
});
it("preserves GM changes across bundle revisions", async () => {
  const data = structuredClone(bundle);
  const { item, run, notifications } = await setup(data);
  await run();
  const doc = (await item.getDocuments())[0]!;
  doc.name = "GM edit";
  data.bundleId = "9".repeat(16);
  data.entries[0]!.body[0]!.text = "Corrected";
  await run();
  expect(doc.name).toBe("GM edit");
  expect(notifications.warn).toHaveBeenCalledWith(
    expect.stringContaining("local_edit"),
  );
});
it("keeps embedded IDs on journal edits", async () => {
  const data = structuredClone(bundle);
  const { page, run } = await setup(data);
  await run();
  data.entries[1]!.body[0]!.text = "Revised";
  await run();
  expect((await page.getDocuments())[0]?.pages).toMatchObject([
    { _id: "page1", text: { content: expect.stringContaining("Revised") } },
  ]);
});
it("protects a changed child layout", async () => {
  const data = structuredClone(bundle);
  const { page, run, notifications } = await setup(data);
  await run();
  data.entries[1]!.name = "Changed";
  await run();
  expect(notifications.warn).toHaveBeenCalledWith(
    expect.stringContaining("embedded_change"),
  );
  expect((await page.getDocuments())[0]?.name).toBe(journal.name);
});
it("counts protected edits and incompatible layouts equally in preview and import", async () => {
  const data = structuredClone(bundle);
  const { item, page, run } = await setup(data);
  await run();
  const doc = (await item.getDocuments())[0]!;
  doc.name = "GM edit";
  data.entries[0]!.body[0]!.text = "Correction";
  data.entries[1]!.name = "Different page";
  const expected = {
    actions: { create: 0, update: 0, unchanged: 0, protected: 2 },
  };
  expect(await run(true)).toMatchObject(expected);
  expect(await run()).toMatchObject(expected);
  expect(doc.name).toBe("GM edit");
  expect((await page.getDocuments())[0]?.name).toBe(journal.name);
});
it("does not report success or continue after a lost baseline stamp", async () => {
  const { item, page, run, notifications } = await setup();
  const save = item.importDocument.getMockImplementation()!;
  item.importDocument.mockImplementation(async (doc) =>
    save(Object.assign(doc, { update: async () => doc })),
  );
  expect(await run()).toBeUndefined();
  expect(notifications.warn).toHaveBeenCalledWith(
    expect.stringContaining("verification mismatch"),
  );
  expect(page.importDocument).not.toHaveBeenCalled();
});
it("rejects duplicate embedded IDs even when names are unique", async () => {
  const { bindChildren } =
    await import("../apps/foundry-module/src/revisions.js");
  const items = [{ name: "First" }, { name: "Second" }];
  const doc = {
    toObject: () => ({
      items: items.map((item) => ({ ...item, _id: "same" })),
    }),
  };
  expect(bindChildren(doc, { items })).toBe(false);
});
it("binds existing children and accepts purely additive children", async () => {
  const { bindChildren } =
    await import("../apps/foundry-module/src/revisions.js");
  const doc = {
    toObject: () => ({ items: [{ name: "Trait", _id: "keep1234" }] }),
  };
  const next = [{ name: "Trait" }, { name: "New Attack" }];
  expect(bindChildren(doc, { items: next })).toBe(true);
  expect(next[0]).toMatchObject({ _id: "keep1234" });
  expect(next[1]).not.toHaveProperty("_id");
});
it("rejects new children that reuse retained IDs", async () => {
  const { bindChildren } =
    await import("../apps/foundry-module/src/revisions.js");
  const doc = {
    toObject: () => ({ items: [{ name: "Kept", _id: "existing" }] }),
  };
  expect(
    bindChildren(doc, {
      items: [{ name: "New", _id: "existing" }, { name: "Kept" }],
    }),
  ).toBe(false);
});
it("protects a removed child even when others remain", async () => {
  const { bindChildren } =
    await import("../apps/foundry-module/src/revisions.js");
  const doc = {
    toObject: () => ({
      items: [
        { name: "Trait", _id: "a1" },
        { name: "Gone", _id: "b2" },
      ],
    }),
  };
  expect(bindChildren(doc, { items: [{ name: "Trait" }] })).toBe(false);
});
it.each(["fingerprint", "title", "edition", "digest", "valid"])(
  "preflights final chunk before writes: %s",
  async (field) => {
    const { item, page, run, notifications } = await setup();
    const { createHash } = await import("node:crypto");
    const files = new Map<string, string>();
    const chunks = bundle.entries.map((entry, i) => {
      const chunkId = String(i + 4).repeat(16);
      const source = {
        ...book,
        ...(i && field === "fingerprint"
          ? { fingerprint: "b".repeat(64) }
          : {}),
        ...(i && field === "title" ? { title: "Other" } : {}),
        ...(i && field === "edition" ? { edition: "2" } : {}),
      };
      const text = JSON.stringify({
        ...bundle,
        bundleId: chunkId,
        book: source,
        entries: [
          { ...entry, provenance: { ...entry.provenance, book: source } },
        ],
      });
      files.set(
        `chunk-${chunkId}.json`,
        i && field === "digest" ? text.replace("Sample", "Broken") : text,
      );
      return {
        chunkId,
        entries: [entry.id],
        bytes: Buffer.byteLength(text),
        digest: createHash("sha256").update(text).digest("hex"),
      };
    });
    files.set(
      "test.json",
      JSON.stringify({
        synthetic: true,
        manifestVersion: 1,
        schemaVersion: 1,
        libraryKey: bundle.bundleId,
        book,
        generatedAt: bundle.generatedAt,
        profileVersion: "1",
        mapperVersion: "1",
        counts: { chunks: 2, entries: 2 },
        chunks,
      }),
    );
    vi.stubGlobal(
      "fetch",
      async (url: string) => new Response(files.get(url.split("/").pop()!)),
    );
    const result = await run();
    if (field === "valid") {
      expect(result).toMatchObject({
        ok: true,
        chunks: 2,
        actions: { create: 2 },
      });
      return;
    }
    expect(item.importDocument).not.toHaveBeenCalled();
    expect(page.importDocument).not.toHaveBeenCalled();
    expect(notifications.error).toHaveBeenCalledWith(
      expect.stringContaining(
        field === "digest" ? "digest mismatch" : "book mismatch",
      ),
    );
  },
);
