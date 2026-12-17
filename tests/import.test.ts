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
  const docs: unknown[] = [];
  return {
    collection,
    documentName,
    metadata: { packageType: "world" },
    getDocuments: async () => [...docs],
    importDocument: vi.fn(async (doc: object) => {
      docs.push(doc);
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
      constructor(data: object) {
        Object.assign(this, data);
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
