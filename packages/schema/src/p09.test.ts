import { describe, expect, it } from "vitest";
import { validateBundle, validateEntry, validateManifest } from "./index.js";

const FP = "b".repeat(64);

function baseEntry(kind: string, extra: Record<string, unknown> = {}) {
  return {
    id: "0123456789abcdef",
    kind,
    name: "Synthetic Example",
    body: [],
    provenance: {
      book: { fingerprint: FP },
      pages: [{ start: 1 }],
      sectionPath: [],
    },
    ...extra,
  };
}

describe("P09 additive schema extensions (DL-012)", () => {
  it("validates an equipment entry", () => {
    const r = validateEntry(
      baseEntry("equipment", {
        price: "2s 6d",
        burden: "Light",
        category: "weapon, light",
        columns: { damage: "5", skill: "Battle", "hidden-detached": "6" },
      }),
    );
    expect(r.ok).toBe(true);
  });

  it("round-trips links, choices and an explicit sourceKey", () => {
    const entry = baseEntry("background", {
      provenance: {
        book: { fingerprint: FP },
        pages: [{ start: 30, end: 31 }],
        sectionPath: ["Cultures"],
        sourceKey: { version: 1, key: "culture:beornings" },
      },
      links: [{ role: "has-virtue", name: "Rash Oath" }],
      choices: {
        min: 1,
        max: 1,
        options: [{ name: "Option A" }, { name: "Option B" }],
      },
    });
    const first = validateEntry(entry);
    expect(first.ok).toBe(true);
    // JSON round-trip keeps validity (schema exports/imports identical shape)
    const again = validateEntry(JSON.parse(JSON.stringify(entry)));
    expect(again.ok).toBe(true);
  });

  it("validates class progression and adversary activities", () => {
    expect(
      validateEntry(
        baseEntry("class", {
          progression: [
            {
              level: 1,
              cells: { "Fellowship Head": "1", Features: "Callings Feature" },
            },
          ],
        }),
      ).ok,
    ).toBe(true);
    expect(
      validateEntry(
        baseEntry("adversary", {
          activities: [{ name: "Growl", body: [] }],
        }),
      ).ok,
    ).toBe(true);
  });

  it("accepts image blocks and table result ranges; rejects malformed ones", () => {
    expect(
      validateEntry(
        baseEntry("journal", {
          body: [
            {
              type: "image",
              page: 218,
              rect: [0.05, 0.05, 0.95, 0.95],
              alt: "Chapter plate",
            },
            {
              type: "table",
              header: ["Roll"],
              rows: [[{ text: "01-10" }]],
              results: undefined,
            },
          ],
        }),
      ).ok,
    ).toBe(true);
    expect(
      validateEntry(
        baseEntry("journal", {
          body: [{ type: "image", page: 218, rect: [0.05, 1.5, 0.95, 0.95] }],
        }),
      ).ok,
    ).toBe(false);
    expect(
      validateEntry(
        baseEntry("table", {
          results: [{ text: "a", range: { min: 20, max: 10 } }],
        }),
      ).ok,
    ).toBe(false);
  });

  it("rejects unknown kinds and unknown schema versions", () => {
    expect(validateEntry(baseEntry("mountain")).ok).toBe(false);
    expect(
      validateBundle({
        schemaVersion: 2,
        bundleId: "0000000000000000",
        generatedAt: new Date().toISOString(),
        book: { fingerprint: FP },
        entries: [baseEntry("journal")],
      }).ok,
    ).toBe(false);
  });

  it("old-shape bundles (no P09 fields) remain valid", () => {
    const r = validateBundle({
      schemaVersion: 1,
      bundleId: "0000000000000000",
      generatedAt: new Date().toISOString(),
      book: { fingerprint: FP },
      entries: [baseEntry("feature")],
    });
    expect(r.ok).toBe(true);
  });
});

function manifestBase() {
  const e = (n: string) => n.repeat(16);
  const chunk = (id: string, entries: string[]) => ({
    chunkId: id.repeat(16),
    digest: "d".repeat(64),
    bytes: 100,
    entries,
  });
  return {
    manifestVersion: 1,
    libraryKey: "1".repeat(16),
    book: { fingerprint: FP },
    profileVersion: "p1",
    schemaVersion: 1,
    mapperVersion: "m1",
    generatedAt: new Date().toISOString(),
    counts: { chunks: 1, entries: 2 },
    chunks: [chunk("1", [e("1"), e("2")])],
    edges: [{ from: e("1"), to: e("2") }],
  };
}

describe("transport manifest validation (P09)", () => {
  it("rejects duplicate dependency edges", () => {
    const m = manifestBase();
    m.edges.push({ ...m.edges[0]! });
    expect(validateManifest(m).ok).toBe(false);
  });
  it("rejects self dependencies", () => {
    const m = manifestBase();
    m.edges[0]!.to = m.edges[0]!.from;
    expect(validateManifest(m).ok).toBe(false);
  });
  it.each(["profileVersion", "mapperVersion"])("rejects blank %s", (field) => {
    expect(validateManifest({ ...manifestBase(), [field]: " " }).ok).toBe(
      false,
    );
  });
  it("rejects whitespace-only source keys", () => {
    const entry = baseEntry("equipment");
    expect(
      validateEntry({
        ...entry,
        provenance: {
          ...entry.provenance,
          sourceKey: { version: 1, key: " " },
        },
      }).ok,
    ).toBe(false);
  });
  it("accepts a well-formed manifest", () => {
    const r = validateManifest(manifestBase());
    expect(r.ok).toBe(true);
  });
  it("rejects count mismatches", () => {
    const m = manifestBase();
    m.counts.entries = 3;
    expect(validateManifest(m).ok).toBe(false);
  });
  it("rejects an entry appearing in two chunks", () => {
    const m = manifestBase();
    m.chunks.push({ ...m.chunks[0] });
    m.counts.chunks = 2;
    expect(validateManifest(m).ok).toBe(false);
  });
  it("rejects edges referencing unknown entries", () => {
    const m = manifestBase();
    m.edges.push({ from: "9".repeat(16), to: "1".repeat(16) });
    expect(validateManifest(m).ok).toBe(false);
  });
  it("rejects unknown manifest versions", () => {
    const m = { ...manifestBase(), manifestVersion: 2 };
    expect(validateManifest(m).ok).toBe(false);
  });
});
