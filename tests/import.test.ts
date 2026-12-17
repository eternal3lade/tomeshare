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
    run: () =>
      (
        globalThis as typeof globalThis & {
          __tomeshareImport: (file: string, slug: string) => Promise<void>;
        }
      ).__tomeshareImport(
        "modules/tomeshare-import/bundles/test.json",
        "audit",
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
