/**
 * LOTR Core bundle assembly (P10): turns extractor output into schema-shaped
 * content entries. Moved out of tools/run-p06.mjs — that script was
 * sample-specific; the CLI drives this module instead. Identity still comes
 * from `stableId` here; the CLI applies the collision policy (assignIds)
 * across the whole run, so ids stay byte-identical for non-colliding records.
 */
import { stableId } from "@tomeshare/core";
import type { ContentEntry } from "@tomeshare/schema";
import type { CultureExtractResult } from "./heroic-cultures.js";
import type { ExtractResult } from "./common-virtues.js";
import type { AdversaryExtractResult } from "./adversaries.js";

export type AssembleOpts = {
  fingerprint: string;
  bookTitle: string;
  edition: string;
};

function prov(o: AssembleOpts, pages: number[], sectionPath: string[]) {
  return {
    book: {
      fingerprint: o.fingerprint,
      title: o.bookTitle,
      edition: o.edition,
    },
    pages: pages.map((p) => ({ start: p })),
    sectionPath,
  };
}

export function assembleVirtues(
  res: ExtractResult,
  o: AssembleOpts,
): ContentEntry[] {
  return res.virtues.map(
    (v) =>
      ({
        id: stableId(o.fingerprint, "feature", v.name),
        kind: "feature" as const,
        name: v.name,
        body: [
          ...(v.description
            ? [{ type: "paragraph" as const, text: v.description }]
            : []),
          ...(v.effects.length
            ? [
                {
                  type: "list" as const,
                  ordered: false,
                  items: v.effects.map((text) => ({ text })),
                },
              ]
            : []),
        ],
        tags: [
          "virtue",
          ...(v.entryTags ??
            (v.section === "common virtues"
              ? ["common"]
              : ["cultural", `section:${v.section}`])),
          "lotr-core",
        ],
        provenance: prov(o, v.pages, [
          v.entryTags
            ? "Rule Boxes"
            : v.section === "common virtues"
              ? "Common Virtues"
              : "Cultural Virtues",
          v.name,
        ]),
        warnings: v.warnings,
      }) as unknown as ContentEntry,
  );
}

export function assembleHeroicCultures(
  res: CultureExtractResult,
  o: AssembleOpts,
): ContentEntry[] {
  const out: ContentEntry[] = [];
  for (const c of res.cultures) {
    const featureEntries = c.features.map((f) => ({
      id: stableId(o.fingerprint, "feature", `${c.name} / ${f.name}`),
      kind: "feature" as const,
      name: f.name,
      body: [{ type: "paragraph" as const, text: f.text }],
      tags: ["culture-feature", "heroic-culture", "lotr-core"],
      provenance: prov(o, c.pages, [
        "Heroic Cultures",
        c.name,
        "Cultural traits",
      ]),
      warnings: [],
    }));
    out.push(...(featureEntries as unknown as ContentEntry[]));
    out.push({
      id: stableId(o.fingerprint, "background", c.name),
      kind: "background" as const,
      name: c.name,
      body: [
        ...c.quotes.map((text) => ({ type: "quote" as const, text })),
        ...(c.intro ? [{ type: "paragraph" as const, text: c.intro }] : []),
        ...(c.description
          ? [
              {
                type: "heading" as const,
                level: 2 as const,
                text: "Description",
              },
              { type: "paragraph" as const, text: c.description },
            ]
          : []),
        ...(c.typicalNames
          ? [
              {
                type: "heading" as const,
                level: 2 as const,
                text: "Typical Names",
              },
              { type: "paragraph" as const, text: c.typicalNames },
            ]
          : []),
        {
          type: "heading" as const,
          level: 2 as const,
          text: "Cultural Traits",
        },
        ...c.traits.map((t) => ({
          type: "definition" as const,
          term: t.lead,
          text: t.text,
        })),
      ],
      skillProficiencies: [
        ...new Set(
          c.backgrounds.flatMap((b) =>
            b.skillProficiencies ? b.skillProficiencies.split(/,\s*/) : [],
          ),
        ),
      ],
      toolProficiencies: [
        ...new Set(
          c.backgrounds.flatMap((b) =>
            b.toolProficiency ? [b.toolProficiency] : [],
          ),
        ),
      ],
      features: featureEntries.map((f) => f.id),
      relationships: [
        ...featureEntries.map((f, i) => ({
          type: "feature",
          name: f.name,
          entryId: f.id,
          note: c.features[i]?.text.slice(0, 200),
        })),
        ...c.backgrounds.map((b) => ({
          type: "background",
          name: b.name,
          note: b.text.slice(0, 200),
        })),
      ],
      tags: ["heroic-culture", "lotr-core"],
      provenance: prov(o, c.pages, ["Heroic Cultures", c.name]),
      warnings: c.warnings,
    } as unknown as ContentEntry);
  }
  return out;
}

export function assembleAdversaries(
  res: AdversaryExtractResult,
  o: AssembleOpts,
): ContentEntry[] {
  return res.adversaries.map(
    (a) =>
      ({
        id: stableId(o.fingerprint, "adversary", a.name),
        kind: "adversary" as const,
        name: a.name,
        body: a.biography
          ? [{ type: "paragraph" as const, text: a.biography }]
          : [],
        scores: a.scores,
        stats: a.stats,
        traits: a.traits.map((t) => ({
          name: t.name,
          body: [{ type: "paragraph" as const, text: t.text }],
          warnings: [],
        })),
        attacks: a.attacks.map((x) => ({
          name: x.name,
          toHit: `+${x.toHit}`,
          damage: x.damage,
          body: [{ type: "paragraph" as const, text: x.text }],
        })),
        reactions: a.reactions.map((x) => ({
          name: x.name,
          body: [{ type: "paragraph" as const, text: x.text }],
          warnings: [],
        })),
        tags: ["adversary", "lotr-core"],
        provenance: prov(o, a.pages, ["Adversaries", a.name]),
        warnings: a.warnings,
      }) as unknown as ContentEntry,
  );
}

/** Deterministic synthetic table (no book content): verifies the RollTable
 * path end-to-end without copyrighted text. */
export function syntheticTables(
  o: AssembleOpts,
  count: number,
  rows = 12,
): ContentEntry[] {
  const out: ContentEntry[] = [];
  for (let t = 0; t < count; t++) {
    const name = `TomeShare Synthetic Table ${String.fromCharCode(65 + t)}`;
    out.push({
      id: stableId(o.fingerprint, "table", name),
      kind: "table" as const,
      name,
      body: [],
      tags: ["synthetic", "test"],
      provenance: prov(o, [1], ["Synthetic fixtures"]),
      warnings: [],
      results: Array.from({ length: rows }, (_, i) => ({
        text: `Synthetic result ${i + 1}`,
        weight: 1,
        range: { min: i + 1, max: i + 1 },
      })),
    } as unknown as ContentEntry);
  }
  return out;
}
