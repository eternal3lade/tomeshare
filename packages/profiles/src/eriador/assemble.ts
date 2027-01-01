import { assignIds } from "@tomeshare/core";
import type { ContentEntry } from "@tomeshare/schema";
import type { Flow, FlowPage } from "../flow.js";
import type { AssembleOpts } from "../lotr-core/assemble.js";
import { actors } from "./actors.js";
import { landmarkJournals } from "./reference.js";
import { extractPatronEntries } from "./patrons.js";
import { rollTables } from "./tables.js";

/** The browser passes pages directly; the layout CLI wraps them in Flow. */
export function assembleEriador(
  input: Flow | FlowPage[],
  o: AssembleOpts,
): ContentEntry[] {
  const flow = Array.isArray(input) ? { flow: input } : input;
  // This profile uses fixed PDF page coordinates. Refuse shifted editions.
  const landmarks = new Map([
    [59, "LANDMARKS"],
    [60, "The Old Dwarf-mines"],
  ]);
  for (const [page, name] of landmarks) {
    if (
      !flow.flow.some(
        (p) =>
          p.page === page &&
          p.blocks.some((b) => b.kind === "heading" && b.text === name),
      )
    ) {
      throw new Error(
        "Not a supported Ruins of Eriador PDF. Check the selected book and edition.",
      );
    }
  }
  const entries: ContentEntry[] = [];
  for (const extract of [
    actors,
    landmarkJournals,
    extractPatronEntries,
    rollTables,
  ]) {
    const family = extract(flow as Flow, o);
    if (!family.length)
      throw new Error(`Incomplete Eriador extraction: ${extract.name}`);
    entries.push(...family);
  }
  const { ids, collisions } = assignIds(
    o.fingerprint,
    entries.map(({ kind, name, id, provenance }) => ({
      kind,
      name,
      id,
      sourceKey: provenance.sourceKey,
    })),
  );
  if (collisions.length || new Set(ids).size !== entries.length) {
    throw new Error("Unresolved Eriador identity collision.");
  }
  entries.forEach((entry, i) => {
    entry.id = ids[i]!;
  });
  return entries;
}
