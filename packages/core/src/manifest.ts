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
  if (!/^[0-9a-f]{64}$/.test(fingerprint))
    throw new Error("fingerprint must be a SHA-256 hex digest");
  if (!book.trim()) throw new Error("book id must be non-empty");
  return hex16(`library\u0000${fingerprint}\u0000${book}\u0000${edition}`);
}

/** Deterministic chunk id from library key + sorted entry ids. */
export function chunkId(libKey: string, entryIds: string[]): string {
  if (!entryIds.length) throw new Error("chunk requires entries");
  return hex16(`chunk\u0000${libKey}\u0000${[...entryIds].sort().join("\n")}`);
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
  if (maxEntries < 1) throw new Error("maxEntries must be positive");
  const sorted = [...new Set(entryIds)].sort();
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
    for (const e of c.entries) owner.set(e, i);
  });
  const queue = [...new Set(entryIds)];
  const seen = new Set<string>();
  const adjacency = new Map<string, string[]>();
  for (const e of manifest.edges) {
    const list = adjacency.get(e.from) ?? [];
    list.push(e.to);
    adjacency.set(e.from, list);
  }
  while (queue.length) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const dep of adjacency.get(id) ?? [])
      if (!seen.has(dep)) queue.push(dep);
  }
  const chunkIdx = new Set<number>();
  for (const id of seen) {
    const i = owner.get(id);
    if (i === undefined)
      throw new Error(`selected entry ${id} is not in the manifest`);
    chunkIdx.add(i);
  }
  return [...chunkIdx].sort((a, b) => a - b).map((i) => manifest.chunks[i]!);
}
