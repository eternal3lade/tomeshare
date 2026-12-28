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
it("previews the selected PDF without upload and imports that same snapshot only on confirmation", async () => {
  const { item, page } = await setup();
  // Destination is automatic now: a book the world does not have yet gets
  // its compendiums created on import (the real-world fresh-book case).
  const made: { importDocument: ReturnType<typeof vi.fn> }[] = [];
  vi.stubGlobal("CompendiumCollection", {
    // Real Foundry createCompendium returns the created collection.
    createCompendium: async ({ name }: { name: string }) => {
      const p = pack(`world.${name}`, "Item");
      const g = (globalThis as Record<string, unknown>).game as {
        packs: Array<{ collection?: string }> & {
          get?: (k: string) => unknown;
        };
      };
      g.packs.push(p);
      g.packs.get ??= (k: string) => g.packs.find((x) => x.collection === k);
      made.push(p);
      return p;
    },
  });
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const extractPdf = vi.fn(async () => bundle);
  vi.doMock("../apps/foundry-module/src/pdf.js", () => ({ extractPdf }));
  const dialogs: {
    content: string;
    buttons: Record<string, { callback: (html?: unknown) => Promise<void> }>;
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
  const { openDialog } = await import("../apps/foundry-module/src/main.js");
  await openDialog();
  expect(dialogs[0].content).toContain(
    'value="keepers-elven-rings">Keepers of the Elven Rings',
  );
  // The dialog offers no destination choice: placement is automatic.
  expect(dialogs[0].content).not.toContain('name="pack"');
  const file = new File(["synthetic"], "local.pdf");
  await dialogs[0].buttons.preview.callback({
    find: (sel: string) =>
      sel.includes("pdf")
        ? [{ files: [file] }]
        : {
            val: () => (sel.includes("book") ? "keepers-elven-rings" : ""),
          },
  });
  expect(extractPdf).toHaveBeenCalledWith(
    file,
    expect.any(Function),
    "keepers-elven-rings",
  );
  expect(dialogs[1].content).toContain("Create: 2");
  expect(dialogs[1].content).toContain("Remove: 0");
  expect(item.importDocument).not.toHaveBeenCalled();
  expect(page.importDocument).not.toHaveBeenCalled();
  expect(dialogs[1].content).not.toContain("Press F5");
  await dialogs[1].buttons.import.callback();
  expect(dialogs[2].content).toContain("Press F5 to reload the world");
  expect(dialogs[2].content).toContain("system-specific settings");
  expect(dialogs[2].content).toContain("character sheets");
  expect(made.reduce((n, p) => n + p.importDocument.mock.calls.length, 0)).toBe(
    2,
  );
  expect(fetch).not.toHaveBeenCalled();
  expect(extractPdf).toHaveBeenCalledOnce();
  vi.doUnmock("../apps/foundry-module/src/pdf.js");
});
function pack(collection: string, documentName: string) {
  const docs: Record<string, unknown>[] = [];
  return {
    collection,
    ownership: { PLAYER: "NONE", TRUSTED: "NONE" },
    documentName,
    metadata: { packageType: "world" },
    getIndex: async () =>
      new Map(docs.map((d) => [d.id, { _id: d.id, flags: d.flags }])),
    getDocument: async (id: string) => docs.find((d) => d.id === id),
    getDocuments: vi.fn(async () => [...docs]),
    importDocument: vi.fn(async (doc: object) => {
      Object.assign(doc, { id: `actual${docs.length}` });
      docs.push(doc as Record<string, unknown>);
      return doc;
    }),
    deleteAll: vi.fn(async (query: { _id: { $in: string[] } }) => {
      const drop = new Set(query._id.$in);
      const kept = docs.filter((d) => !drop.has(String(d.id)));
      docs.splice(0, docs.length, ...kept);
      return kept.length;
    }),
  };
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
async function settingsFixture() {
  vi.resetModules();
  const hooks: Record<string, (app?: object, el?: object) => void> = {};
  vi.stubGlobal("Hooks", {
    on: (name: string, cb: (typeof hooks)[string]) => {
      hooks[name] = cb;
    },
  });
  const user = { isGM: true };
  const packs: object[] = [];
  vi.stubGlobal("game", {
    user,
    packs,
    settings: { register: vi.fn(), get: () => ({}) },
  });
  vi.stubGlobal("ui", {});
  const createElement = () => ({
    className: "",
    innerHTML: "",
    style: {},
    click: async () => {},
    addEventListener(event: string, handler: () => Promise<void>) {
      if (event === "click") this.click = handler;
    },
  });
  vi.stubGlobal("document", { querySelector: () => null, createElement });
  await import("../apps/foundry-module/src/with-creator.js");
  expect(hooks.getHeaderControlsActorSheetV2).toBeTypeOf("function");
  hooks.ready();
  type Button = ReturnType<typeof createElement>;
  const buttons: Button[] = [];
  const section = {
    querySelector: (s: string) =>
      buttons.find((b) =>
        s.split(",").some((selector) => selector.trim() === `.${b.className}`),
      ) ?? null,
    appendChild: (b: Button) => {
      buttons.push(b);
    },
  };
  const render = () =>
    hooks.renderSettings?.(
      {},
      {
        querySelector: (s: string) =>
          s === "section.settings" ? section : null,
      },
    );
  return { buttons, user, render, packs };
}
it("mounts one GM-only TomeShare control and restores it after redraw", async () => {
  const { buttons, render, user } = await settingsFixture();
  render();
  render();
  expect(buttons.map((b) => b.className)).toEqual(["tomeshare"]);
  expect(buttons[0].innerHTML).toMatch(/> TomeShare$/);
  buttons.length = 0;
  render();
  expect(buttons).toHaveLength(1);
  // Upgrade path carried from the old two-control case: legacy controls left in
  // redrawn settings markup must not suppress or duplicate the single control.
  buttons.length = 0;
  const legacy = (className: string) => ({
    className,
    innerHTML: "",
    style: {},
    click: async () => {},
    addEventListener() {},
  });
  buttons.push(legacy("tomeshare-import"), legacy("tomeshare-library"));
  render();
  expect(buttons.map((b) => b.className)).toEqual([
    "tomeshare-import",
    "tomeshare-library",
    "tomeshare",
  ]);
  // A further redraw with the control already mounted adds nothing.
  const mounted = buttons.length;
  render();
  expect(buttons).toHaveLength(mounted);
  buttons.length = 0;
  user.isGM = false;
  render();
  expect(buttons).toHaveLength(0);
});
it("opens a two-tab workspace sized for the Library table, no Bundles or Settings", async () => {
  const { buttons, render, packs } = await settingsFixture();
  const browse = vi.fn(async () => ({ files: [] }));
  vi.stubGlobal("FilePicker", { browse });
  const dialogs: {
    title: string;
    content: string;
    options?: Record<string, number>;
  }[] = [];
  vi.stubGlobal(
    "Dialog",
    class {
      constructor(
        data: { title: string; content: string },
        options?: Record<string, number>,
      ) {
        dialogs.push({ ...data, options });
      }
      render() {}
    },
  );
  render();
  await buttons[0].click();
  expect(dialogs).toHaveLength(1);
  expect(dialogs[0].title).toBe("TomeShare");
  expect(dialogs[0].content).toContain('data-ts-tab="import"');
  expect(dialogs[0].content).toContain('data-ts-tab="library"');
  expect(dialogs[0].content).not.toContain('data-ts-tab="bundles"');
  expect(dialogs[0].content).not.toContain('data-ts-tab="settings"');
  expect(dialogs[0].content).toContain('data-ts-action="help"');
  expect(dialogs[0].content).toContain('data-ts-action="membership"');
  const { workspacePanels, workspaceOptions } =
    await import("../apps/foundry-module/src/main.js");
  const size = workspaceOptions();
  // Spenser's trim: 25% narrower and 50% shorter than the rc.13 viewport
  // sizing — a 675x320 floor on any screen.
  expect(size.width).toBeGreaterThanOrEqual(675);
  expect(size.width).toBeLessThanOrEqual(885);
  expect(size.height).toBeGreaterThanOrEqual(320);
  expect(size.height).toBeLessThanOrEqual(368);
  expect(dialogs[0].options).toMatchObject({
    width: size.width,
    height: size.height,
  });
  // No tab reads the server bundles directory any more.
  expect(browse).not.toHaveBeenCalled();
  expect((await workspacePanels.import()).content).toContain('name="pdf"');
  // Destination selection is automatic — the dialog no longer asks for it.
  expect((await workspacePanels.import()).content).not.toContain('name="pack"');
  expect((await workspacePanels.library()).content).toContain(
    "No imported books found",
  );
  packs.push({
    collection: "world.bad",
    getIndex: vi.fn().mockRejectedValue(new Error("unreadable")),
  });
  const partial = await workspacePanels.library();
  expect(partial.content).toContain("Could not read: world.bad");
  expect(partial.content).not.toContain("No imported books found");
});
it("updates the pack that already holds a book instead of creating a duplicate set", async () => {
  const digits = ["1", "2", "3", "4", "5", "6", "7", "8"];
  const data = {
    ...bundle,
    entries: digits.map((d, i) => ({
      ...(i % 2 ? journal : feature),
      id: d.repeat(16),
      name: `Entry ${i}`,
    })),
  };
  const { run, notifications } = await setup(data);
  const game = (globalThis as unknown as { game: Record<string, unknown> })
    .game;
  const set = vi.fn();
  game.settings = { get: () => ({}), set };
  expect(await run()).toMatchObject({ actions: { create: 8 } });
  // The same book under a different destination slug — the exact failure the
  // GM hit with the Core book — must find and update the existing pack.
  const { runImport } = await import("../apps/foundry-module/src/main.js");
  const second = (await runImport(
    "modules/tomeshare-import/bundles/test.json",
    "brand-new-destination",
  )) as { slug?: string; actions?: Record<string, number> };
  expect(second.slug).toBe("audit");
  expect(second.actions?.create ?? 0).toBe(0);
  expect(notifications.info).toHaveBeenCalledWith(
    expect.stringContaining("already holds"),
  );
  // The successful import records the book as the world's next default.
  expect(set).toHaveBeenCalledWith("tomeshare-import", "lastBook", "Synthetic");
});
it("writes a heroic culture to its journal and its race companion to the item pack", async () => {
  const data = { ...bundle, entries: [culture] };
  const { item, page, run, notifications } = await setup(data);
  expect(await run(true)).toMatchObject({
    actions: { create: 2, protected: 0 },
  });
  const r1 = (await run()) as { actions: Record<string, number> };
  expect(notifications.warn.mock.calls).toEqual([]);
  expect(notifications.error.mock.calls).toEqual([]);
  expect(r1.actions.create).toBe(2);
  expect((await item.getDocuments())[0]).toMatchObject({
    flags: { tomeshare: { creatorReview: expect.any(Object) } },
  });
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
  const { openBundles } = await import("../apps/foundry-module/src/main.js");
  await openBundles();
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
it("shows a completion box naming the book and its compendiums after import", async () => {
  await setup();
  const dialogs: {
    title: string;
    content: string;
    buttons: Record<string, { callback?: (html: object) => void }>;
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
  const changeTab = vi.fn();
  (
    globalThis as unknown as Record<string, Record<string, unknown>>
  ).ui.sidebar = { changeTab };
  const { openBundles } = await import("../apps/foundry-module/src/main.js");
  await openBundles();
  const form = {
    find: (s: string) => ({
      val: () => (s.includes("file") ? "test.json" : "audit"),
    }),
  };
  await dialogs[0].buttons.import.callback?.(form);
  const box = dialogs.find((d) => d.title.includes("Import complete"));
  expect(box).toBeDefined();
  expect(box!.content).toContain("Synthetic");
  expect(box!.content).toContain(
    "items are available in the Compendium sidebar",
  );
  expect(box!.content).toContain("Items");
  expect(box!.content).toContain("Journal");
  expect(box!.content).toContain("Created 2");
  expect(box!.buttons.compendium.callback).toBeDefined();
  box!.buttons.compendium.callback!({});
  expect(changeTab).toHaveBeenCalledWith("compendium", "primary");
});
const table = {
  ...feature,
  kind: "table",
  results: [{ text: "One", weight: 1 }],
};
it("does not baseline a table missing persisted result IDs", async () => {
  const { tables, run } = await setup({ ...bundle, entries: [table] });
  expect(await run()).toBeUndefined();
  expect(await tables.getDocuments()).toMatchObject([
    { flags: { tomeshare: { baselineHash: null } } },
  ]);
});
const ref = (target: string, role = "reference") => ({
  role,
  target,
  name: "Target",
});
it("preflights partial dependencies before any write", async () => {
  const { run, item } = await setup({
    ...bundle,
    entries: [feature, { ...journal, links: [ref(culture.id)] }],
  });
  expect(await run(true)).toBeUndefined();
  expect(await run()).toBeUndefined();
  expect(item.importDocument).not.toHaveBeenCalled();
});
it("rejects player-readable journals even without links", async () => {
  const { page, run, item } = await setup();
  page.ownership.TRUSTED = "LIMITED";
  expect(await run()).toBeUndefined();
  expect(item.importDocument).not.toHaveBeenCalled();
});
it("resolves cycles once and revises links to unchanged documents", async () => {
  const first = {
    ...journal,
    links: [ref(culture.id), ref(feature.id, "optional")],
  };
  const second = { ...journal, id: culture.id, links: [ref(journal.id)] };
  const { page, run, notifications } = await setup({
    ...bundle,
    entries: [first, second],
  });
  expect(await run()).toMatchObject({ ok: true });
  expect(notifications.warn).toHaveBeenCalledWith(
    expect.stringContaining("optional"),
  );
  const pages = await page.getDocuments();
  expect(JSON.stringify(pages[0]?.pages)).toContain(
    "@UUID[Compendium.world.audit-journalentry.JournalEntry.actual1]",
  );
  expect(await run()).toMatchObject({ actions: { unchanged: 2 } });
  first.links = [ref(journal.id)];
  expect(await run()).toMatchObject({ actions: { update: 1 } });
  expect(JSON.stringify(pages[0]?.pages)).not.toContain("actual1");
});
it("uses the section folder and preserves page order", async () => {
  const { page, run } = await setup();
  Object.assign(page, { folders: new Map() });
  const create = vi.fn(async (data: object) => ({ ...data, id: "folder1" }));
  vi.stubGlobal("Folder", { create });
  expect(await run()).toMatchObject({ ok: true });
  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({ name: "Demo", sort: 100000, sorting: "m" }),
    { pack: page.collection },
  );
  expect(await page.getDocuments()).toMatchObject([
    { folder: "folder1", sort: 100000 },
  ]);
});
it("allows Foundry page timestamps to change when linking without losing replay stability", async () => {
  const { run, page } = await setup({
    ...bundle,
    entries: [{ ...journal, links: [ref(journal.id)] }],
  });
  const save = page.importDocument.getMockImplementation()!;
  page.importDocument.mockImplementation(async (d) =>
    save(
      Object.assign(d, {
        toObject: () => JSON.parse(JSON.stringify(d)),
        update: async (delta: { pages?: object[] }) => {
          if (delta.pages)
            Object.assign(delta.pages[0]!, { _stats: { modifiedTime: 123 } });
          Object.assign(d, delta);
          return d;
        },
      }),
    ),
  );
  expect(await run()).toMatchObject({ ok: true });
  expect(await run()).toMatchObject({ actions: { unchanged: 1 } });
});
it("fails closed if a page update is lost", async () => {
  const { page, run } = await setup({
    ...bundle,
    entries: [{ ...journal, links: [ref(journal.id)] }],
  });
  const save = page.importDocument.getMockImplementation()!;
  page.importDocument.mockImplementation(async (doc) =>
    save(
      Object.assign(doc, {
        update: async (delta: object) => {
          if (!("pages" in delta)) Object.assign(doc, delta);
          return doc;
        },
      }),
    ),
  );
  expect(await run()).toBeUndefined();
  expect(await page.getDocuments()).toMatchObject([
    { flags: { tomeshare: { baselineHash: null } } },
  ]);
});
it("checks persisted table revisions before stamping", async () => {
  const row = { text: "Old", weight: 1 };
  const { tables, run } = await setup({
    ...bundle,
    entries: [{ ...table, results: [row] }],
  });
  const save = tables.importDocument.getMockImplementation()!;
  tables.importDocument.mockImplementation(async (doc) => {
    (doc as { results: { _id: string }[] }).results[0]!._id = "stored";
    return save(doc);
  });
  expect(await run()).toMatchObject({ ok: true });
  row.text = "New";
  expect(await run()).toMatchObject({ actions: { update: 1 } });
  expect(await tables.getDocuments()).toMatchObject([
    { results: [{ _id: "stored", name: "New" }] },
  ]);
  row.text = "Lost";
  const doc = (await tables.getDocuments())[0]!;
  doc.update = async (delta: object) => {
    Object.assign(doc, delta);
    if ("results" in delta)
      (doc.results as { weight: number }[])[0]!.weight = 9;
    return doc;
  };
  expect(await run()).toBeUndefined();
});
it("binds the canonical culture journal rather than the companion item", async () => {
  const { page, run } = await setup({
    ...bundle,
    entries: [{ ...journal, links: [ref(culture.id)] }, culture],
  });
  expect(await run()).toMatchObject({ ok: true });
  expect(JSON.stringify((await page.getDocuments())[0]?.pages)).toContain(
    "@UUID[Compendium.world.audit-journalentry.JournalEntry.actual1]",
  );
});
it("P26.2b links a required reference to a protected target instead of aborting", async () => {
  const hub = {
    ...journal,
    id: "2".repeat(16),
    name: "Lore Hub",
    links: [ref("5".repeat(16))],
  };
  const target = {
    ...feature,
    kind: "journal",
    id: "5".repeat(16),
    name: "Lore Target",
  };
  const data = { ...bundle, entries: [hub, target] };
  const { page, run } = await setup(data);
  expect(await run()).toMatchObject({ ok: true });
  // User edits turn the referenced page into embedded children the plan
  // cannot re-bind: it is protected from rewrite but still a real document,
  // so the linking hub must bind to it rather than fail the whole import.
  const docs = await page.getDocuments();
  const live = docs.find((d) => d.name === "Lore Target");
  if (!live) throw Error("referenced document missing after first import");
  live.pages = [{ name: "Session notes", text: { content: "kept" } }];
  data.entries = [
    hub,
    { ...target, body: [{ type: "paragraph", text: "Changed" }] },
  ];
  const res = await run();
  expect(res).toMatchObject({ ok: true });
  expect(
    JSON.stringify(
      (await page.getDocuments()).find((d) => d.name === "Lore Hub")?.pages,
    ),
  ).toContain("@UUID[Compendium.world.audit-journalentry.JournalEntry.");
});
it("blocks a tagged restricted item in a shared pack", async () => {
  const { item, run } = await setup({
    ...bundle,
    entries: [{ ...feature, tags: ["gm-only"] }],
  });
  item.ownership.PLAYER = "OBSERVER";
  expect(await run()).toBeUndefined();
});
it("resolves a second clean destination without cached UUIDs", async () => {
  const { page, item } = await setup({
    ...bundle,
    entries: [{ ...journal, links: [ref(feature.id)] }, feature],
  });
  page.collection = "world.fresh-journalentry";
  item.collection = "world.fresh";
  const save = item.importDocument.getMockImplementation()!;
  item.importDocument.mockImplementation(async (doc) =>
    Object.assign(await save(doc), { id: "freshItem" }),
  );
  const { runImport } = await import("../apps/foundry-module/src/main.js");
  expect(await runImport("test.json", "fresh")).toMatchObject({ ok: true });
  expect(JSON.stringify((await page.getDocuments())[0]?.pages)).toContain(
    "@UUID[Compendium.world.fresh.Item.freshItem]",
  );
});
it("P25.4 imports independent books, compares printed content and replays Core in place", async () => {
  const { item } = await setup();
  const { catalog } = await import("../apps/foundry-module/src/creator.js");
  const { localInput } = await import("../apps/foundry-module/src/input.js");
  const { __tomeshareImport: load, game } = globalThis as typeof globalThis & {
    __tomeshareImport(input: unknown, slug: string): Promise<unknown>;
    game: { packs: unknown; system: object };
  };
  const packs = [
    pack("world.tomeshare-core", "Item"),
    pack("world.tomeshare-keepers", "Item"),
  ];
  game.system = { id: "dnd5e" };
  game.packs = Object.assign(packs, {
    get: (key: string) => packs.find((p) => p.collection === key),
  });
  const packImport = new Map(packs.map((p) => [p, p.importDocument]));
  for (const p of packs)
    Object.assign(p, {
      visible: true,
      testUserPermission: () => true,
      getIndex: async () =>
        (await p.getDocuments()).map((d) => ({ ...d, _id: d.id })),
      importDocument: vi.fn(async (doc: object) => {
        const saved = await packImport.get(p)!(doc);
        return Object.assign(saved, { id: "a".repeat(16) });
      }),
    });
  async function source(title: string, digit: string, text = "Sample") {
    const book = { title, fingerprint: digit.repeat(64) };
    return localInput({
      ...bundle,
      book,
      bundleId: digit.repeat(16),
      entries: [
        {
          ...feature,
          id: digit.repeat(16),
          provenance: { ...feature.provenance, book },
          body: [{ type: "paragraph", text }],
        },
      ],
    });
  }
  const core = await source("Core", "a");
  const keepers = await source("Keepers", "b");
  const rows = () => catalog({ isOwner: true, type: "character" });
  expect(await load(core, "")).toMatchObject({
    slug: "tomeshare-core",
    actions: { create: 1 },
  });
  expect(await load(keepers, "")).toMatchObject({
    slug: "tomeshare-keepers",
    actions: { create: 1 },
  });
  expect(item.importDocument).not.toHaveBeenCalled();
  expect(await rows()).toMatchObject(
    ["a", "b"].map((c) => ({
      book: c.repeat(16),
      entry: c.repeat(16),
      duplicate: true,
      revision: false,
    })),
  );
  expect(await load(await source("Keepers", "b", "Changed"), "")).toMatchObject(
    { actions: { update: 1 } },
  );
  expect(await load(core, "")).toMatchObject({ actions: { unchanged: 1 } });
  expect(await rows()).toMatchObject(
    ["a", "b"].map((c) => ({
      book: c.repeat(16),
      duplicate: false,
      revision: true,
    })),
  );
});

async function setup(data: object = bundle) {
  vi.resetModules();
  const item = pack("world.audit", "Item"),
    page = pack("world.audit-journalentry", "JournalEntry");
  const notifications = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("ui", { notifications });
  const tables = pack("world.audit-rolltable", "RollTable");
  vi.stubGlobal("game", { user: { isGM: true }, packs: [item, page, tables] });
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
  vi.stubGlobal("CONFIG", {
    Item: config,
    JournalEntry: config,
    RollTable: config,
  });
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify(data)));
  const element = () => {
    const e = { style: {}, onclick: null };
    Object.assign(e, {
      setAttribute: () => {},
      append: () => {},
      remove: () => {},
      textContent: "",
    });
    return e;
  };
  vi.stubGlobal("document", {
    querySelector: () => null,
    createElement: element,
    body: { append: () => {}, remove: () => {} },
  });
  vi.stubGlobal("Hooks", {
    on: (name: string, ready: () => void) => {
      if (name === "ready") queueMicrotask(ready);
    },
  });
  await import("../apps/foundry-module/src/main.js");
  return {
    item,
    page,
    tables,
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
it("prunes documents the current plan no longer produces, keeping foreign bundles", async () => {
  const extra = { ...journal, id: "0000000000000009", name: "Retired Lore" };
  const data = { ...bundle, entries: [feature, journal, extra] };
  const { run, page } = await setup(data);
  expect(await run()).toMatchObject({ actions: { create: 3 } });
  // Drop `extra` from the bundle: its document becomes stale output while
  // the journal pack keeps receiving the surviving entry.
  data.entries = [feature, journal];
  await page.importDocument({
    _id: "foreign",
    id: "foreign",
    flags: {
      tomeshare: { entryId: "x9", bundleId: "f".repeat(16) },
    },
  } as never);
  expect(await run(true)).toMatchObject({
    actions: { unchanged: 2, removed: 1 },
  });
  expect(page.deleteAll?.mock.calls.length ?? 0).toBe(0);
  const r = (await run()) as { actions: Record<string, number> };
  expect(r.actions).toMatchObject({
    create: 0,
    update: 0,
    unchanged: 2,
    removed: 1,
  });
  const remaining = (await page.getDocuments()).map((d) => d._id ?? d.id);
  expect(remaining).toContain("foreign");
  expect(remaining.length).toBe(2);
  // A replay after pruning converges with nothing left to remove.
  expect(await run()).toMatchObject({ actions: { unchanged: 2, removed: 0 } });
});
const gear = {
  kind: "equipment",
  id: "0000000000000010",
  name: "Fakeblade",
  summary: [],
  body: [],
  tags: [],
  provenance: { book, pages: [{ start: 1 }], sectionPath: [] },
  warnings: [],
  automation: { enabled: false, payload: [] },
  links: [],
  category: "weapon",
  price: "5 s",
  burden: "1 lb.",
  columns: { damage: "1d6 slashing", proficiency: "Simple Melee" },
};
it("prunes a stale gear JournalEntry even though the Item it replaced shares its entryId", async () => {
  const data = { ...bundle, entries: [{ ...journal, id: gear.id }] };
  const { run, page, item } = await setup(data);
  // Establish the old journal's persisted baseline before remapping to an Item.
  expect(await run()).toMatchObject({ actions: { create: 1 } });
  expect(await page.getDocuments()).toHaveLength(1);
  vi.stubGlobal(
    "fetch",
    async () => new Response(JSON.stringify({ ...bundle, entries: [gear] })),
  );
  expect(await run()).toMatchObject({ actions: { create: 1, removed: 1 } });
  expect(await page.getDocuments()).toHaveLength(0);
  expect(await item.getDocuments()).toHaveLength(1);
  expect(await run()).toMatchObject({ actions: { unchanged: 1, removed: 0 } });
});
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
it("uses indexed reads and resumes after cancellation without duplicating writes", async () => {
  const { item, page, run } = await setup();
  const { runImport } = await import("../apps/foundry-module/src/main.js");
  const ctl = new AbortController();
  const save = item.importDocument.getMockImplementation()!;
  item.importDocument.mockImplementation(async (d) => {
    const saved = await save(d);
    ctl.abort();
    return saved;
  });
  expect(
    await runImport("test.json", "audit", { signal: ctl.signal }),
  ).toMatchObject({ cancelled: true });
  expect(page.importDocument).not.toHaveBeenCalled();
  expect(await run()).toMatchObject({ actions: { unchanged: 1, create: 1 } });
  expect(item.getDocuments).not.toHaveBeenCalled();
  expect(item.importDocument).toHaveBeenCalledTimes(1);
});
it("quarantines a lost create acknowledgement rather than stamping or duplicating it", async () => {
  const { item, run } = await setup({ ...bundle, entries: [feature] });
  const save = item.importDocument.getMockImplementation()!;
  item.importDocument.mockImplementationOnce(async (d) => {
    await save(d);
    throw Error("lost");
  });
  expect(await run()).toBeUndefined();
  expect(await run()).toMatchObject({ actions: { protected: 1, create: 0 } });
  expect(item.importDocument).toHaveBeenCalledTimes(1);
});
it("preserves the P16 source-only hash for journal equipment", async () => {
  const entry = { ...feature, kind: "equipment", columns: {} };
  const data = { ...bundle, entries: [entry] };
  const { page, run } = await setup(data);
  const { validateBundle } = await import("@tomeshare/schema");
  const parsed = validateBundle(data);
  if (!parsed.ok) throw Error("bad fixture");
  const { digest } = await import("../apps/foundry-module/src/revisions.js");
  await run();
  const [doc] = await page.getDocuments();
  expect(doc?.flags).toMatchObject({
    tomeshare: {
      contentHash: await digest((parsed.data as typeof data).entries[0]),
    },
  });
});
it("reports monotonic percentages including link and replay, with 100 only after verification", async () => {
  await setup({
    ...bundle,
    entries: [culture, { ...journal, links: [ref(journal.id)] }],
  });
  const { runImport } = await import("../apps/foundry-module/src/main.js");
  for (const replay of [false, true]) {
    const seen: number[] = [];
    const r = await runImport("test.json", "audit", {
      onProgress: ({ percent }: { percent: number }) => seen.push(percent),
    });
    expect(r?.ok).toBe(true);
    expect(seen[0]).toBe(0);
    expect(seen.at(-1)).toBe(100);
    expect(seen.filter((v) => v === 100)).toHaveLength(1);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    if (!replay) expect(seen.some((v) => v > 25 && v < 99)).toBe(true);
  }
});
it("stamps the world's game system on a successful import of a registered book", async () => {
  const data = {
    ...bundle,
    book: { ...book, title: "Keepers of the Elven Rings" },
  };
  const { run } = await setup(data);
  const game = (globalThis as unknown as { game: Record<string, unknown> })
    .game;
  const set = vi.fn();
  game.settings = { get: () => ({}), set };
  // A dry run previews but never enables a system's sheet rules.
  await run(true);
  expect(set).not.toHaveBeenCalledWith("tomeshare-import", "system", "lotr5e");
  expect(await run()).toMatchObject({
    actions: { create: 2 },
    systemName: "The Lord of the Rings 5e",
    systemRulesChanged: true,
  });
  expect(set).toHaveBeenCalledWith("tomeshare-import", "system", "lotr5e");
});
