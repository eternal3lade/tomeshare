/**
 * Transport manifest (P09, DL-012) — versioned SEPARATELY from the content
 * schema: `manifestVersion` is independent of `schemaVersion` because the
 * transport envelope changes for reasons unrelated to content semantics.
 *
 * A manifest describes a whole generated library: ordered chunks, sizes,
 * digests, entry ids and dependency edges. Library identity (libraryKey) is
 * stable and independent of which chunks a given import selects; selected
 * bundle membership is derived at import time, never baked into identity.
 */
import { z } from "zod";
import { BookSourceSchema, ContentIdSchema, FingerprintSchema } from "./v1.js";

export const ManifestChunkSchema = z.object({
  chunkId: ContentIdSchema,
  /** SHA-256 of the canonical chunk file bytes. */
  digest: FingerprintSchema,
  /** Chunk file size in bytes (integrity cross-check for digests). */
  bytes: z.number().int().min(1),
  /** Entry ids contained in this chunk (non-empty, unique library-wide). */
  entries: z.array(ContentIdSchema).min(1),
});

/** Dependency edge: importing `from` requires entry `to` to exist first. */
export const DependencyEdgeSchema = z.object({
  from: ContentIdSchema,
  to: ContentIdSchema,
});

export const TransportManifestSchema = z
  .object({
    manifestVersion: z.literal(1),
    /** Stable library key: hash(fingerprint, book id, edition). Never changes
     * with selection, chunking order, or profile patch versions. */
    libraryKey: ContentIdSchema,
    book: BookSourceSchema,
    profileVersion: z.string().regex(/\S/),
    /** Content schema version the chunks were generated against. */
    schemaVersion: z.literal(1),
    mapperVersion: z.string().regex(/\S/),
    generatedAt: z.iso.datetime(),
    counts: z.object({
      chunks: z.number().int().min(1),
      entries: z.number().int().min(1),
    }),
    chunks: z.array(ManifestChunkSchema).min(1),
    edges: z.array(DependencyEdgeSchema).default([]),
  })
  .superRefine((m, ctx) => {
    const seenChunk = new Set<string>();
    const seenEntry = new Map<string, number>();
    m.chunks.forEach((c, i) => {
      if (seenChunk.has(c.chunkId))
        ctx.addIssue({
          code: "custom",
          path: ["chunks", i, "chunkId"],
          message: "duplicate chunk id",
        });
      seenChunk.add(c.chunkId);
      c.entries.forEach((id, j) => {
        if (seenEntry.has(id))
          ctx.addIssue({
            code: "custom",
            path: ["chunks", i, "entries", j],
            message: "entry id appears in more than one chunk",
          });
        seenEntry.set(id, i);
      });
    });
    if (m.counts.chunks !== m.chunks.length)
      ctx.addIssue({
        code: "custom",
        path: ["counts", "chunks"],
        message: "chunk count mismatch",
      });
    if (m.counts.entries !== seenEntry.size)
      ctx.addIssue({
        code: "custom",
        path: ["counts", "entries"],
        message: "entry count mismatch",
      });
    const seenEdges = new Set<string>();
    m.edges.forEach((e, i) => {
      const pair = `${e.from}:${e.to}`;
      if (e.from === e.to || seenEdges.has(pair))
        ctx.addIssue({
          code: "custom",
          path: ["edges", i],
          message:
            e.from === e.to
              ? "entry depends on itself"
              : "duplicate dependency edge",
        });
      seenEdges.add(pair);
      if (!seenEntry.has(e.from) || !seenEntry.has(e.to))
        ctx.addIssue({
          code: "custom",
          path: ["edges", i],
          message: "edge references unknown entry id",
        });
    });
  });

export type TransportManifest = z.infer<typeof TransportManifestSchema>;
export type ManifestChunk = z.infer<typeof ManifestChunkSchema>;
export type DependencyEdge = z.infer<typeof DependencyEdgeSchema>;
