import { createHash } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { openInput } from "../apps/foundry-module/src/input.js";

const file = "run/manifest.json";
const book = { fingerprint: "a".repeat(64), title: "Synthetic" };
const generatedAt = "2026-01-01T00:00:00Z";
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
function bundle(id: string) {
  return {
    schemaVersion: 1,
    bundleId: id.repeat(16),
    generatedAt,
    book,
    entries: [
      {
        kind: "feature",
        id: id.repeat(16),
        name: "Demo",
        provenance: { book, pages: [{ start: 1 }], sectionPath: ["Demo"] },
        body: [{ type: "paragraph", text: "Café" }],
      },
    ],
  };
}
afterEach(() => {
  vi.unstubAllGlobals();
});

it("opens a legacy bundle as one isolated read", async () => {
  const b = bundle("1");
  const raw = JSON.stringify(b);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(raw)),
  );
  const input = await openInput(file);
  expect(input).toMatchObject({
    kind: "bundle",
    chunks: 1,
    entries: 1,
    libraryKey: b.bundleId,
    manifestDigest: hash(raw),
  });
  (await input.read(0)).entries.pop();
  expect(await input.read(0)).toMatchObject(b);
  await expect(input.read(1)).rejects.toThrow(/index/);
  expect(fetch).toHaveBeenCalledTimes(1);
});
function library(second: object = {}) {
  const files = new Map<string, string>();
  const chunks = ["1", "2"].map((id) => {
    const b = bundle(id);
    const raw = JSON.stringify(id === "2" ? { ...b, ...second } : b);
    files.set(`/run/chunks/chunk-${b.bundleId}.json`, raw);
    return {
      chunkId: b.bundleId,
      entries: [b.bundleId],
      bytes: Buffer.byteLength(raw),
      digest: hash(raw),
    };
  });
  const manifest = {
    manifestVersion: 1,
    schemaVersion: 1,
    generatedAt,
    book,
    libraryKey: "f".repeat(16),
    mapperVersion: "1",
    profileVersion: "1",
    counts: { chunks: 2, entries: 2 },
    chunks,
    edges: [{ from: "2".repeat(16), to: "1".repeat(16) }],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url === `/${file}`
        ? new Response(JSON.stringify(manifest))
        : new Response(files.get(url), { status: files.has(url) ? 200 : 404 }),
    ),
  );
  return { manifest, files };
}
it("opens metadata only and rechecks bytes on every read, including the final chunk", async () => {
  const { manifest, files } = library();
  const input = await openInput(file);
  expect(input).toMatchObject({
    kind: "manifest",
    chunks: 2,
    entries: 2,
    libraryKey: manifest.libraryKey,
    manifestDigest: hash(JSON.stringify(manifest)),
  });
  for (const index of [-1, 0.5, 2])
    await expect(input.read(index)).rejects.toThrow(/index/);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(await input.read(0)).toMatchObject(bundle("1"));
  expect(await input.read(1)).toMatchObject(bundle("2"));
  const path = `/run/chunks/chunk-${bundle("2").bundleId}.json`;
  const text = files.get(path)!;
  files.set(path, text.replace("Demo", "Edit"));
  await expect(input.read(1)).rejects.toThrow("digest mismatch");
  expect(fetch).toHaveBeenLastCalledWith(
    path,
    expect.objectContaining({ cache: "no-store" }),
  );
  files.set(path, text + " ");
  await expect(input.read(1)).rejects.toThrow("size mismatch");
  files.delete(path);
  await expect(input.read(1)).rejects.toThrow("chunk missing");
});
it.each([
  [{ schemaVersion: 2 }, "invalid at"],
  [
    {
      book: { ...book, title: "Other" },
      entries: bundle("2").entries.map((e) => ({
        ...e,
        provenance: { ...e.provenance, book: { ...book, title: "Other" } },
      })),
    },
    "book mismatch",
  ],
  [{ bundleId: bundle("1").bundleId }, "internal bundleId differs"],
  [{ entries: bundle("1").entries }, "contents differ from manifest"],
] as const)("checks digest-matched chunks for %j", async (change, error) => {
  library(change);
  const input = await openInput(file);
  await expect(input.read(1)).rejects.toThrow(error);
});
it.each([
  "duplicate entry",
  "duplicate chunk",
  "counts",
  "dependency",
  "unsafe id",
  "oversize",
  "version",
])("rejects %s before fetching any chunk", async (problem) => {
  const { manifest: m } = library();
  const a = m.chunks[0]!,
    b = m.chunks[1]!;
  switch (problem) {
    case "duplicate entry":
      b.entries = a.entries;
      break;
    case "duplicate chunk":
      b.chunkId = a.chunkId;
      break;
    case "counts":
      m.counts.entries++;
      break;
    case "dependency":
      m.edges[0]!.to = "0".repeat(16);
      break;
    case "unsafe id":
      b.chunkId = "../escape";
      break;
    case "oversize":
      b.bytes = 1e9;
      break;
    case "version":
      m.manifestVersion++;
      break;
  }
  await expect(openInput(file)).rejects.toThrow(/manifest|size/i);
  expect(fetch).toHaveBeenCalledTimes(1);
});
it("rejects duplicate legacy ids", async () => {
  const b = bundle("1");
  b.entries.push(...b.entries);
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify(b)));
  await expect(openInput(file)).rejects.toThrow();
});
it.each(["../bad.json", "/host/file.json", "x/%2e%2e/b.json", "a?b.json"])(
  "rejects unsafe path %s before fetch",
  async (path) => {
    vi.stubGlobal("fetch", vi.fn());
    await expect(openInput(path)).rejects.toThrow(/path/);
    expect(fetch).not.toHaveBeenCalled();
  },
);
