import { describe, expect, it } from "vitest";
import { assignIds, keyedId } from "./identity.js";
import { stableId } from "./id.js";

const FP = "f".repeat(64);

describe("identity collision policy (P09, DL-012)", () => {
  it("keeps a singleton's plain id when a shared reference is repeated", () => {
    const record = {
      kind: "feature",
      name: "Guard",
      sourceKey: { version: 1, key: "a" },
    };
    for (const r of [
      record,
      { ...record, id: stableId(FP, "feature", "Parent / Guard") },
    ]) {
      const [plain] = assignIds(FP, [r]).ids;
      expect(assignIds(FP, [r, { ...r }]).ids).toEqual([plain, plain]);
    }
  });
  it("rejects unkeyed duplicates even with mixed stamping or aliased objects", () => {
    const r = { kind: "feature", name: "Guard" };
    for (const other of [{ ...r, id: stableId(FP, r.kind, r.name) }, r]) {
      expect(assignIds(FP, [r, other]).ids).toEqual([null, null]);
    }
  });
  it("rejects malformed stamped ids and blank source keys", () => {
    const r = { kind: "feature", name: "Guard" };
    expect(() => assignIds(FP, [{ ...r, id: "bad" }])).toThrow(/id/i);
    const sourceKey = { version: 1, key: " " };
    expect(() => assignIds(FP, [{ ...r, sourceKey }])).toThrow(/key/i);
    expect(() => keyedId(FP, r.kind, r.name, sourceKey)).toThrow(/key/i);
  });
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

describe("id-based collision grouping (P10 compatibility path)", () => {
  it("parent-qualified profile ids are preserved byte-for-byte", () => {
    const idA = stableId(FP, "feature", "Bardings / Starting Virtue");
    const idB = stableId(FP, "feature", "Bardings / Subculture");
    const records = [
      { kind: "feature", name: "Starting Virtue", id: idA },
      { kind: "feature", name: "Subculture", id: idB },
    ];
    const { ids, collisions } = assignIds(FP, records);
    expect(collisions).toEqual([]);
    expect(ids).toEqual([idA, idB]);
  });

  it("identical profile ids without keys still reject; with distinct keys resolve", () => {
    const dup = stableId(FP, "feature", "Shared");
    const { ids, collisions } = assignIds(FP, [
      { kind: "feature", name: "Shared", id: dup },
      { kind: "feature", name: "Shared", id: dup },
    ]);
    expect(ids).toEqual([null, null]);
    expect(collisions.length).toBe(1);
    const keyed = assignIds(FP, [
      {
        kind: "feature",
        name: "Shared",
        id: dup,
        sourceKey: { version: 1, key: "a" },
      },
      {
        kind: "feature",
        name: "Shared",
        id: dup,
        sourceKey: { version: 1, key: "b" },
      },
    ]);
    expect(keyed.collisions).toEqual([]);
    expect(keyed.ids[0]).toEqual(dup); // first key keeps the plain id
    expect(keyed.ids[1]).not.toEqual(dup);
    expect(String(keyed.ids[1])).toMatch(/^[0-9a-f]{16}$/);
  });
});
