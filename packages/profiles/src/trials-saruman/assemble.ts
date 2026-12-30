import { assignIds } from "@tomeshare/core";
import type { ContentEntry } from "@tomeshare/schema";
import type { Flow, FlowPage } from "../flow.js";
import type { AssembleOpts } from "../lotr-core/assemble.js";
import { actors } from "./actors.js";
import { journals } from "./journals.js";
import { rollTables } from "./tables.js";

/**
 * P34 "Trials of Saruman" assembler (book id trials-of-saruman).
 * The browser passes pages directly; the layout CLI wraps them in Flow.
 */
export function assembleSarumanTrials(
  input: Flow | FlowPage[],
  o: AssembleOpts,
): ContentEntry[] {
  const flow = Array.isArray(input) ? { flow: input } : input;
  // This profile uses fixed PDF page coordinates. Refuse shifted editions.
  const landmarks = new Map<number, string>([
    [9, "introduction"],
    [25, "of dunl and"],
    [146, "index"],
  ]);
  for (const [page, name] of landmarks) {
    if (
      !flow.flow.some(
        (p) =>
          p.page === page &&
          p.blocks.some(
            (b) =>
              (b.kind === "heading" || b.kind === "subhead") &&
              b.text.toLowerCase() === name,
          ),
      )
    ) {
      throw new Error(
        "Not a supported Trials of Saruman PDF. Check the selected book and edition.",
      );
    }
  }
  const entries: ContentEntry[] = [];
  for (const extract of [actors, rollTables, journals]) {
    const family = extract(flow as Flow, o);
    if (!family.length)
      throw new Error(
        `Incomplete Trials of Saruman extraction: ${extract.name}`,
      );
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
    throw new Error("Unresolved Trials of Saruman identity collision.");
  }
  entries.forEach((entry, i) => {
    entry.id = ids[i]!;
  });
  return entries;
}
