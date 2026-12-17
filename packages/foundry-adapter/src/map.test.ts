import { describe, expect, it } from "vitest";
import {
  ContentEntrySchema,
  validateEntry,
  type ContentEntry,
} from "@tomeshare/schema";
import {
  FLAG_KEY,
  formatCitation,
  mapEntry,
  planImport,
  sanitizeHtml,
} from "./index.js";

const FP = "a".repeat(64);
const prov = {
  book: { fingerprint: FP, title: "Synthetic Testbook" },
  pages: [{ start: 12 }, { start: 13, end: 14 }],
  sectionPath: ["Tests"],
};

/** Parse through the schema so fixtures are true validated output types. */
function entry(raw: unknown): ContentEntry {
  const r = ContentEntrySchema.safeParse(raw);
  if (!r.success) throw new Error(JSON.stringify(r.error.issues));
  return r.data;
}

const feature = entry({
  id: "f1a2b3c4d5e6f708",
  kind: "feature",
  name: "Example Feature",
  body: [
    { type: "paragraph", text: "Gain +1 to made-up rolls." },
    {
      type: "list",
      ordered: false,
      items: [{ text: "First effect." }, { text: "Second effect." }],
    },
  ],
  tags: ["test"],
  provenance: prov,
  warnings: [],
});

describe("mapEntry → dnd5e feat payload", () => {
  const payload = mapEntry(feature, "b".repeat(16))!;

  it("targets Item/feat with verified dnd5e 6.x system fields", () => {
    expect(payload.documentType).toBe("Item");
    const d = payload.data as Record<string, any>;
    expect(d.type).toBe("feat");
    expect(d.system.description.value).toContain(
      "<p>Gain +1 to made-up rolls.</p>",
    );
    expect(d.system.description.value).toContain("<ul><li>First effect.</li>");
    expect(d.system.source.custom).toBe("Synthetic Testbook, pp. 12, 13–14");
    expect(d.system.type.value).toBe("general");
  });

  it("embeds round-trip identity flags", () => {
    const flags = (payload.data as any).flags[FLAG_KEY];
    expect(flags.entryId).toBe("f1a2b3c4d5e6f708");
    expect(flags.bundleId).toBe("b".repeat(16));
    expect(flags.provenance.pages).toHaveLength(2);
  });

  it("fixture passes the schema entry validator", () => {
    expect(validateEntry(feature).ok).toBe(true);
  });
});

describe("journal / table / actor mappings", () => {
  it("journal → JournalEntry pages payload", () => {
    const p = mapEntry(
      entry({
        ...feature,
        id: "0000000000000001",
        kind: "journal",
        name: "Example Lore",
      }),
      "b".repeat(16),
    )!;
    expect(p.documentType).toBe("JournalEntry");
    expect((p.data as any).pages[0].text.content).toContain("<p>");
  });

  it("table → RollTable results payload (weighted)", () => {
    const p = mapEntry(
      entry({
        ...feature,
        id: "0000000000000002",
        kind: "table",
        name: "Example Table",
        body: [],
        results: [
          { text: "Alpha", weight: 2 },
          { text: "Beta", weight: 1 },
        ],
      }),
      "b".repeat(16),
    )!;
    expect(p.documentType).toBe("RollTable");
    const d = p.data as any;
    expect(d.formula).toBe("1d3");
    expect(d.results.map((r: any) => r.text)).toEqual(["Alpha", "Beta"]);
    expect(d.results.map((r: any) => r.range)).toEqual([
      [1, 2],
      [3, 3],
    ]);
  });

  it("adversary → npc actor with biography", () => {
    const p = mapEntry(
      entry({
        ...feature,
        id: "0000000000000003",
        kind: "adversary",
        name: "Example Beast",
      }),
      "b".repeat(16),
    )!;
    expect(p.documentType).toBe("Actor");
    expect((p.data as any).type).toBe("npc");
  });
});

describe("sanitizeHtml allowlist", () => {
  it("keeps allowed tags, drops all others and their attributes", () => {
    const out = sanitizeHtml(
      '<script>alert(1)</script><p onclick="x()">Text <b>bold</b> <a href="y">link</a> <td colspan="4" data-x="1">c</td>',
    );
    expect(out).toContain("<p>Text <b>bold</b>");
    expect(out).toContain("&lt;script&gt;");
    expect(out).toContain('colspan="4"');
    expect(out).not.toContain("onclick");
    expect(out).not.toContain("<a");
  });

  it("escapes raw text leaves so injection is inert", () => {
    expect(sanitizeHtml("<img src=x onerror=alert(1)>")).toBe(
      "&lt;img src=x onerror=alert(1)&gt;",
    );
  });
});

describe("planImport (duplicate-safe)", () => {
  const bundle: { bundleId: string; entries: ContentEntry[] } = {
    bundleId: "b".repeat(16),
    entries: [feature],
  };
  const existingFor = (bundleId: string) => [
    { _id: "abc123", flags: { [FLAG_KEY]: { entryId: feature.id, bundleId } } },
  ];

  it("creates when no identity match exists", () => {
    const plan = planImport(bundle, []);
    expect(plan.create).toHaveLength(1);
    expect(plan.update).toHaveLength(0);
  });

  it("skips unchanged (same bundle id)", () => {
    const plan = planImport(bundle, existingFor(bundle.bundleId));
    expect(plan.skip).toEqual([{ entryId: feature.id, reason: "unchanged" }]);
    expect(plan.create).toHaveLength(0);
  });

  it("updates in place when the bundle was regenerated", () => {
    const plan = planImport(bundle, existingFor("c".repeat(16)));
    expect(plan.update).toHaveLength(1);
    expect(plan.update[0]!._id).toBe("abc123");
  });

  it("never duplicates within one bundle", () => {
    const dup = { ...bundle, entries: [feature, feature] };
    const plan = planImport(dup, []);
    expect(plan.create).toHaveLength(1);
    expect(plan.skip).toEqual([
      { entryId: feature.id, reason: "duplicate_in_bundle" },
    ]);
  });
});

describe("formatCitation", () => {
  it("renders single and ranged pages", () => {
    expect(formatCitation(prov as never)).toBe(
      "Synthetic Testbook, pp. 12, 13–14",
    );
  });
});
