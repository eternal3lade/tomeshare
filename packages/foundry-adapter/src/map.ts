/**
 * Map validated intermediate-schema entries to native Foundry v14 + dnd5e 6.x
 * document payloads. Output is plain JSON — the module app owns every Foundry
 * API call. Payload shapes verified live in P05 probes against dnd5e 6.1.2
 * (feat: system.description/requirements/source/type; journal pages[].text).
 */
import type { ContentEntry, Provenance } from "@tomeshare/schema";
import { blocksToHtml } from "./render.js";

/** Flag namespace carrying round-trip identity inside Foundry documents. */
export const FLAG_KEY = "tomeshare" as const;

export type TomeshareFlags = {
  schemaVersion: number;
  entryId: string;
  bundleId: string;
  provenance: Provenance;
  source: string;
};

export type DocumentPayload = {
  documentType: "Item" | "JournalEntry" | "RollTable" | "Actor";
  data: Record<string, unknown>;
};

export function formatCitation(provenance: Provenance): string {
  const title = provenance.book.title ?? "source book";
  const pages = provenance.pages
    .map((p) =>
      p.end && p.end !== p.start ? `${p.start}–${p.end}` : `${p.start}`,
    )
    .join(", ");
  return `${title}, pp. ${pages}`;
}

function commonFlags(entry: ContentEntry, bundleId: string) {
  const flags: TomeshareFlags = {
    schemaVersion: 1,
    entryId: entry.id,
    bundleId,
    provenance: entry.provenance,
    source: formatCitation(entry.provenance),
  };
  return { [FLAG_KEY]: flags };
}

/** Map one entry; null = kind not supported by this adapter version. */
export function mapEntry(
  entry: ContentEntry,
  bundleId: string,
): DocumentPayload | null {
  const flags = commonFlags(entry, bundleId);
  const html = blocksToHtml(entry.body);
  switch (entry.kind) {
    case "feature":
      return {
        documentType: "Item",
        data: {
          name: entry.name,
          type: "feat",
          system: {
            description: { value: html },
            requirements: "",
            source: { custom: formatCitation(entry.provenance) },
            type: { value: "general" },
          },
          flags,
        },
      };
    case "journal":
    case "species":
    case "class":
    case "subclass":
    case "background":
      // P05: prose-only representation for not-yet-mechanical kinds (P06 extends).
      return {
        documentType: "JournalEntry",
        data: {
          name: entry.name,
          pages: [{ name: entry.name, text: { content: html } }],
          flags,
        },
      };
    case "table":
      return mapTable(entry, bundleId, flags);
    case "adversary":
      return {
        documentType: "Actor",
        data: {
          name: entry.name,
          type: "npc",
          system: {
            biography: { value: html },
            details: { cr: { value: 0 } },
          },
          flags,
        },
      };
  }
  return null;
}

function mapTable(
  entry: Extract<ContentEntry, { kind: "table" }>,
  bundleId: string,
  flags: Record<string, unknown>,
): DocumentPayload {
  let acc = 0;
  const results = entry.results.map((r) => {
    const from = acc + 1;
    acc += r.weight;
    return {
      text: r.text,
      range: [from, acc] as [number, number],
      weights: [r.weight],
      type: 0,
    };
  });
  return {
    documentType: "RollTable",
    data: {
      name: entry.name,
      formula: `1d${acc || 1}`,
      results,
      flags,
    },
  };
}

/* ------------------------------ import plan -------------------------------- */

/** Minimal projection of an existing compendium document needed for planning. */
export type ExistingDoc = {
  _id: string;
  flags?: Record<string, Partial<TomeshareFlags> | undefined>;
};

export type ImportPlan = {
  create: DocumentPayload[];
  update: (DocumentPayload & { _id: string })[];
  skip: {
    entryId: string;
    reason: "unchanged" | "duplicate_in_bundle" | "unsupported_kind";
  }[];
};

/**
 * Duplicate-safe plan: identity is `flags.tomeshare.entryId` (a stable id,
 * DL-005). Re-importing the same bundle is a no-op; a re-generated bundle
 * updates in place; nothing ever creates a second document for one entry id.
 */
export function planImport(
  bundle: { bundleId: string; entries: ContentEntry[] },
  existing: ExistingDoc[],
): ImportPlan {
  const byEntryId = new Map<string, ExistingDoc>();
  for (const d of existing) {
    const eid = d.flags?.[FLAG_KEY]?.entryId;
    if (eid) byEntryId.set(eid, d);
  }
  const plan: ImportPlan = { create: [], update: [], skip: [] };
  const seen = new Set<string>();
  for (const entry of bundle.entries) {
    if (seen.has(entry.id)) {
      plan.skip.push({ entryId: entry.id, reason: "duplicate_in_bundle" });
      continue;
    }
    seen.add(entry.id);
    const payload = mapEntry(entry, bundle.bundleId);
    if (!payload) {
      plan.skip.push({ entryId: entry.id, reason: "unsupported_kind" });
      continue;
    }
    const prev = byEntryId.get(entry.id);
    if (!prev) {
      plan.create.push(payload);
      continue;
    }
    if (prev.flags?.[FLAG_KEY]?.bundleId === bundle.bundleId) {
      plan.skip.push({ entryId: entry.id, reason: "unchanged" });
      continue;
    }
    plan.update.push({ ...payload, _id: prev._id });
  }
  return plan;
}
