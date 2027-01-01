// Run against existing dist. Synthetic transport + in-memory destination, not Foundry.
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const started = performance.now();
const baselineRSS = process.memoryUsage.rss();
const MiB = 1024 * 1024;
const entries = 6400,
  width = 25;
const book = { fingerprint: "a".repeat(64), title: "Synthetic" };
const generatedAt = new Date().toISOString();
const id = (n) => n.toString(16).padStart(16, "0");
const kindOf = (n) => ["feature", "journal", "feature", "table"][n % 4];
const nameOf = (n) => `Synthetic ${n}`;
function generate(i) {
  const rows = [];
  for (let n = i * width; n < Math.min(entries, (i + 1) * width); n++) {
    const kind = kindOf(n);
    const target = (n + 26) % entries; // table in a different chunk
    const row = {
      id: id(n),
      kind,
      name: nameOf(n),
      provenance: { book, pages: [{ start: 1 }], sectionPath: ["Demo"] },
      body:
        n === 1
          ? Array.from({ length: 8 }, () => ({
              type: "paragraph",
              text: "x".repeat(131072),
            }))
          : [{ type: "paragraph", text: "sample" }],
    };
    if (kind === "journal")
      row.links = [
        { role: "reference", target: id(target), name: nameOf(target) },
      ];
    if (kind === "table") {
      row.formula = "1d2";
      row.results = [{ text: "First" }, { text: "Second" }];
    }
    rows.push(row);
  }
  return {
    schemaVersion: 1,
    synthetic: true,
    bundleId: id(i),
    book,
    generatedAt,
    entries: rows,
  };
}
// Keep only metadata between requests; regenerate one chunk per fetch.
const edges = [];
const chunks = Array.from({ length: Math.ceil(entries / width) }, (_, i) => {
  const b = generate(i),
    text = JSON.stringify(b);
  for (const row of b.entries) {
    if (row.links) edges.push({ from: row.id, to: row.links[0].target });
    if (row.id === id(1))
      assert(
        row.body.reduce(
          (sum, block) => sum + Buffer.byteLength(block.text),
          0,
        ) >= MiB,
      );
  }
  return {
    chunkId: b.bundleId,
    entries: b.entries.map((e) => e.id),
    bytes: Buffer.byteLength(text),
    digest: createHash("sha256").update(text).digest("hex"),
  };
});
const manifest = {
  synthetic: true,
  manifestVersion: 1,
  schemaVersion: 1,
  libraryKey: id(123),
  book,
  generatedAt,
  profileVersion: "1",
  mapperVersion: "1",
  counts: { chunks: chunks.length, entries },
  chunks,
  edges,
};
globalThis.fetch = async (path) =>
  new Response(
    JSON.stringify(
      path.endsWith("manifest.json")
        ? manifest
        : generate(parseInt(path.match(/chunk-(\w+)/)[1], 16)),
    ),
  );
let writes = 0,
  serial = entries;
function pack(documentName, collection) {
  const docs = new Map();
  const pack = {
    collection,
    docs,
    ownership: { PLAYER: "NONE", TRUSTED: "NONE", ASSISTANT: "OWNER" },
    metadata: { packageType: "world" },
    documentName,
    getDocument: async (key) => docs.get(key),
    getIndex: async () =>
      new Map([...docs].map(([key, d]) => [key, { _id: key, flags: d.flags }])),
    importDocument: async (d) => {
      writes++;
      d.id = d._id = id(++serial);
      for (const child of d.pages ?? d.results ?? [])
        child._id ??= id(++serial);
      docs.set(d.id, d);
      return d;
    },
  };
  return pack;
}
const destinations = {
  feature: pack("Item", "world.bench"),
  journal: pack("JournalEntry", "world.bench-journalentry"),
  table: pack("RollTable", "world.bench-rolltable"),
};
const packs = Object.values(destinations);
globalThis.game = {
  world: { id: "bench" },
  user: { isGM: true },
  packs,
};
globalThis.ui = { notifications: { info: () => {}, warn: () => {} } };
globalThis.Hooks = { on: () => {} };
class Document {
  constructor(data) {
    Object.assign(this, data);
  }
  toObject() {
    return structuredClone({ ...this });
  }
  async update(delta) {
    writes++;
    Object.assign(this, delta);
    return this;
  }
}
globalThis.CONFIG = Object.fromEntries(
  packs.map((p) => [p.documentName, { documentClass: Document }]),
);

function identities(count) {
  const ids = new Map();
  for (const p of packs)
    for (const [key, d] of p.docs) {
      const source = d.flags.tomeshare.entryId,
        n = parseInt(source, 16);
      assert(n >= 0 && n < entries && source === id(n));
      assert(p === destinations[kindOf(n)]);
      assert.equal(d.name, nameOf(n));
      assert.equal(d.id, key);
      assert(!ids.has(source), `duplicate ${source}`);
      const children = d.pages ?? d.results ?? [];
      assert.equal(
        children.length,
        { feature: 0, journal: 1, table: 2 }[kindOf(n)],
      );
      const childIds = children.map((c) => c._id);
      assert(
        childIds.every(Boolean) && new Set(childIds).size === children.length,
      );
      ids.set(source, [key, ...childIds]);
    }
  assert.equal(ids.size, count);
  return ids;
}
function checkLinks(ids) {
  assert.equal(edges.length, 1600);
  for (const { from, to } of edges) {
    const page = destinations.journal.docs.get(ids.get(from)[0]).pages[0];
    const uuid = `@UUID[Compendium.world.bench-rolltable.RollTable.${ids.get(to)[0]}]`;
    assert.deepEqual(page.text.content.match(/@UUID\[[^\]]+\]/g), [uuid]);
    if (from === id(1))
      assert(
        Buffer.byteLength(
          page.text.content.replace(/<[^>]*>/g, "").replace(uuid, ""),
        ) >= MiB,
      );
  }
}
// Re-open serialized strings in a fresh store, never touch host storage.
function storage(values = new Map()) {
  return {
    values,
    hits: 0,
    getItem(key) {
      if (values.has(key)) this.hits++;
      return values.get(key) ?? null;
    },
    setItem: (k, v) => values.set(k, String(v)),
    removeItem: (k) => values.delete(k),
  };
}
const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const initial = storage();
Object.defineProperty(globalThis, "localStorage", {
  value: initial,
  configurable: true,
  writable: true,
});
try {
  const { runImport } = await import("../apps/foundry-module/dist/main.js");
  const run = (opts) => runImport("manifest.json", "bench", opts);
  const ctl = new AbortController();
  let abortAt, completedAtAbort, writesAtAbort;
  const paused = await run({
    signal: ctl.signal,
    onProgress: ({ completed }) => {
      if (completed >= 25 && !ctl.signal.aborted) {
        completedAtAbort = completed;
        writesAtAbort = writes;
        abortAt = performance.now();
        ctl.abort();
      }
    },
  });
  const cancelMs = performance.now() - abortAt;
  assert(paused.cancelled && ctl.signal.aborted);
  assert(cancelMs < 2000, `cancel took ${cancelMs} ms`);
  assert.equal(writes, writesAtAbort);
  assert(completedAtAbort < entries);
  const partial = identities(completedAtAbort);
  assert(initial.values.size > 0, "missing checkpoint");
  const restored = storage(
    new Map(JSON.parse(JSON.stringify([...initial.values]))),
  );
  initial.values.clear();
  globalThis.localStorage = restored;
  console.log({
    completedAtAbort,
    cancelMs,
    checkpointKeys: restored.values.size,
  });
  const result = await run();
  assert(result.ok && restored.hits > 0);
  assert.equal(restored.values.size, 0);
  assert.deepEqual(result.byKind, {
    feature: 3200,
    journal: 1600,
    table: 1600,
  });
  assert.deepEqual(result.actions, {
    create: entries - partial.size,
    unchanged: partial.size,
    update: 0,
    protected: 0,
  });
  const saved = identities(entries);
  for (const [source, ids] of partial) assert.deepEqual(saved.get(source), ids);
  checkLinks(saved);
  const beforeReplay = writes;
  const replay = await run();
  assert(replay.ok);
  assert.deepEqual(replay.actions, {
    create: 0,
    update: 0,
    protected: 0,
    unchanged: entries,
  });
  assert.equal(writes, beforeReplay);
  assert.equal(restored.values.size, 0);
  assert.deepEqual(identities(entries), saved);
  checkLinks(saved);
  const peakRSSKiB = process.resourceUsage().maxRSS;
  const deltaMiB = (peakRSSKiB * 1024 - baselineRSS) / MiB;
  const totalMs = performance.now() - started;
  console.log({
    entries,
    chunks: chunks.length,
    width,
    links: edges.length,
    resumeMs: result.elapsedMs,
    replayMs: replay.elapsedMs,
    unchanged: replay.actions.unchanged,
    createsPerSecond: Math.round(
      (result.actions.create * 1000) / result.elapsedMs,
    ),
    peakRSSKiB,
    deltaMiB,
    totalMs,
  });
  assert(deltaMiB >= 0 && deltaMiB < 512, `RSS delta ${deltaMiB} MiB`);
  assert(totalMs < 300000, `total ${totalMs} ms`);
} finally {
  if (original) Object.defineProperty(globalThis, "localStorage", original);
  else delete globalThis.localStorage;
}
