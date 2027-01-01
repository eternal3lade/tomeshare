import { createHash } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";

const feature = "1".repeat(16),
  journal = "2".repeat(16);
function source(text = "Revised", corrupt = false) {
  const book = { fingerprint: "a".repeat(64), title: "Synthetic" };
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
      body: [{ type: "paragraph", text: i ? text : "Target" }],
      ...(i
        ? { links: [{ role: "reference", target: feature, name: "Target" }] }
        : {}),
    };
    const raw = JSON.stringify({
      ...header,
      bundleId: chunkId,
      entries: [entry],
    });
    files.set(
      `chunk-${chunkId}.json`,
      i && corrupt ? raw.replace("Revised", "Damaged") : raw,
    );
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
      libraryKey: "3".repeat(16),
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
  name: string;
  flags: { tomeshare: { entryId: string; baselineHash: string | null } };
  pages?: { _id: string; text: { content: string } }[];
};
const disk = () => ({
  rows: [] as Row[],
  storage: {} as Record<string, string>,
});
type Disk = ReturnType<typeof disk>;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const chapter = (d: Disk) =>
  d.rows.find((r) => r.flags.tomeshare.entryId === journal)!;
const page = (d: Disk) => chapter(d).pages![0]!;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Only JSON survives a restart. Every index/document read returns a detached
// snapshot; mutating a client object cannot commit a write or fix a lost ack.
async function boot(saved = disk(), files = source(), fault = "") {
  vi.resetModules();
  const d = clone(saved);
  const writes: string[] = [];
  const notifications = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const storage = d.storage;
  vi.stubGlobal("localStorage", {
    get length() {
      return Object.keys(storage).length;
    },
    key: (i: number) => Object.keys(storage)[i] ?? null,
    getItem: (k: string) => storage[k] ?? null,
    setItem: (k: string, v: string) => {
      storage[k] = String(v);
    },
    removeItem: (k: string) => {
      delete storage[k];
    },
  });
  function commit(kind: string, row: Row) {
    const cut = (side: string) => {
      if (
        row.flags.tomeshare.entryId === journal &&
        fault === `${side} ${kind}`
      )
        throw Error(`interrupted ${fault}`);
    };
    cut("before");
    const at = d.rows.findIndex((r) => r._id === row._id);
    d.rows[at < 0 ? d.rows.length : at] = clone(row);
    writes.push(kind);
    cut("after");
    return new Doc(clone(row));
  }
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
    async update(delta: Partial<Row>) {
      const current = clone(d.rows.find((r) => r._id === this.id)!);
      const next = { ...current, ...clone(delta) };
      if (delta.pages) {
        // Foundry appends unbound children instead of replacing the array.
        const pages = current.pages!;
        for (const p of clone(delta.pages)) {
          const old = pages.find((c) => c._id === p._id);
          if (old) Object.assign(old, p);
          else pages.push({ ...p, _id: p._id || `page${pages.length}` });
        }
        next.pages = pages;
      }
      return commit(
        delta.pages
          ? delta.flags
            ? "child update"
            : "links"
          : "baseline stamp",
        next,
      );
    }
  }
  function pack(documentName: string, collection: string) {
    return {
      documentName,
      collection,
      metadata: { packageType: "world" },
      ownership: { PLAYER: "NONE", TRUSTED: "NONE" },
      getIndex: async () =>
        new Map(
          d.rows
            .filter(
              (r) => Boolean(r.pages) === (documentName === "JournalEntry"),
            )
            .map((r) => [r._id, { _id: r._id, flags: clone(r.flags) }]),
        ),
      getDocument: async (id: string) =>
        new Doc(clone(d.rows.find((r) => r._id === id)!)),
      importDocument: async (doc: Doc) => {
        const row = doc.toObject();
        row._id = `doc${d.rows.length}`;
        row.pages?.forEach((p, i) => {
          p._id = `page${i}`;
        });
        return commit("create", row);
      },
      deleteAll: async (query: { _id: { $in: string[] } }) => {
        const drop = new Set(query._id.$in);
        const before = d.rows.length;
        const kept = d.rows.filter((r) => !drop.has(r._id));
        d.rows.length = 0;
        d.rows.push(...kept);
        writes.push("delete");
        return before - kept.length;
      },
    };
  }
  const config = { documentClass: Doc };
  vi.stubGlobal("CONFIG", { Item: config, JournalEntry: config });
  vi.stubGlobal("game", {
    world: { id: "synthetic" },
    user: { isGM: true },
    packs: [
      pack("Item", "world.audit"),
      pack("JournalEntry", "world.audit-journalentry"),
    ],
  });
  vi.stubGlobal("Hooks", { on: vi.fn() });
  vi.stubGlobal("ui", { notifications });
  vi.stubGlobal(
    "fetch",
    async (url: string) => new Response(files.get(url.split("/").pop()!)),
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { runImport } = await import("../apps/foundry-module/src/main.js");
  const run = (onProgress?: (event: { phase: string }) => void) =>
    runImport("manifest.json", "audit", { onProgress });
  return { d, writes, notifications, run };
}

async function interrupted(fault: string) {
  let initial = disk();
  if (fault.endsWith("child update")) {
    const seed = await boot(initial, source("Original"));
    expect(await seed.run()).toMatchObject({
      ok: true,
      actions: { create: 2 },
    });
    initial = seed.d;
  }
  const first = await boot(initial, source(), fault);
  expect(await first.run()).toBeUndefined();
  expect(first.notifications.error).toHaveBeenCalledWith(
    expect.stringContaining(`interrupted ${fault}`),
  );
  return first.d;
}

const cuts = ["create", "child update", "links", "baseline stamp"].flatMap(
  (kind) => [`before ${kind}`, `after ${kind}`],
);
it.each(cuts)(
  "reload %s: converge or explicitly protect the ambiguous write",
  async (fault) => {
    const saved = await interrupted(fault);
    const retry = await boot(saved);
    const result = await retry.run();
    expect(result).toMatchObject({ ok: true });
    expect(retry.d.rows.map((r) => r.flags.tomeshare.entryId)).toEqual([
      feature,
      journal,
    ]);
    expect(chapter(retry.d)._id).toBe("doc1");
    expect(chapter(retry.d).pages?.map((p) => p._id)).toEqual(["page0"]);
    expect(page(retry.d).text.content).toContain("Revised");
    const protectedCount = result!.actions.protected;
    if (protectedCount) {
      expect(protectedCount).toBe(1);
      expect(retry.notifications.warn).toHaveBeenCalledWith(
        expect.stringContaining(journal),
      );
      expect(retry.d.rows).toEqual(saved.rows);
    } else {
      expect(page(retry.d).text.content.match(/@UUID\[[^\]]+\]/g)).toEqual([
        "@UUID[Compendium.world.audit.Item.doc0]",
      ]);
      expect(chapter(retry.d).flags.tomeshare.baselineHash).toMatch(
        /^[a-f0-9]{64}$/,
      );
    }
    const again = await boot(retry.d);
    expect(await again.run()).toMatchObject({
      ok: true,
      actions: { unchanged: 2 - protectedCount, protected: protectedCount },
    });
    expect(again.writes).toEqual([]);
  },
);

it.each(cuts.filter((c) => c !== "before create"))(
  "preserves GM edits across reload %s and another revision",
  async (fault) => {
    const saved = await interrupted(fault);
    page(saved).text.content += " GM annotation";
    chapter(saved).name = "GM title";
    for (const files of [source(), source("Later")]) {
      const retry = await boot(saved, files);
      expect(await retry.run()).toMatchObject({
        ok: true,
        actions: { protected: 1 },
      });
      expect(retry.d.rows).toEqual(saved.rows);
      expect(retry.writes).toEqual([]);
      saved.storage = retry.d.storage;
    }
  },
);

it("rejects a changed manifest without consuming the old recovery state", async () => {
  const saved = await interrupted("before links");
  const stale = await boot(saved, source("Changed"));
  expect(await stale.run()).toBeUndefined();
  expect(stale.notifications.error).toHaveBeenCalledWith(
    expect.stringMatching(/stale checkpoint/i),
  );
  expect(stale.d).toEqual(saved);
  expect(stale.writes).toEqual([]);
  expect(await (await boot(stale.d)).run()).toMatchObject({ ok: true });
});

it("rejects an overlapping writer while the first holds the write phase", async () => {
  const client = await boot();
  let second: ReturnType<typeof client.run> | undefined;
  const first = await client.run(({ phase }) => {
    if (phase === "features") second ??= client.run();
  });
  expect(second).toBeDefined();
  expect(await second).toBeUndefined();
  expect(client.notifications.warn).toHaveBeenCalledWith(
    expect.stringMatching(/already running/i),
  );
  expect(first).toMatchObject({ ok: true, actions: { create: 2 } });
  expect(client.d.rows.map((r) => r.flags.tomeshare.entryId)).toEqual([
    feature,
    journal,
  ]);
});

it.each([false, true])(
  "preflights corrupt final chunk before writes (resume=%s)",
  async (resume) => {
    const saved = resume ? await interrupted("before links") : disk();
    const bad = await boot(saved, source("Revised", true));
    expect(await bad.run()).toBeUndefined();
    expect(bad.notifications.error).toHaveBeenCalledWith(
      expect.stringContaining("digest mismatch"),
    );
    expect(bad.writes).toEqual([]);
    expect(bad.d.rows).toEqual(saved.rows);
    expect(await (await boot(bad.d)).run()).toMatchObject({
      ok: true,
      actions: { protected: 0 },
    });
  },
);
