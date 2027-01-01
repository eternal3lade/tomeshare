import { describe, expect, it } from "vitest";
import {
  duplicateBoilerplate,
  nameMatchKey,
  reconcileUnits,
} from "./reconcile.js";

// Synthetic fixtures only — all names here are invented for this test.

const unit = (
  key: string,
  name: string,
  family: string,
  kind: string,
  pages: number[],
) => ({
  key,
  name,
  family,
  kind,
  pages,
});

describe("nameMatchKey", () => {
  it("ignores case, punctuation and word order", () => {
    expect(nameMatchKey("Folk of Durin the")).toBe(
      nameMatchKey("the durin folk of"),
    );
    expect(nameMatchKey("O’Brady-Smith")).toBe(nameMatchKey("smith obrady"));
  });
  it("keeps genuinely different names distinct", () => {
    expect(nameMatchKey("small folk")).not.toBe(nameMatchKey("smaller folk"));
  });
});

describe("reconcileUnits", () => {
  const expected = [
    unit("feature:alpha", "Alpha", "feature", "feature", [10]),
    unit("feature:beta-gamma", "Beta-Gamma", "feature", "feature", [11]),
    unit("feature:missing-one", "Missing One", "feature", "feature", [12]),
    unit("journal:unit-of-test", "Unit Of Test", "journal", "journal", [20]),
  ];

  it("matches, misses, duplicates and reports per-family summaries", () => {
    const produced = [
      { name: "alpha", kind: "feature", pages: [10] },
      { name: "BETA GAMMA", kind: "feature", pages: [11, 12] },
      // duplicate of alpha → counted, second one flagged
      { name: "ALPHA", kind: "feature", pages: [10] },
      // word-order scrambled variant still matches
      { name: "Test Unit of", kind: "journal", pages: [20] },
    ];
    const r = reconcileUnits(expected, produced);
    expect(r.summary).toMatchObject({
      expected: 4,
      matched: 3,
      missing: 1,
      wrongKind: 0,
      duplicates: 1,
      unexpected: 0,
    });
    expect(r.byFamily["feature"]).toMatchObject({
      expected: 3,
      matched: 2,
      missing: 1,
    });
    const miss = r.perUnit.find((u) => u.status === "missing");
    expect(miss?.key).toBe("feature:missing-one");
    expect(miss?.expectedPages).toEqual([12]);
    const dup = r.perUnit.find((u) => u.status === "duplicate");
    expect(dup?.key).toBe("feature:alpha");
  });

  it("flags unexpected produced entries with no matching unit", () => {
    const r = reconcileUnits(expected, [
      { name: "alpha", kind: "feature", pages: [10] },
      { name: "ghost entity", kind: "feature", pages: [99] },
    ]);
    expect(r.summary.unexpected).toBe(1);
    expect(r.unexpected[0]).toMatchObject({
      name: "ghost entity",
      pages: [99],
    });
  });

  it("flags wrong-kind matches via role aliases", () => {
    const produced = [{ name: "Unit Of Test", kind: "feature", pages: [20] }];
    // Without an alias this kind is wrong.
    const strict = reconcileUnits(expected, produced);
    expect(strict.summary.wrongKind).toBe(1);
    expect(
      strict.perUnit.find((u) => u.key === "journal:unit-of-test"),
    )?.toMatchObject({ status: "wrong-kind", producedKind: "feature" });
    // With an alias the same pairing matches.
    const aliased = reconcileUnits(expected, produced, {
      kindRoles: { journal: ["feature"] },
    });
    expect(aliased.summary.matched).toBe(1);
    expect(aliased.summary.wrongKind).toBe(0);
  });

  it("is deterministic for identical inputs", () => {
    const produced = [
      { name: "alpha", kind: "feature", pages: [10] },
      { name: "ghost", kind: "feature", pages: [99] },
    ];
    expect(reconcileUnits(expected, produced)).toEqual(
      reconcileUnits(expected, produced),
    );
  });
});

describe("duplicateBoilerplate", () => {
  const long =
    "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore";
  const shared = `${long} magna aliqua`;
  it("flags entries that share a long body prefix (P11 contamination)", () => {
    const r = duplicateBoilerplate(
      [
        { name: "a", text: `${shared} tail one` },
        { name: "b", text: `${shared} tail two` },
        { name: "c", text: "an entirely different invented body text here" },
      ],
      { words: 12 },
    );
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({
      names: ["a", "b"],
      words: expect.any(Number),
    });
  });
  it("does not flag short shared phrases or unique bodies", () => {
    expect(
      duplicateBoilerplate(
        [
          { name: "a", text: "you gain proficiency" },
          { name: "b", text: "you gain proficiency" },
        ],
        { words: 12 },
      ),
    ).toEqual([]);
  });
});
