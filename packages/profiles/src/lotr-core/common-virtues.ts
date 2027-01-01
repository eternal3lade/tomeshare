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
import { reglueLines, repairSpacing, splitBulletItems } from "../text.js";

export type ExtractedVirtue = {
  name: string;
  description: string;
  effects: string[];
  pages: number[];
  /** Normalized title of the virtue section this entry came from (P12). */
  section: string;
  /**
   * Extra tags that REPLACE the default common/cultural classification
   * (inline-region entries, P20). Always includes `section:<region>`.
   */
  entryTags?: string[];
  warnings: Warning[];
};

export type ExtractResult = {
  virtues: ExtractedVirtue[];
  warnings: Warning[];
  stats: { sections: number; entryStarts: number };
};

// Latin-1 capitals included: leads like "BARUK KHAZÂD!" must not truncate at
// the accented letter; ".!?:", whitespace, or a glued Capitalized word end
// the name segment. CAP_IN is a bare class BODY (embedding a bracketed class
// inside another class would close it at its first ]).
const CAP_IN = "A-Z\\xC0-\\xD6\\xD8-\\xDE";
const ALL_CAPS_LEAD = new RegExp(
  `^([${CAP_IN}][${CAP_IN}'’\\-]*(?:[ \\-][${CAP_IN}'’\\-]+)*)(?=[\\s.!?:]|$|(?=[${CAP_IN}][a-z\\xE0-\\xF6\\xF8-\\xFF]))`,
);

/** Chapter-level headings (decorative, size ≥ 20) end any virtue section —
 * this is the only reliable end boundary for the last section in a chapter.
 * Decorative chapter titles also REPEAT inside the chapter (page top, but
 * after real section content on the page): a chapter-level heading only
 * terminates when it opens its page — preceded by nothing or only
 * display/splash material (chapter splash lines are large-size, kind small
 * running heads are never body content). */
const CHAPTER_HEADING_SIZE = 20;
const DISPLAY_MIN_SIZE = 12;

function opensPageChapter(
  page: FlowPage,
  blockIndex: number,
  block: FlowBlock,
): boolean {
  if (block.kind !== "heading" || block.size < CHAPTER_HEADING_SIZE)
    return false;
  return page.blocks
    .slice(0, blockIndex)
    .every((pb) => pb.kind === "small" || pb.size >= DISPLAY_MIN_SIZE);
}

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

/** Book knowledge: every virtue section title, common first (P12). Passing
 * this as `opts.sections` extracts the full in-scope virtue population. */
export const LOTR_VIRTUE_SECTIONS = [
  "common virtues",
  ...DEFAULT_END_SECTIONS.filter((s) => s !== "cultural virtues"),
];

/** Book knowledge (P20): rule-box regions that sit structurally adjacent to
 * the virtue sections but do not open one with a section subhead, so their
 * virtue headings are missed by the section scan. Only the inline heading
 * forms are considered there — a run-in heading mid-paragraph, or a
 * multi-line display heading; a single-line term lead like an entry lead is
 * never promoted (this is what keeps adjacent reward term-lists out). */
export type VirtueInlineRegion = { title: string; start: RegExp };
export const LOTR_VIRTUE_INLINE_REGIONS: VirtueInlineRegion[] = [
  { title: "items of superior worth", start: /^items of superior worth$/i },
];

function isEntryLead(block: FlowBlock, bodySize: number): boolean {
  if (block.kind !== "body" && block.kind !== "small") return false;
  if (block.size < bodySize + 0.4) return false;
  return ALL_CAPS_LEAD.test(block.text.trim());
}

/**
 * Inline ALL-CAPS headings inside merged body/small blocks (P20). Entry names
 * such as "run-in" virtue headings printed mid-paragraph survive only as
 * isolated all-caps item runs (block.capsRuns, preserved by the flow layer);
 * paragraph prose and mid-sentence emphasis never appear as an isolated run of
 * entry size. A run starts a heading when (a) prose precedes it in the block
 * (run-in heading), or (b) allowDisplayLead and it is a lead run continued on
 * the next line at the same size and left edge — a box title, not a term
 * lead. A run that only continues the heading just started (whitespace-only
 * gap, e.g. a wrapped title line) never opens its own entry. Runs below the
 * entry-size gate are emphasis/epigraph text, never headings.
 */
function findInlineHeads(
  block: FlowBlock,
  bodySize: number,
  opts: { allowDisplayLead: boolean },
): { name: string; start: number; end: number }[] {
  const runs = block.capsRuns;
  if (!runs || !runs.length) return [];
  const text = block.text;
  const leadAt = text.length - text.replace(/^\s+/, "").length;
  const heads: { name: string; start: number; end: number }[] = [];
  let cursor = 0;
  for (const run of runs) {
    if (run.size < bodySize + 0.4) continue;
    const idx = text.indexOf(run.text, cursor);
    if (idx < 0) continue; // not a verbatim substring: leave unjudged
    cursor = idx + run.text.length;
    const last = heads[heads.length - 1];
    if (last && !text.slice(last.end, idx).trim()) {
      last.end = cursor; // continuation line of the open title
      continue;
    }
    const isLead = idx === leadAt;
    let isHead = !isLead;
    if (isLead && opts.allowDisplayLead) {
      const next = runs[runs.indexOf(run) + 1];
      isHead =
        !!next &&
        next.size - run.size < 0.5 &&
        run.size - next.size < 0.5 &&
        Math.abs(next.x - run.x) < 10;
    }
    if (isHead)
      heads.push({ name: displayName(run.text), start: idx, end: cursor });
  }
  return heads;
}

/** First block position matching any requested virtue-section title — the end
 * bound of an inline region (regions are defined relative to the sections). */
function firstSectionStart(
  flow: FlowPage[],
  wanted: string[],
): { pi: number; bi: number } | null {
  for (let pi = 0; pi < flow.length; pi++)
    for (let bi = 0; bi < flow[pi]!.blocks.length; bi++) {
      const b = flow[pi]!.blocks[bi]!;
      if (
        (b.kind === "heading" || b.kind === "subhead") &&
        wanted.includes(normalizeName(b.text))
      )
        return { pi, bi };
    }
  return null;
}

/** toDisplayName extended for accented capitals ("BARUK KHAZÂD!" must title-
 * case, not return unchanged). Kept here because text.ts is not owned by P12. */
function displayName(segment: string): string {
  const trimmed = segment.trim().replace(/\s+/g, " ");
  if (!new RegExp(`^[${CAP_IN}][${CAP_IN}'’\\- ]+$`).test(trimmed))
    return trimmed;
  return trimmed
    .toLowerCase()
    .split(/([ -])/)
    .map((part) =>
      /^[a-z\xE0-\xF6\xF8-\xFF]/.test(part)
        ? part[0]!.toUpperCase() + part.slice(1)
        : part,
    )
    .join("");
}

/** Locate a section starting at the subhead/heading matching `title`; returns
 * blocks until a heading/subhead matching a known END section, another
 * requested virtue section, or a chapter-level heading. */
function findSection(
  flow: FlowPage[],
  title: string,
  ends: Set<string>,
): { page: FlowPage; block: FlowBlock }[] | null {
  const want = normalizeName(title);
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
              (ends.has(normalizeName(nb.text)) ||
                opensPageChapter(flow[pj]!, bj, nb))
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

/** Extract virtues from a LOTR Core flow document. By default only the
 * "Common virtues" section is scanned; pass `opts.sections` (see
 * LOTR_VIRTUE_SECTIONS) to extract the cultural virtue sections as well, and
 * `opts.inlineRegions` (see LOTR_VIRTUE_INLINE_REGIONS) to also recover
 * run-in virtue headings printed in rule-box regions beside the sections
 * (P20). */
export function extractCommonVirtues(
  flow: FlowPage[],
  fingerprint: string,
  opts: {
    endSections?: string[];
    sections?: string[];
    /** Inline-heading regions to scan in addition to the sections (P20). */
    inlineRegions?: VirtueInlineRegion[];
  } = {},
): ExtractResult {
  const warnings: Warning[] = [];
  const requested = opts.sections ?? ["common virtues"];
  const extraEnds = (opts.endSections ?? DEFAULT_END_SECTIONS).map((s) =>
    normalizeName(s),
  );
  const wanted = requested.map((s) => normalizeName(s));
  type Open = {
    name: string;
    leadBlock: FlowBlock;
    leadPage: number;
    section: string;
    lines: string[];
    pages: Set<number>;
    entryTags?: string[];
    warnings: Warning[];
  };
  const entries: Open[] = [];
  let sectionsFound = 0;
  let entryStarts = 0;

  for (const title of requested) {
    // Every section ends at any other known virtue section title, the
    // configured extra end titles, or a chapter-level heading (in findSection).
    const ends = new Set([
      ...extraEnds,
      ...wanted.filter((s) => s !== normalizeName(title)),
    ]);
    const section = findSection(flow, title, ends);
    if (!section) {
      warnings.push({
        code: "section.not_found",
        message: `Virtue section heading not found: ${title}`,
      });
      continue;
    }
    sectionsFound++;
    let cur: Open | null = null;
    for (const { page, block } of section) {
      if (isEntryLead(block, page.bodySize)) {
        entryStarts++;
        const lead = block.text.trim().match(ALL_CAPS_LEAD)!;
        const nameSeg = lead[1]!;
        // Lookahead keeps the boundary before a glued lowercase/Capitalized word ("CONFIDENCEOvercoming…").
        const rest = block.text.trim().slice(nameSeg.length);
        cur = {
          name: displayName(nameSeg),
          leadBlock: block,
          leadPage: page.page,
          section: normalizeName(title),
          lines: rest.trim() ? [rest.trim()] : [],
          pages: new Set([page.page]),
          warnings: [],
        };
        entries.push(cur);
        continue;
      }
      if (block.kind === "heading" || block.kind === "subhead") {
        // Any interior heading/epigraph-subhead closes the open entry: cross-heading
        // spillover is rarer than epigraph contamination in this book.
        cur = null;
        continue;
      }
      if (block.size >= DISPLAY_MIN_SIZE) {
        // Display-size body (chapter splash like "C H A P T E R 5") is never
        // entry prose: it closes the open entry instead of joining it.
        cur = null;
        continue;
      }
      const heads = findInlineHeads(block, page.bodySize, {
        allowDisplayLead: false,
      });
      if (!heads.length) {
        if (cur) {
          // intro prose before the first virtue is dropped
          cur.lines.push(block.text);
          cur.pages.add(page.page);
        }
        continue;
      }
      // Run-in headings printed inside paragraph prose (P20): text before a
      // heading closes the current entry, each heading opens a new entry, and
      // the remainder of the block continues the last one.
      let cursor = 0;
      for (const h of heads) {
        const before = block.text.slice(cursor, h.start);
        if (cur && before.trim()) cur.lines.push(before);
        entryStarts++;
        cur = {
          name: h.name,
          leadBlock: block,
          leadPage: page.page,
          section: normalizeName(title),
          lines: [],
          pages: new Set([page.page]),
          warnings: [],
        };
        entries.push(cur);
        cursor = h.end;
      }
      const rest = block.text.slice(cursor);
      if (rest.trim() && cur) {
        cur.lines.push(rest);
        cur.pages.add(page.page);
      }
    }
  }

  // Inline regions (P20): rule-box regions structurally adjacent to the
  // virtue chapters that open with a plain body block instead of a section
  // subhead. Only inline heading forms count there (see findInlineHeads), and
  // a region entry never carries prose across blocks — its body is the
  // remainder of its own block.
  for (const region of opts.inlineRegions ?? []) {
    const endPos = firstSectionStart(flow, wanted);
    if (!endPos) break; // regions are defined relative to a scanned section
    let inRegion = false;
    outerRegion: for (let pi = 0; pi < flow.length; pi++) {
      const page = flow[pi]!;
      for (let bi = 0; bi < page.blocks.length; bi++) {
        if (pi === endPos.pi && bi >= endPos.bi) break outerRegion;
        const block = page.blocks[bi]!;
        if (!inRegion) {
          if (region.start.test(block.text.trim())) inRegion = true;
          continue; // the region start header itself is never an entry
        }
        if (block.kind === "heading" || block.kind === "subhead") continue;
        if (block.size >= DISPLAY_MIN_SIZE) continue;
        for (const h of findInlineHeads(block, page.bodySize, {
          allowDisplayLead: true,
        })) {
          entryStarts++;
          entries.push({
            name: h.name,
            leadBlock: block,
            leadPage: page.page,
            section: normalizeName(region.title),
            lines: [block.text.slice(h.end)].filter((s) => s.trim()),
            pages: new Set([page.page]),
            warnings: [],
            entryTags: [`section:${normalizeName(region.title)}`, "inline"],
          });
        }
      }
    }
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
      section: e.section,
      ...(e.entryTags ? { entryTags: e.entryTags } : {}),
      warnings: e.warnings,
    };
  });

  return {
    virtues,
    warnings,
    stats: { sections: sectionsFound, entryStarts },
  };
}
