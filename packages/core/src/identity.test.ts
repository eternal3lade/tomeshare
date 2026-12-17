import { describe, expect, it } from "vitest";
import { assignIds, keyedId } from "./identity.js";
import { stableId } from "./id.js";

const FP = "f".repeat(64);

describe("identity collision policy (P09, DL-012)", () => {
  it("preserves plain v1 ids for non-colliding records", () => {
    const records = [
      { kind: "feature", name: "Extra Attack" },
      { kind: "feature", name: "Dauntless" },
    ];
    const { ids, collisions } = assignIds(FP, records);
    expect(collisions).toEqual([]);
    expect(ids).toEqual([
      stableId(FP, "feature", "Extra Attack"),
      stableId(FP, "feature", "Dauntless"),
    ]);
  });

  it("assigns distinct keyed ids to genuinely distinct same-name records", () => {
    const records = [
      {
        kind: "feature",
        name: "Extra Attack",
        sourceKey: { version: 1, key: "captain" },
      },
      {
        kind: "feature",
        name: "Extra Attack",
        sourceKey: { version: 1, key: "champion" },
      },
    ];
    const { ids, collisions } = assignIds(FP, records);
    expect(collisions).toEqual([]);
    expect(ids[0]).toMatch(/^[0-9a-f]{16}$/);
    expect(ids[1]).toMatch(/^[0-9a-f]{16}$/);
    expect(ids[0]).not.toEqual(ids[1]);
    // lexicographically first key keeps the churn-free plain id
    expect(ids[0]).toEqual(stableId(FP, "feature", "Extra Attack"));
    expect(ids[1]).toEqual(
      keyedId(FP, "feature", "Extra Attack", { version: 1, key: "champion" }),
    );
  });

  it("is order-independent: shuffled input yields the same id per record", () => {
    const records = [
      {
        kind: "feature",
        name: "Extra Attack",
        sourceKey: { version: 1, key: "zeta" },
      },
      {
        kind: "feature",
        name: "Extra Attack",
        sourceKey: { version: 1, key: "alpha" },
      },
      { kind: "feature", name: "Unique Elsewhere" },
    ];
    const forward = assignIds(FP, records);
    const backward = assignIds(FP, [...records].reverse());
    expect(forward.collisions).toEqual([]);
    for (const r of records) {
      const i = records.indexOf(r);
      const j = [records].flat().reverse().indexOf(r);
      expect(backward.ids[j]).toEqual(forward.ids[i]);
    }
    // the alpha-keyed record gets the plain id regardless of input order
    const alphaIdx = records.findIndex((r) => r.sourceKey?.key === "alpha");
    const backwardAlpha = records.length - 1 - alphaIdx;
    expect(backward.ids[backwardAlpha]).toEqual(
      stableId(FP, "feature", "Extra Attack"),
    );
  });

  it("rejects unkeyed same-name duplicates instead of guessing", () => {
    const records = [
      { kind: "adversary", name: "Orc Warrior" },
      { kind: "adversary", name: "Orc Warrior" },
    ];
    const { ids, collisions } = assignIds(FP, records);
    expect(ids).toEqual([null, null]);
    expect(collisions).toEqual([
      { kind: "adversary", normalizedName: "orc warrior", keys: [""] },
    ]);
  });

  it("collapses records sharing one sourceKey (shared reference, not duplicate)", () => {
    const key = { version: 1, key: "culture:dwarves#endurance" };
    const records = [
      { kind: "feature", name: "Endurance of Dwarves", sourceKey: key },
      { kind: "feature", name: "Endurance of Dwarves", sourceKey: key },
    ];
    const { ids, collisions } = assignIds(FP, records);
    expect(collisions).toEqual([]);
    expect(ids[0]).not.toBeNull();
    expect(ids[0]).toEqual(ids[1]);
  });

  it("normalization applies before collision grouping (Stout's == Stouts)", () => {
    const records = [
      { kind: "feature", name: "Stout's Resolve" },
      { kind: "feature", name: "Stouts Resolve" },
    ];
    const { collisions } = assignIds(FP, records);
    expect(collisions.length).toBe(1);
  });
});
