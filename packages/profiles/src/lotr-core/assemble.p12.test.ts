// P12: virtues from cultural sections must be identifiable as cultural and
// must keep stable feature ids. Synthetic data only.
import { describe, expect, it } from "vitest";
import { stableId } from "@tomeshare/core";
import { assembleVirtues, type AssembleOpts } from "./assemble.js";
import type { ExtractResult } from "./common-virtues.js";

const O: AssembleOpts = {
  fingerprint: "a".repeat(64),
  bookTitle: "Test Book",
  edition: "1",
};

function res(entries: { name: string; section: string }[]): ExtractResult {
  return {
    virtues: entries.map((e) => ({
      name: e.name,
      description: "Invented flavour text.",
      effects: ["Gain one invented benefit."],
      pages: [10],
      section: e.section,
      warnings: [],
    })),
    warnings: [],
    stats: { sections: 1, entryStarts: entries.length },
  };
}

describe("assembleVirtues section-aware output (P12)", () => {
  it("keeps common-section virtues tagged common (unchanged)", () => {
    const out = assembleVirtues(
      res([{ name: "Alpha One", section: "common virtues" }]),
      O,
    );
    expect(out[0]!.tags).toContain("common");
    expect(out[0]!.tags).toContain("virtue");
  });

  it("marks cultural-section virtues as cultural, carrying the section", () => {
    const out = assembleVirtues(
      res([{ name: "Beta Two", section: "virtues of the dwarves" }]),
      O,
    );
    expect(out[0]!.tags).toContain("virtue");
    expect(out[0]!.tags).toContain("cultural");
    expect(out[0]!.tags).not.toContain("common");
    expect(out[0]!.tags).toContain("section:virtues of the dwarves");
  });

  it("feature ids stay stable and independent of the section field", () => {
    const a = assembleVirtues(
      res([{ name: "Gamma Three", section: "common virtues" }]),
      O,
    );
    const b = assembleVirtues(
      res([{ name: "Gamma Three", section: "virtues of the elves" }]),
      O,
    );
    expect(a[0]!.id).toBe(stableId(O.fingerprint, "feature", "Gamma Three"));
    expect(b[0]!.id).toBe(a[0]!.id);
    expect(a[0]!.kind).toBe("feature");
  });
});
