import { describe, expect, it } from "vitest";
import {
  CURRENT_SCHEMA_VERSION,
  bundleJsonSchema,
  validateBundle,
  validateEntry,
} from "./index.js";
import { BlockSchema } from "./v1.js";

/** Synthetic bundle used by these tests. Contains no text from any product. */
function syntheticBundle(overrides: Record<string, unknown> = {}) {
  const fp = "a".repeat(64);
  const entry = {
    id: "0123456789abcdef",
    kind: "feature",
    name: "Synthetic Example Feature",
    body: [
      { type: "paragraph", text: "<p>Placeholder prose for tests only.</p>" },
      {
        type: "list",
        ordered: false,
        items: [{ text: "alpha" }, { text: "beta" }],
      },
    ],
    provenance: {
      book: { fingerprint: fp, title: "Synthetic Test Book" },
      pages: [{ start: 10, end: 11 }],
      sectionPath: ["Chapter I", "Example"],
    },
  };
  return {
    schemaVersion: 1,
    bundleId: "deadbeefdeadbeef",
    generatedAt: new Date().toISOString(),
    book: { fingerprint: fp, title: "Synthetic Test Book" },
    entries: [entry],
    ...overrides,
  };
}

describe("bundle validation", () => {
  it("rejects reversed page ranges but allows single-page references", () => {
    const entry = syntheticBundle().entries[0]!;
    const withPage = (end?: number) =>
      validateEntry({
        ...entry,
        provenance: {
          ...entry.provenance,
          pages: [{ start: 10, end }],
        },
      });
    expect(withPage().ok).toBe(true);
    expect(withPage(10).ok).toBe(true);
    expect(withPage(9)).toMatchObject({
      ok: false,
      errors: [{ path: "provenance.pages.0.end" }],
    });
  });

  it.each([0, -1])("rejects table result weight %i", (weight) => {
    expect(
      validateEntry({
        ...syntheticBundle().entries[0]!,
        kind: "table",
        results: [{ text: "Synthetic", weight }],
      }).ok,
    ).toBe(false);
  });

  it("reports duplicate ids and foreign provenance at the offending entry", () => {
    const bundle = syntheticBundle();
    const entry = bundle.entries[0]!;
    bundle.entries.push({
      ...entry,
      name: "Different synthetic name",
      provenance: {
        ...entry.provenance,
        book: { ...entry.provenance.book, fingerprint: "b".repeat(64) },
      },
    });
    const result = validateBundle(bundle);
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.errors.map((e) => e.path)).toEqual(
        expect.arrayContaining([
          "entries.1.id",
          "entries.1.provenance.book.fingerprint",
        ]),
      );
  });

  it("accepts a valid synthetic bundle and applies defaults", () => {
    const result = validateBundle(syntheticBundle());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const data = result.data as {
      entries: { warnings: unknown[]; automation: { enabled: boolean } }[];
    };
    const entry = data.entries[0]!;
    expect(entry.warnings).toEqual([]);
    expect(entry.automation.enabled).toBe(false);
  });

  it("rejects unknown entry kinds with a path-pointing error", () => {
    const bad = syntheticBundle({
      entries: [
        {
          ...((syntheticBundle().entries as object[])[0] ?? {}),
          kind: "weapon",
        },
      ],
    });
    const result = validateBundle(bad);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.some((e) => e.path.startsWith("entries.0.kind"))).toBe(
      true,
    );
  });

  it("rejects malformed content ids", () => {
    const bad = syntheticBundle({
      entries: [
        { ...(syntheticBundle().entries as object[])[0]!, id: "NOT-AN-ID" },
      ],
    });
    const result = validateBundle(bad);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.some((e) => e.path.endsWith(".id"))).toBe(true);
  });

  it("rejects a future/unknown schemaVersion explicitly", () => {
    const result = validateBundle(syntheticBundle({ schemaVersion: 99 }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]!.message).toContain("unsupported schemaVersion 99");
  });

  it("rejects missing schemaVersion", () => {
    const obj = syntheticBundle() as Record<string, unknown>;
    delete obj["schemaVersion"];
    const result = validateBundle(obj);
    expect(result.ok).toBe(false);
  });

  it("validateEntry works standalone", () => {
    const entry = (syntheticBundle().entries as object[])[0]!;
    expect(validateEntry(entry).ok).toBe(true);
  });

  it("current version constant matches the bundled version literal", () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(1);
  });
});

describe("rich text blocks", () => {
  it("accepts the full block vocabulary", () => {
    const blocks = [
      { type: "heading", level: 2, text: "Section" },
      { type: "paragraph", text: "<p>text</p>" },
      { type: "definition", term: "Term", text: "Meaning" },
      { type: "quote", text: "Quoted synthetic line" },
      {
        type: "table",
        header: ["A", "B"],
        rows: [[{ text: "1" }, { text: "2", colspan: 1 }]],
      },
    ];
    for (const block of blocks) {
      expect(BlockSchema.safeParse(block).success, JSON.stringify(block)).toBe(
        true,
      );
    }
  });

  it("rejects out-of-range heading levels", () => {
    expect(
      BlockSchema.safeParse({ type: "heading", level: 7, text: "x" }).success,
    ).toBe(false);
  });
});

describe("JSON Schema export", () => {
  it("produces a draft-2020-12 schema document", () => {
    const js = bundleJsonSchema() as {
      $schema?: string;
      properties?: Record<string, unknown>;
    };
    expect(js.$schema).toContain("draft/2020-12");
    expect(js.properties && "entries" in js.properties).toBe(true);
  });
});

describe("background extension (P06, DL-010)", () => {
  const bgBase = () => ({
    id: "2222222222222222",
    kind: "background",
    name: "Synthetic Culture",
    provenance: {
      book: { fingerprint: "a".repeat(64), title: "Synthetic Test Book" },
      pages: [{ start: 30, end: 31 }],
      sectionPath: ["Cultures"],
    },
  });

  it("accepts a pre-extension background and defaults new fields", () => {
    const result = validateEntry(bgBase());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const entry = result.data as Record<string, unknown>;
    expect(entry["features"]).toEqual([]);
    expect(entry["relationships"]).toEqual([]);
    expect(entry["skillProficiencies"]).toEqual([]);
  });

  it("accepts structured features and relationships", () => {
    const result = validateEntry({
      ...bgBase(),
      skillProficiencies: ["Explore", "Old Lore"],
      features: ["0123456789abcdef"],
      relationships: [
        { type: "background", name: "Synthetic Background" },
        {
          type: "feature",
          name: "Archers of the Synthetic Vale",
          entryId: "0123456789abcdef",
        },
      ],
    });
    expect(result.ok).toBe(true);
  });

  it("rejects malformed relationship types", () => {
    const result = validateEntry({
      ...bgBase(),
      relationships: [{ type: "Bad Type", name: "x" }],
    });
    expect(result.ok).toBe(false);
  });
});
