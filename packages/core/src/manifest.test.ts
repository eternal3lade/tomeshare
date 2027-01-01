import { describe, expect, it } from "vitest";
import { chunkId, libraryKey, planChunks, selectChunks } from "./manifest.js";

const FP = "a".repeat(64);
const hex = (n: number, c: string) =>
  c.repeat(0) + n.toString(16).padStart(16, "0");
const ENTRY = (n: number) => hex(n, "");

describe("transport helpers (P09, DL-012)", () => {
  it.each([NaN, Infinity, 1.5])("rejects invalid window %s", (size) => {
    expect(() => planChunks("lib", [ENTRY(1)], size)).toThrow(/maxEntries/);
  });
  it("rejects malformed ids and duplicate chunk membership before hashing", () => {
    expect(() => planChunks("lib", ["bad"], 2)).toThrow();
    expect(() => chunkId("lib", ["bad"])).toThrow();
    expect(() => chunkId("lib", [ENTRY(1), ENTRY(1)])).toThrow();
  });
  it("rejects ambiguous library separators", () => {
    expect(() => libraryKey(FP, "a\0b", "c")).toThrow();
    expect(() => libraryKey(FP, "a", "b\0c")).toThrow();
  });
  const chunks = [[1, 2], [3, 4], [5]].map((ids, i) => ({
    chunkId: ENTRY(i),
    entries: ids.map(ENTRY),
    digest: FP,
    bytes: 1,
  }));
  it("closes dependencies of co-shipped entries through cycles", () => {
    const edges = [
      [2, 3],
      [4, 5],
      [5, 1],
    ].map(([a, b]) => ({ from: ENTRY(a!), to: ENTRY(b!) }));
    expect(selectChunks({ chunks, edges }, [ENTRY(1)])).toEqual(chunks);
  });
  it("rejects ambiguous ownership instead of selecting the last chunk", () => {
    expect(() =>
      selectChunks(
        {
          chunks: [...chunks, { ...chunks[0]!, chunkId: ENTRY(9) }],
          edges: [],
        },
        [ENTRY(1)],
      ),
    ).toThrow();
  });
  it("libraryKey is stable across versions and independent of chunking", () => {
    const k1 = libraryKey(FP, "lotr-core", "one");
    expect(k1).toMatch(/^[0-9a-f]{16}$/);
    expect(libraryKey(FP, "lotr-core", "one")).toEqual(k1);
    expect(libraryKey(FP, "lotr-core", "two")).not.toEqual(k1);
    expect(libraryKey(FP, "lotr-rules", "one")).not.toEqual(k1);
  });

  it("planChunks is order-invariant: shuffled input yields identical chunks", () => {
    const ids = Array.from({ length: 23 }, (_, i) => ENTRY(i + 1));
    const a = planChunks("lib", ids, 8);
    const shuffled = [...ids]
      .sort(() => (ids.indexOf(ids[0]!) % 2 === 0 ? -1 : 1))
      .reverse()
      .sort();
    const b = planChunks("lib", [...ids].reverse(), 8);
    const c = planChunks("lib", shuffled, 8);
    expect(a).toEqual(b);
    expect(a).toEqual(c);
    expect(a.map((c) => c.length)).toEqual([8, 8, 7]);
    expect(chunkId("lib", a[0]!)).toEqual(chunkId("lib", [...a[0]!].reverse()));
  });

  it("deduplicates entry ids before chunking", () => {
    const ids = [ENTRY(1), ENTRY(2), ENTRY(1)];
    expect(planChunks("lib", ids, 10).flat()).toEqual([ENTRY(1), ENTRY(2)]);
  });

  it("selectChunks closes transitively over dependency edges", () => {
    const chunks = [
      { chunkId: "c0", digest: "", bytes: 1, entries: [ENTRY(1), ENTRY(2)] },
      { chunkId: "c1", digest: "", bytes: 1, entries: [ENTRY(3)] },
      { chunkId: "c2", digest: "", bytes: 1, entries: [ENTRY(4)] },
    ] as never;
    const edges = [
      { from: ENTRY(3), to: ENTRY(2) },
      { from: ENTRY(2), to: ENTRY(1) },
    ];
    const selected = selectChunks({ chunks, edges } as never, [ENTRY(3)]);
    expect(selected.map((c) => c.chunkId)).toEqual(["c0", "c1"]);
    // unrelated chunk not dragged in
    expect(
      selectChunks({ chunks, edges } as never, [ENTRY(3), ENTRY(4)]).map(
        (c) => c.chunkId,
      ),
    ).toEqual(["c0", "c1", "c2"]);
  });

  it("selection of unknown entries throws (never silently skips)", () => {
    const chunks = [
      { chunkId: "c0", digest: "", bytes: 1, entries: [ENTRY(1)] },
    ] as never;
    expect(() =>
      selectChunks({ chunks, edges: [] } as never, ["ffffffffffffffff"]),
    ).toThrow(/not in the manifest/);
  });
});
