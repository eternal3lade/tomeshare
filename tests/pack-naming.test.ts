import { createHash } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";

async function loadMain() {
  if (!globalThis.Hooks) vi.stubGlobal("Hooks", { on: vi.fn(), once: vi.fn() });
  if (!globalThis.game) vi.stubGlobal("game", { packs: [], user: {} });
  return import("../apps/foundry-module/src/main.js");
}

const feature = "1".repeat(16),
  journal = "2".repeat(16),
  libraryKey = "3".repeat(16);

function source(title = "Synthetic") {
  const book = {
    fingerprint: "a".repeat(64),
    title,
    edition: "one",
  };
  const header = {
    synthetic: true,
    schemaVersion: 1,
    book,
    generatedAt: "2026-01-01T00:00:00.000Z",
  };
  const files = new Map<string, string>();
  const chunks = [feature, journal].map((id, i) => {
    const chunkId = String(i + 4).repeat(16);
    const entry = {
      id,
      name: i ? "Chapter" : "Target",
      kind: i ? "journal" : "feature",
      provenance: { book, pages: [{ start: 1 }], sectionPath: ["Synthetic"] },
      body: [{ type: "paragraph", text: i ? "Chapter" : "Target" }],
      ...(i
        ? { links: [{ role: "reference", target: feature, name: "Target" }] }
        : {}),
    };
    const raw = JSON.stringify({
      ...header,
      bundleId: chunkId,
      entries: [entry],
    });
    files.set(`chunk-${chunkId}.json`, raw);
    return {
      chunkId,
      entries: [id],
      bytes: Buffer.byteLength(raw),
      digest: createHash("sha256").update(raw).digest("hex"),
    };
  });
  files.set(
    "manifest.json",
    JSON.stringify({
      ...header,
      manifestVersion: 1,
      libraryKey,
      profileVersion: "1",
      mapperVersion: "1",
      counts: { chunks: 2, entries: 2 },
      chunks,
    }),
  );
  return files;
}

type Row = {
  _id: string;
  pack: string;
  flags: { tomeshare: Record<string, unknown> };
  pages?: unknown[];
};
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function boot(preset: string[], filed = false, title = "Synthetic") {
  vi.resetModules();
  const rows: Row[] = [];
  const configured: [string, unknown][] = [];
  const created: { name: string; type: string }[] = [];
  const deleted: string[] = [];
  // Legacy hash-named packs from earlier builds hold foreign-looking ids.
  if (preset.length)
    rows.push({
      _id: "legacy1",
      pack: preset[0],
      flags: {
        tomeshare: { entryId: "9".repeat(16), bundleId: libraryKey },
      },
    });

  class Doc {
    constructor(readonly data: Row) {}
    get id() {
      return this.data._id;
    }
    get flags() {
      return this.data.flags;
    }
    toObject() {
      return clone(this.data);
    }
    async update(delta: Record<string, unknown>) {
      const cur = rows.find((r) => r._id === this.id)!;
      const d = delta as {
        pages?: { _id?: string }[];
        flags?: Record<string, unknown>;
      };
      if (d.pages) {
        const pages = (cur.pages ?? []) as { _id?: string }[];
        for (const p of clone(d.pages)) {
          const old = pages.find((c) => c._id === p._id);
          if (old) Object.assign(old, p);
          else pages.push({ ...p, _id: p._id || `page${pages.length}` });
        }
        cur.pages = pages;
      }
      if (d.flags) cur.flags = d.flags as Row["flags"];
      return new Doc(clone(cur));
    }
  }
  const isJournal = (r: Row) => Boolean(r.pages);
  function pack(documentName: string, collection: string, legacy = false) {
    const mine = (r: Row) => r.pack === collection;
    let packFolder: unknown = filed && !legacy ? "preexisting" : null;
    return {
      documentName,
      collection,
      metadata: { packageType: "world" },
      ownership: { PLAYER: legacy ? "OBSERVER" : "NONE", TRUSTED: "NONE" },
      getIndex: async ({ fields }: { fields?: string[] } = {}) =>
        new Map(
          rows
            .filter(mine)
            // Foundry omits fields not explicitly requested (dotted
            // flags.* paths count); a stub that always returns flags would
            // hide getIndex() misuse.
            .map((r) => [
              r._id,
              {
                _id: r._id,
                ...(fields?.some((f) => String(f).split(".")[0] === "flags")
                  ? { flags: clone(r.flags) }
                  : {}),
              },
            ]),
        ),
      getDocument: async (id: string) => {
        const row = rows.find((r) => mine(r) && r._id === id);
        return row ? new Doc(clone(row)) : null;
      },
      importDocument: async (doc: Doc) => {
        const row = doc.toObject();
        row._id = `doc${rows.length}`;
        row.pack = collection;
        rows.push(row);
        return new Doc(clone(row));
      },
      deleteAll: async () => 0,
      get folder() {
        return packFolder;
      },
      configure: async ({ folder }) => {
        configured.push([collection, folder]);
        packFolder = folder;
      },
      ...(legacy
        ? {
            // CompendiumCollection's own delete API; the inherited
            // DirectoryCollection#delete(id) is what the module used to call.
            deleteCompendium: async () => {
              deleted.push(collection);
            },
          }
        : {}),
    };
  }
  void isJournal;
  const config = { documentClass: Doc };
  vi.stubGlobal("CONFIG", { Item: config, JournalEntry: config });
  vi.stubGlobal("Folder", {
    create: async ({ name, type, color }: Record<string, string>) => {
      created.push({ name, type, color });
      return { id: "folder1", name };
    },
  });
  vi.stubGlobal("game", {
    world: { id: "synthetic" },
    user: { isGM: true },
    folders: [],
    packs: [
      pack(
        "Item",
        title === "Synthetic"
          ? "world.tomeshare-synthetic"
          : "world.tomeshare-keepers-elven-rings",
      ),
      pack(
        "JournalEntry",
        title === "Synthetic"
          ? "world.tomeshare-synthetic-journalentry"
          : "world.tomeshare-keepers-elven-rings-journalentry",
      ),
      ...(preset.length
        ? [
            pack("Item", preset[0], true),
            pack("JournalEntry", `${preset[0]}-journalentry`, true),
          ]
        : []),
    ],
  });
  vi.stubGlobal("Hooks", { on: vi.fn(), once: vi.fn() });
  vi.stubGlobal("ui", {
    notifications: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  });
  vi.stubGlobal(
    "fetch",
    async (url: string) =>
      new Response(source(title).get(url.split("/").pop()!)),
  );
  vi.spyOn(console, "error").mockImplementation((...a) => {
    if (process.env.TS_DEBUG) console.log("CAP", ...a);
  });
  const { runImport } = await import("../apps/foundry-module/src/main.js");
  return {
    rows,
    deleted,
    configured,
    created,
    run: () => runImport("manifest.json", undefined),
  };
}

it("derives book slugs that are lowercase, word-safe and capped", async () => {
  const { bookSlug } = await loadMain();
  expect(
    bookSlug({
      title: "The Lord of the Rings Roleplaying Core Rulebook",
      libraryKey,
    }),
  ).toBe("tomeshare-lord-of-the-rings-roleplaying-core-rulebook");
  expect(
    bookSlug({ title: "Goblins of the Misty Mountains", libraryKey }),
  ).toBe("tomeshare-goblins-of-the-misty-mountains");
  expect(bookSlug({ title: "  !!! ", libraryKey })).toBe(
    `tomeshare-${libraryKey.slice(0, 12)}`,
  );
  const long = bookSlug({
    title:
      "The Extremely Long Supplement Of Everlasting Darkness And Unfinished Tales Of Durin",
    libraryKey,
  });
  expect(long.length).toBeLessThanOrEqual("tomeshare-".length + 48);
  expect(long).not.toMatch(/-$/); // never ends mid-word
});

it("imports under the book slug and retires hash-named legacy packs", async () => {
  const { rows, deleted, configured, created, run } = await boot([
    "world.tomeshare-33333333",
  ]);
  const result = await run();
  if (process.env.TS_DEBUG)
    console.log(
      "RES",
      JSON.stringify({
        slug: result.slug,
        retired: result.retiredPacks,
        actions: result.actions,
      }),
    );
  expect(result).toMatchObject({
    ok: true,
    slug: "world.tomeshare-synthetic".replace("world.", ""),
    retiredPacks: [
      "world.tomeshare-33333333",
      "world.tomeshare-33333333-journalentry",
    ],
  });
  expect(deleted).toEqual([
    "world.tomeshare-33333333",
    "world.tomeshare-33333333-journalentry",
  ]);
  expect(result.filedPacks).toEqual([
    "world.tomeshare-synthetic",
    "world.tomeshare-synthetic-journalentry",
  ]);
  expect(created).toEqual([
    { name: "Synthetic", type: "Compendium", color: "#1b5e20" },
  ]);
  expect(configured.map(([c]) => c)).toEqual([
    "world.tomeshare-synthetic",
    "world.tomeshare-synthetic-journalentry",
  ]);
  const written = rows.filter((r) => r.pack === "world.tomeshare-synthetic");
  expect(written.length).toBeGreaterThan(0);
  expect(written.every((r) => r.flags.tomeshare.bundleId === libraryKey)).toBe(
    true,
  );
});

it("keeps legacy packs that hold documents from another book", async () => {
  const { rows, deleted, run } = await boot(["world.tomeshare-44444444"]);
  rows[0].flags.tomeshare.bundleId = "f".repeat(16);
  const result = await run();
  expect(result.ok).toBe(true);
  expect(deleted).toEqual(["world.tomeshare-44444444-journalentry"]);
});

it("leaves packs the GM already filed by hand", async () => {
  const { configured, run } = await boot([], true);
  const result = await run();
  expect(result.ok).toBe(true);
  expect(configured).toEqual([]);
  expect(result.filedPacks).toEqual([]);
});

it("files registered books in the shared LOTR folder with a separate Keepers slug", async () => {
  const title = "Keepers of the Elven Rings";
  const { created, run } = await boot([], false, title);
  const result = await run();
  expect(result?.slug).toBe("tomeshare-keepers-elven-rings");
  expect(created[0]?.name).toBe("The LOTR Roleplaying 5E");
});

it("labels packs with the book short name, never the importer name", async () => {
  const { packLabelFor } = await loadMain();
  const core = "The Lord of the Rings Roleplaying Core Rulebook";
  expect(packLabelFor(core, "Item")).toBe("Core");
  expect(packLabelFor(core, "JournalEntry")).toBe("Core - Journals");
  expect(packLabelFor(core, "Actor")).toBe("Core - Adversaries");
  expect(packLabelFor(core, "RollTable")).toBe("Core - Roll Tables");
  expect(packLabelFor("Keepers of the Elven Rings", "JournalEntry")).toBe(
    "Keepers of the Elven Rings - Journals",
  );
  // Unregistered books keep their own title (series prefix stripped).
  expect(
    packLabelFor(
      "The Lord of the Rings Roleplaying Goblins of the Misty Mountains",
      "Actor",
    ),
  ).toBe("Goblins of the Misty Mountains - Adversaries");
  expect(packLabelFor("Synthetic", "Item")).toBe("Synthetic");
});
