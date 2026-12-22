import { validateBundle, validateManifest } from "@tomeshare/schema";

const MAX_INPUT = 32 * 1024 * 1024;
const MAX_CHUNK = 16 * 1024 * 1024;

async function sha256Hex(bytes) {
  const buf = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(buf), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

// Count decoded response bytes even without a trustworthy Content-Length.
async function load(path, chunk, signal) {
  const response = await fetch(`/${path}`, {
    cache: "no-store",
    signal,
    redirect: "error",
    mode: "same-origin",
  });
  if (!response.ok)
    throw new Error(
      chunk ? `chunk missing: ${path}` : `HTTP ${response.status}`,
    );
  const limit = chunk?.bytes ?? MAX_INPUT;
  const sizeError = () =>
    new Error(
      chunk
        ? `chunk ${chunk.chunkId}: size mismatch`
        : "input exceeds size limit",
    );
  const reader = response.body?.getReader();
  if (!reader) throw new Error("empty response");
  let bytes = new Uint8Array(chunk?.bytes ?? 65536);
  let used = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const end = used + value.length;
    if (end > limit) {
      await reader.cancel();
      throw sizeError();
    }
    if (end > bytes.length) {
      const larger = new Uint8Array(
        Math.min(limit, Math.max(end, bytes.length * 2)),
      );
      larger.set(bytes);
      bytes = larger;
    }
    bytes.set(value, used);
    used = end;
  }
  if (chunk && used !== limit) throw sizeError();
  const raw = bytes.subarray(0, used);
  const digest = await sha256Hex(raw);
  if (chunk && digest !== chunk.digest)
    throw new Error(`chunk ${chunk.chunkId}: digest mismatch`);
  return {
    doc: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)),
    digest,
  };
}
function checkIndex(index, length) {
  if (!Number.isInteger(index) || index < 0 || index >= length)
    throw new RangeError("invalid chunk index");
}

/** Scan every read(i) before writing. Read again on use; no chunk is cached. */
export async function openInput(file, signal) {
  if (
    typeof file !== "string" ||
    file
      .split("/")
      .some((part) => !/^[-a-zA-Z0-9_][a-zA-Z0-9_. -]*$/.test(part))
  )
    throw new Error("unsafe input path");
  const { doc, digest: manifestDigest } = await load(file, undefined, signal);
  if (doc && Object.hasOwn(doc, "manifestVersion")) {
    // Schema enforces hex-only chunk IDs, unique IDs, counts and dependency endpoints.
    const mv = validateManifest(doc);
    if (!mv.ok) throw new Error(`invalid manifest at ${mv.errors[0]?.path}`);
    const m = mv.data;
    if (m.chunks.some((c) => c.bytes > MAX_CHUNK))
      throw new Error("manifest chunk exceeds size limit");
    const dir = file.slice(0, file.lastIndexOf("/") + 1);
    return {
      kind: "manifest",
      chunks: m.counts.chunks,
      libraryKey: m.libraryKey,
      title: String(m.book?.title || m.libraryKey),
      manifestDigest,
      entries: m.counts.entries,
      async read(index) {
        checkIndex(index, m.chunks.length);
        const c = m.chunks[index];
        const { doc } = await load(
          `${dir}chunks/chunk-${c.chunkId}.json`,
          c,
          signal,
        );
        const bv = validateBundle(doc);
        if (!bv.ok)
          throw new Error(
            `chunk ${c.chunkId} invalid at ${bv.errors[0]?.path}`,
          );
        if (
          ["fingerprint", "title", "edition"].some(
            (key) => bv.data.book[key] !== m.book[key],
          )
        )
          throw new Error(`chunk ${c.chunkId}: book mismatch`);
        if (bv.data.bundleId !== c.chunkId)
          throw new Error(`chunk ${c.chunkId}: internal bundleId differs`);
        const ids = new Set(bv.data.entries.map((e) => e.id));
        if (
          bv.data.entries.length !== c.entries.length ||
          !c.entries.every((id) => ids.has(id))
        )
          throw new Error(`chunk ${c.chunkId}: contents differ from manifest`);
        return bv.data;
      },
    };
  }
  return bundleInput(doc, manifestDigest);
}

export async function localInput(doc) {
  // Re-selecting the PDF to resume must not depend on wall-clock time.
  const bytes = new TextEncoder().encode(
    JSON.stringify({ ...doc, generatedAt: undefined }),
  );
  return bundleInput(doc, await sha256Hex(bytes));
}
function bundleInput(doc, manifestDigest) {
  const result = validateBundle(doc);
  if (!result.ok) throw new Error(`invalid bundle at ${result.errors[0].path}`);
  const bundle = result.data;
  if (new Set(bundle.entries.map((e) => e.id)).size !== bundle.entries.length)
    throw new Error("duplicate entry id");
  return {
    kind: "bundle",
    chunks: 1,
    libraryKey: bundle.bundleId,
    title: String(bundle.book?.title || bundle.bundleId),
    manifestDigest,
    entries: bundle.entries.length,
    async read(index) {
      checkIndex(index, 1);
      return structuredClone(bundle);
    },
  };
}
