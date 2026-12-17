import { describe, expect, it } from "vitest";
import { bundleId, normalizeName, stableId } from "./id.js";

const FP = "b".repeat(64);

describe("normalizeName", () => {
  it("is case, diacritic, and punctuation insensitive", () => {
    expect(normalizeName("Stout’s  Fortitude!")).toBe(
      normalizeName("STOUTS  FORTITUDE"),
    );
    expect(normalizeName("Élf")).toBe(normalizeName("elf"));
  });

  it("collapses whitespace and trims", () => {
    expect(normalizeName("  a \n\t b  ")).toBe("a b");
  });

  it("keeps digits and hyphens as words/punctuation boundaries", () => {
    expect(normalizeName("Level 3 — Trap!")).toBe("level 3 trap");
  });
});

describe("stableId", () => {
  it("is deterministic and 16 hex chars", () => {
    const id = stableId(FP, "feature", "Synthetic Thing");
    expect(id).toMatch(/^[0-9a-f]{16}$/);
    expect(stableId(FP, "feature", "Synthetic Thing")).toBe(id);
  });

  it("name normalization variations produce the same id", () => {
    expect(stableId(FP, "feature", "Stout’s Fortitude")).toBe(
      stableId(FP, "feature", "STOUTS  FORTITUDE!"),
    );
  });

  it("different kind or book produces a different id", () => {
    const base = stableId(FP, "feature", "Same Name");
    expect(stableId(FP, "journal", "Same Name")).not.toBe(base);
    expect(stableId("c".repeat(64), "feature", "Same Name")).not.toBe(base);
  });

  it("rejects malformed fingerprints and empty normalized names", () => {
    expect(() => stableId("nope", "feature", "x")).toThrow(/[Ff]ingerprint/);
    expect(() => stableId(FP, "feature", "!!!")).toThrow(/empty/);
  });
});

describe("bundleId", () => {
  it("is order-independent and deterministic", () => {
    const ids = ["aaaa", "bbbb", "cccc"];
    expect(bundleId(FP, ids)).toBe(bundleId(FP, [...ids].reverse()));
    expect(bundleId(FP, ids)).toMatch(/^[0-9a-f]{16}$/);
  });
});
