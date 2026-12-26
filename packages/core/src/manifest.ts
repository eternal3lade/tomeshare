/**
 * Transport helpers (P09, DL-012): library identity, deterministic chunking,
 * and selection. Chunk/entry ids never depend on input order; selecting a
 * subset of chunks never changes library identity.
 */
import { createHash } from "node:crypto";
import type { ManifestChunk, TransportManifest } from "@tomeshare/schema";

const hex16 = (s: string) =>
  createHash("sha256").update(s).digest("hex").slice(0, 16);

/** Stable library key. Independent of profile/mapper versions and chunking. */
export function libraryKey(
  fingerprint: string,
  book: string,
  edition: string,
): string {
  if (typeof fingerprint !== "string" || !/^[0-9a-f]{64}$/.test(fingerprint))
    throw new Error("fingerprint must be a SHA-256 hex digest");
  if (typeof book !== "string" || !book.trim())
    throw new Error("book id must be non-empty");
  if (
    typeof edition !== "string" ||
    book.includes("\0") ||
    edition.includes("\0")
  )
    throw new Error("invalid library identity field");
  return hex16(`library\u0000${fingerprint}\u0000${book}\u0000${edition}`);
}

function sortedEntries(entryIds: string[]): string[] {
  if (!Array.isArray(entryIds)) throw new Error("expected entry ids");
  const ids = [...new Set(entryIds)];
  for (const id of ids)
    if (typeof id !== "string" || !/^[0-9a-f]{16}$/.test(id))
      throw new Error("invalid entry id");
  return ids.sort();
}

/** Deterministic chunk id from library key + sorted entry ids. */
export function chunkId(libKey: string, entryIds: string[]): string {
  const sorted = sortedEntries(entryIds);
  if (!sorted.length) throw new Error("chunk requires entries");
  if (sorted.length !== entryIds.length) throw new Error("duplicate entry id");
  return hex16(`chunk\u0000${libKey}\u0000${sorted.join("\n")}`);
}

/**
 * Split entry ids into chunks deterministically: sort by id, then fixed
 * windows. Same set in any order ⇒ identical chunks (this is what makes
 * selection and ordering id-preserving).
 */
export function planChunks(
  libKey: string,
  entryIds: string[],
  maxEntries: number,
): string[][] {
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1)
    throw new Error("maxEntries must be positive integer");
  const sorted = sortedEntries(entryIds);
  const out: string[][] = [];
  for (let i = 0; i < sorted.length; i += maxEntries)
    out.push(sorted.slice(i, i + maxEntries));
  return out;
}

/** Chunks containing the selected entries, transitively closed over edges. */
export function selectChunks(
  manifest: Pick<TransportManifest, "chunks" | "edges">,
  entryIds: string[],
): ManifestChunk[] {
  const owner = new Map<string, number>();
  manifest.chunks.forEach((c, i) => {
    for (const e of c.entries) {
      if (owner.has(e)) throw new Error("duplicate entry id in manifest");
      owner.set(e, i);
    }
  });
  const adjacency = new Map<string, string[]>();
  for (const e of manifest.edges) {
    const list = adjacency.get(e.from) ?? [];
    list.push(e.to);
    adjacency.set(e.from, list);
  }
  // Each selected chunk ships all of its entries, not just the requested one.
  const chunkIdx = new Set<number>();
  function include(id: string) {
    const i = owner.get(id);
    if (i === undefined)
      throw new Error(`selected entry ${id} is not in the manifest`);
    chunkIdx.add(i);
  }
  entryIds.forEach(include);
  // Set iteration also visits newly added chunks, once each.
  for (const i of chunkIdx)
    for (const id of manifest.chunks[i]!.entries)
      adjacency.get(id)?.forEach(include);
  return [...chunkIdx].sort((a, b) => a - b).map((i) => manifest.chunks[i]!);
}
