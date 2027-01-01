// Synthetic coverage reconciliation tests (no book content). Fixture book: "Test Book".
import { describe, expect, it } from "vitest";

import { parseInventory, reconcile, type Inventory } from "./inventory.js";

const unit = (
  key: string,
  family: string,
  kind: string,
  over: Partial<Inventory["units"][number]> = {},
) => ({
  key,
  family,
  kind,
  milestone: "P12",
  fidelity: "N" as const,
  disposition: { state: "in-scope" as const },
  ...over,
});

const inv = (units: Inventory["units"]): Inventory => ({
  synthetic: true,
  book: "Test Book",
  edition: "t1",
  inventoryVersion: "tv1",
  units,
});

it("recognizes frozen P08 family-specific kinds without accepting unrelated kinds", () => {
  const r = reconcile(
    inv([
      unit("a", "adversary", "npc"),
      unit("b", "culture", "culture"),
      unit("c", "other", "npc"),
    ]),
    {
      synthetic: true,
      produced: [
        { key: "a", kind: "adversary" },
        { key: "b", kind: "background" },
        { key: "c", kind: "adversary" },
      ],
    },
  );
  expect(r.summary).toMatchObject({ matched: 2, wrongKind: 1 });
});
describe("parseInventory", () => {
  it("rejects blank fields, malformed pending families and coerced enums", () => {
    const r = parseInventory({
      ...inv([]),
      book: " ",
      edition: null,
      inventoryVersion: "",
      pendingFamilies: { equipment: 1 },
      units: [
        {
          ...unit("a", "f", "feature"),
          milestone: ["P12"],
          fidelity: ["N"],
          disposition: { state: ["excluded"] },
        },
        unit("b", "f", "feature", {
          disposition: { state: "excluded", reason: " " },
        }),
      ],
    });
    if (r.ok) throw new Error("accepted invalid fields");
    expect(r.errors.map((e) => e.path)).toEqual([
      "book",
      "edition",
      "inventoryVersion",
      "pendingFamilies",
      "units[0].milestone",
      "units[0].fidelity",
      "units[0].disposition",
      "units[1].disposition.reason",
    ]);
  });
  it("validates parent links independently of unit order and rejects cycles", () => {
    const child = unit("c", "f", "feature", { parent: "p" });
    const parent = unit("p", "f", "feature");
    expect.soft(parseInventory(inv([child, parent])).ok).toBe(true);
    expect
      .soft(parseInventory(inv([{ ...parent, parent: "p" }])).ok)
      .toBe(false);
    expect(parseInventory(inv([child, { ...parent, parent: "c" }])).ok).toBe(
      false,
    );
  });
  it("reports pending families as N/A without changing the denominator", () => {
    const parsed = parseInventory({
      ...inv([unit("a", "f", "feature")]),
      synthetic: false,
      pendingFamilies: { equipment: "Awaiting row detector" },
    });
    if (!parsed.ok) throw new Error("invalid inventory");
    const r = reconcile(parsed.data, { synthetic: false, produced: [] });
    expect(r.summary.expected).toBe(1);
    expect(r.families.equipment).toMatchObject({ expected: 0, status: "na" });
  });
  it("rejects duplicate keys, missing parents and bad milestones", () => {
    const r = parseInventory({
      book: "x",
      edition: "e",
      inventoryVersion: "v",
      units: [
        unit("a", "f", "feature"),
        unit("a", "f", "feature"),
        unit("c", "f", "feature", { parent: "missing" }),
        unit("d", "f", "feature", { milestone: "P999" }),
      ],
    });
    expect(r.ok).toBe(false);
    if (!r.ok)
      expect(r.errors.map((e) => e.path).sort()).toEqual(
        expect.arrayContaining([
          "units[1].key",
          "units[2].parent",
          "units[3].milestone",
        ]),
      );
  });
  it("accepts a well-formed inventory", () => {
    const r = parseInventory(
      inv([
        unit("p", "f", "background"),
        unit("c", "f", "feature", { parent: "p" }),
      ]),
    );
    expect(r.ok).toBe(true);
  });
});

describe("reconcile", () => {
  const base = inv([
    unit("v1", "virtue", "feature"),
    unit("v2", "virtue", "feature"),
    unit("v3", "virtue", "feature", {
      disposition: { state: "excluded", reason: "image-only" },
    }),
    unit("k1", "adversary", "adversary"),
  ]);

  const run = (produced: { key: string; kind: string }[]) =>
    reconcile(base, { synthetic: true, produced });

  it("detects missing units", () => {
    const r = run([{ key: "v1", kind: "feature" }]);
    expect(r.summary.missing).toBe(2); // v2 and k1
    expect(r.details.missing.map((d) => d.key).sort()).toEqual(["k1", "v2"]);
  });
  it("detects duplicates", () => {
    const r = run([
      { key: "v1", kind: "feature" },
      { key: "v1", kind: "feature" },
      { key: "v2", kind: "feature" },
      { key: "k1", kind: "adversary" },
    ]);
    expect(r.summary.duplicate).toBe(1);
  });
  it("detects wrong output kind", () => {
    const r = run([
      { key: "v1", kind: "journal" },
      { key: "v2", kind: "feature" },
      { key: "k1", kind: "adversary" },
    ]);
    expect(r.summary.wrongKind).toBe(1);
    expect(r.details.wrongKind[0]?.key).toBe("v1");
  });
  it("detects unexpected and excluded-but-produced units", () => {
    const r = run([
      { key: "v1", kind: "feature" },
      { key: "v2", kind: "feature" },
      { key: "k1", kind: "adversary" },
      { key: "ghost", kind: "feature" },
      { key: "v3", kind: "feature" },
    ]);
    expect(r.summary.unexpected).toBe(1);
    expect(r.summary.excludedProduced).toBe(1);
  });
  it("is deterministic and reports empty families as N/A", () => {
    const a = run([]);
    const b = run([]);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.families["empty-family"]).toBeUndefined();
    const r = reconcile(
      inv([
        unit("m1", "table", "table", {
          disposition: { state: "out-of-scope-confirmed" },
        }),
      ]),
      { synthetic: true, produced: [] },
    );
    expect(r.families["table"]).toMatchObject({ expected: 0, status: "na" });
  });
  it("does not count unreviewed units as failures but flags them", () => {
    const r = reconcile(
      inv([
        unit("u1", "f", "feature", { disposition: { state: "unreviewed" } }),
      ]),
      { synthetic: true, produced: [] },
    );
    expect(r.summary.missing).toBe(0);
    expect(r.summary.unreviewed).toBe(1);
  });
});
