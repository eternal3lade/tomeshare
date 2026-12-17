/**
 * LOTR Core (1P, 2020) — Common Virtues extraction profile.
 *
 * Observed book structure (from local layout analysis, P01/P04 diagnostics):
 *  - A "Common virtues" subhead opens the section; it ends at the next
 *    subhead/heading.
 *  - Each virtue begins with its ALL-CAPS name set larger than body text,
 *    glued into the same first line as the flavour text.
 *  - Mechanical effects are "♦"-prefixed runs inside body-size lines.
 *  - The analyzer yields one flow block per visual line — re-gluing and the
 *    space repair from ./text.js are required.
 *
 * Everything here is pure data-in/data-out: no PDF.js, no Foundry.
 */
import { normalizeName } from "@tomeshare/core";
import type { Warning } from "@tomeshare/schema";
import type { FlowBlock, FlowPage } from "../flow.js";
import {
  reglueLines,
  repairSpacing,
  splitBulletItems,
  toDisplayName,
} from "../text.js";

export type ExtractedVirtue = {
  name: string;
  description: string;
  effects: string[];
  pages: number[];
  warnings: Warning[];
};

export type ExtractResult = {
  virtues: ExtractedVirtue[];
  warnings: Warning[];
  stats: { sections: number; entryStarts: number };
};

const ALL_CAPS_LEAD =
  /^([A-Z][A-Z'’\-]*(?:[ \-][A-Z'’\-]+)*)(?=\s|(?=[A-Z][a-z]))/;

/**
 * Book knowledge: section titles that END "Common virtues" (from the P01
 * structure scan), and chapter-level titles that must never END it (the
 * decorative chapter title repeats inside the chapter).
 */
const DEFAULT_END_SECTIONS = [
  "cultural virtues",
  "virtues of the bardings",
  "virtues of the dwarves",
  "virtues of the elves",
  "virtues of the hobbits",
  "virtues of the men of bree",
  "virtues of the rangers",
];

function isEntryLead(block: FlowBlock, bodySize: number): boolean {
  if (block.kind !== "body" && block.kind !== "small") return false;
  if (block.size < bodySize + 0.4) return false;
  return ALL_CAPS_LEAD.test(block.text.trim());
}

/** Locate a section starting at the subhead/heading matching `title`; returns
 * blocks until a heading/subhead matching a known END section. */
function findSection(flow: FlowPage[], title: string, endSections: string[]) {
  const want = normalizeName(title);
  const ends = new Set(endSections.map((s) => normalizeName(s)));
  for (let pi = 0; pi < flow.length; pi++) {
    for (let bi = 0; bi < flow[pi]!.blocks.length; bi++) {
      const b = flow[pi]!.blocks[bi]!;
      if (
        (b.kind === "heading" || b.kind === "subhead") &&
        normalizeName(b.text) === want
      ) {
        const rest: { page: FlowPage; block: FlowBlock }[] = [];
        outer: for (let pj = pi; pj < flow.length; pj++) {
          const startBj = pj === pi ? bi + 1 : 0;
          for (let bj = startBj; bj < flow[pj]!.blocks.length; bj++) {
            const nb = flow[pj]!.blocks[bj]!;
            if (
              (nb.kind === "heading" || nb.kind === "subhead") &&
              ends.has(normalizeName(nb.text))
            ) {
              break outer;
            }
            rest.push({ page: flow[pj]!, block: nb });
          }
        }
        return rest;
      }
    }
  }
  return null;
}

/** Extract common virtues from a LOTR Core flow document. */
export function extractCommonVirtues(
  flow: FlowPage[],
  fingerprint: string,
  opts: { endSections?: string[] } = {},
): ExtractResult {
  const warnings: Warning[] = [];
  const section = findSection(
    flow,
    "common virtues",
    opts.endSections ?? DEFAULT_END_SECTIONS,
  );
  if (!section) {
    return {
      virtues: [],
      warnings: [
        {
          code: "section.not_found",
          message: "Common virtues section heading not found",
        },
      ],
      stats: { sections: 0, entryStarts: 0 },
    };
  }

  type Open = {
    name: string;
    leadBlock: FlowBlock;
    leadPage: number;
    lines: string[];
    pages: Set<number>;
    warnings: Warning[];
  };
  const entries: Open[] = [];
  let cur: Open | null = null;
  let entryStarts = 0;

  for (const { page, block } of section) {
    if (isEntryLead(block, page.bodySize)) {
      entryStarts++;
      const lead = block.text.trim().match(ALL_CAPS_LEAD)!;
      const nameSeg = lead[1]!;
      // Lookahead keeps the boundary before a glued lowercase/Capitalized word ("CONFIDENCEOvercoming…").
      const rest = block.text.trim().slice(nameSeg.length);
      cur = {
        name: toDisplayName(nameSeg),
        leadBlock: block,
        leadPage: page.page,
        lines: rest.trim() ? [rest.trim()] : [],
        pages: new Set([page.page]),
        warnings: [],
      };
      entries.push(cur);
      continue;
    }
    if (!cur) continue; // intro prose before the first virtue
    if (block.kind === "heading" || block.kind === "subhead") {
      // Any interior heading/epigraph-subhead closes the open entry: cross-heading
      // spillover is rarer than epigraph contamination in this book.
      cur = null;
      continue;
    }
    cur.lines.push(block.text);
    cur.pages.add(page.page);
  }

  const virtues: ExtractedVirtue[] = entries.map((e) => {
    const joined = repairSpacing(reglueLines(e.lines));
    const { intro, items } = splitBulletItems(joined);
    if (!intro)
      e.warnings.push({
        code: "virtue.no_intro",
        message: "Virtue has no flavour text before its first effect",
        page: e.leadPage,
      });
    if (items.length === 0)
      e.warnings.push({
        code: "virtue.no_effects",
        message: "Virtue has no mechanical effect bullets",
        page: e.leadPage,
      });
    return {
      name: e.name,
      description: intro,
      effects: items,
      pages: [...e.pages].sort((a, b) => a - b),
      warnings: e.warnings,
    };
  });

  return { virtues, warnings, stats: { sections: 1, entryStarts } };
}
