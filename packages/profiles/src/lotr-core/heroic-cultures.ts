/**
 * LOTR Core (1P, 2020) — Heroic Cultures extraction profile.
 *
 * Observed book structure (P06 diagnostics, pp. 29–45):
 *  - Each culture starts at the TOP of a page: its prose begins in the FIRST
 *    column while the decorative culture name (ALL CAPS, size 30–33, possibly
 *    on two lines) sits in the LAST column of the same page.
 *  - Section subheads (size 12) delimit: description / typical names /
 *    cultural traits / backgrounds. Epigraph quotes are small subheads or
 *    quote-marked body lines.
 *  - Cultural traits are "Lead[-Word]. text" items; some leads (Size, Speed,
 *    Languages, …) are generic traits, others are named features.
 *  - Backgrounds are ALL-CAPS name leads glued to prose, with trailing
 *    "Skill Proficiencies:", "Tool Proficiency:", "Distinctive Features:".
 *
 * Culture NAMES are book knowledge passed in via opts (data-in), so this
 * module stays generic over books. Space repair only restores lower→Upper
 * glues (P04 limitation L1); expectations are conservative.
 */
import { normalizeName } from "@tomeshare/core";
import type { Warning } from "@tomeshare/schema";
import type { FlowBlock, FlowPage } from "../flow.js";
import { reglueLines, repairSpacing, toDisplayName } from "../text.js";
import { nameMatchKey } from "./reconcile.js";

export type CultureTrait = { lead: string; text: string };
export type CultureFeature = { name: string; text: string };
export type BackgroundSuggestion = {
  name: string;
  text: string;
  skillProficiencies?: string;
  toolProficiency?: string;
  distinctiveFeatures?: string;
};

export type ExtractedCulture = {
  name: string;
  intro: string;
  description: string;
  typicalNames: string;
  quotes: string[];
  traits: CultureTrait[];
  features: CultureFeature[];
  backgrounds: BackgroundSuggestion[];
  pages: number[];
  warnings: Warning[];
};

export type CultureExtractResult = {
  cultures: ExtractedCulture[];
  warnings: Warning[];
  stats: { cultures: number };
};

export type CultureOpts = {
  /** Known culture names (normalized or display); book knowledge as data. */
  cultures: string[];
  /** Select a single culture by display name. */
  name?: string;
};

/** Book knowledge (LOTR Core): trait leads that are NOT named features. */
export const GENERIC_TRAIT_LABELS = new Set([
  "ability score increase",
  "adventuring age",
  "size",
  "speed",
  "languages",
  "standard of living",
]);

const SECTION_TITLES = new Set([
  "description",
  "typical names",
  "cultural traits",
  "backgrounds",
]);

/** Display name from a heading that may be ALL-CAPS or lowercase small-caps
 * (the flow text of small-caps fonts comes out lowercase). */
export function toTitleName(segment: string): string {
  const trimmed = segment.trim().replace(/\s+/g, " ");
  if (/^[A-Z][A-Z'’\- ]+$/.test(trimmed)) return toDisplayName(trimmed);
  if (/^[a-z][a-z'’\- ]*$/.test(trimmed)) {
    const small = new Set(["of", "the", "and", "to", "a"]);
    const words = trimmed.split(" ");
    return words
      .map((w, i) =>
        i > 0 && small.has(w) ? w : w[0]!.toUpperCase() + w.slice(1),
      )
      .join(" ");
  }
  return trimmed;
}

/* ------------------------------ lead detection ------------------------------ */

const SMALL = new Set(["of", "the", "and", "to", "a", "at", "in"]);

/**
 * Title-Case item lead at a segment start, 1–4 words, each word Title-Case
 * or a small connector, terminated by "." / ":" (or end of segment).
 * Rejects ordinary sentence starts ("The holds trade fair…", "You have…")
 * because their word runs do not end on a terminator.
 */
export function matchLead(s: string, maxWords = 4): string | null {
  const m =
    /^([A-Z][A-Za-z'’\-]*(?:[ \-]+(?:[A-Z][A-Za-z'’\-]*|[a-z][A-Za-z'’\-]*))*)(?=\s*[.:]|$)/.exec(
      s,
    );
  if (!m) return null;
  const lead = m[1]!.trim();
  if (!lead) return null;
  const words = lead.split(/\s+/);
  if (words.length > maxWords) return null;
  for (let i = 1; i < words.length; i++) {
    const w = words[i]!;
    const ok = /^[A-Z]/.test(w) || SMALL.has(w.toLowerCase());
    if (!ok) return null;
  }
  return lead;
}

/**
 * ALL-CAPS glued lead. Multi-word (e.g. "CARAVAN WARDYour family…") or a
 * single ALL-CAPS word glued directly to text/terminator (never a bare
 * sentence start like "Consider the…"). Labels handled by the caller.
 */
export function matchAllCapsLead(
  s: string,
): { lead: string; rest: string } | null {
  const m =
    /^([A-Z][A-Z'’\-]*(?:[ \-][A-Z'’\-]+)+)(?=[.:(]|$|(?=[A-Z][a-z]))/.exec(
      s,
    ) ?? /^([A-Z][A-Z'’\-]{2,})(?=[.:(]|$|(?=[A-Z][a-z]))/.exec(s);
  if (!m) return null;
  const lead = m[1]!.trim();
  if (/^(SKILL|TOOL|DISTINCTIVE)/.test(lead)) return null;
  return {
    lead,
    rest: s
      .slice(m[0].length)
      .replace(/^[.:]\s*/, "")
      .trim(),
  };
}

/* ------------------------------ item splitting ------------------------------ */

/**
 * Split joined section text into items at Title-Case lead boundaries.
 * Sentences before the first lead become the preamble.
 */
export function splitByLeads(text: string): {
  preamble: string;
  items: CultureTrait[];
} {
  const segments = text.split(/(?<=\.)\s+/);
  const items: CultureTrait[] = [];
  const pre: string[] = [];
  for (const [index, seg] of segments.entries()) {
    const s = seg.trim();
    if (!s) continue;
    // A longer heading is safe only at an explicit grant boundary.
    const lead =
      matchLead(s) ??
      (/^You have proficiency (?:with|in) /.test(segments[index + 1] ?? "")
        ? matchLead(s, 7)
        : null);
    if (lead !== null) {
      const rest = s
        .slice(lead.length)
        .replace(/^\s*[.:]\s*/, "")
        .trim();
      items.push({ lead, text: rest });
      continue;
    }
    if (items.length > 0) {
      const last = items[items.length - 1]!;
      last.text = (last.text + " " + s).trim();
    } else pre.push(s);
  }
  return { preamble: pre.join(" ").trim(), items };
}

/* ------------------------------ backgrounds -------------------------------- */

function extractBackgrounds(text: string): BackgroundSuggestion[] {
  const open: { name: string; lines: string[] }[] = [];
  let cur: { name: string; lines: string[] } | null = null;
  // sentence-ish chunks (the section text is already joined without newlines)
  for (const raw of text.split(/(?<=[.:])\s+/)) {
    const t = raw.trim();
    if (!t) continue;
    const m = matchAllCapsLead(t);
    if (m) {
      cur = { name: toTitleName(m.lead), lines: [m.rest] };
      open.push(cur);
      continue;
    }
    if (cur) cur.lines.push(t);
  }
  return open
    .map((b) => {
      const joined = repairSpacing(reglueLines(b.lines));
      const grab = (label: string) => {
        const re = new RegExp(
          `${label}:\\s*([\\s\\S]*?)(?=(?:Skill Proficiencies|Tool Proficiency|Distinctive Features):|$)`,
        );
        const m = joined.match(re);
        return m ? m[1]!.trim().replace(/[.:\s]+$/, "") : undefined;
      };
      const bg: BackgroundSuggestion = {
        name: b.name,
        text: joined
          .replace(
            /(?:Skill Proficiencies|Tool Proficiency|Distinctive Features):[\s\S]*$/,
            "",
          )
          .trim(),
      };
      const sp = grab("Skill Proficiencies");
      if (sp) bg.skillProficiencies = sp;
      const tp = grab("Tool Proficiency");
      if (tp) bg.toolProficiency = tp;
      const df = grab("Distinctive Features");
      if (df) bg.distinctiveFeatures = df;
      return bg;
    })
    .filter((b) => b.name && (b.text || b.skillProficiencies));
}

/* -------------------------------- main -------------------------------------- */

type StartAnchor = {
  pageIndex: number;
  name: string;
  /** heading blocks that render this culture's name (structure, not content) */
  ownHeadings: Set<FlowBlock>;
};

/** Culture start anchors: the page bearing a known culture heading (merged
 * multi-line same-size heading lines = one name). */
function findStarts(flow: FlowPage[], known: Set<string>): StartAnchor[] {
  const starts: StartAnchor[] = [];
  for (let pi = 0; pi < flow.length; pi++) {
    const blocks = flow[pi]!.blocks;
    for (let bi = 0; bi < blocks.length; bi++) {
      const b = blocks[bi]!;
      if (b.kind !== "heading" || b.size < 20) continue;
      const own = new Set<FlowBlock>([b]);
      let text = b.text.trim();
      let matched = known.has(nameMatchKey(text)) ? { text, count: 1 } : null;
      for (let bj = bi + 1; bj < blocks.length; bj++) {
        const nb = blocks[bj]!;
        if (nb.kind !== "heading" || Math.abs(nb.size - b.size) > 1) break;
        // continuation lines sit directly below (y grows upward)
        if (nb.y >= b.y || b.y - nb.y > nb.size * 3) break;
        text += " " + nb.text.trim();
        own.add(nb);
        if (known.has(nameMatchKey(text))) matched = { text, count: own.size };
      }
      if (!matched) continue;
      if (starts.some((s) => s.pageIndex === pi)) continue;
      starts.push({
        pageIndex: pi,
        name: toTitleName(matched.text),
        ownHeadings: new Set([...own].slice(0, matched.count)),
      });
    }
  }
  return starts;
}

/** Collect a culture's blocks: from its start page (top of first column) to
 * the next culture start (whole page) or any foreign heading (size ≥ 20). */
function collectBlocks(
  flow: FlowPage[],
  start: StartAnchor,
  nextStartPage: number | null,
): FlowBlock[] {
  const out: FlowBlock[] = [];
  const endPage = nextStartPage ?? flow.length;
  for (let pi = start.pageIndex; pi < endPage; pi++) {
    for (const block of flow[pi]!.blocks) {
      if (
        !start.ownHeadings.has(block) &&
        block.kind === "heading" &&
        block.size >= 20
      )
        return out; // foreign chapter heading ends the culture
      out.push(block);
    }
  }
  return out;
}

/** Extract heroic cultures from a LOTR Core flow document. */
export function extractHeroicCultures(
  flow: FlowPage[],
  fingerprint: string,
  opts: CultureOpts,
): CultureExtractResult {
  void fingerprint;
  const warnings: Warning[] = [];
  const known = new Set(opts.cultures.map((c) => nameMatchKey(c)));
  const starts = findStarts(flow, known);
  if (starts.length === 0) {
    return {
      cultures: [],
      warnings: [
        {
          code: "section.not_found",
          message: "No known heroic-culture heading found in flow",
        },
      ],
      stats: { cultures: 0 },
    };
  }

  const cultures: ExtractedCulture[] = starts.map((start, si) => {
    const blocks = collectBlocks(
      flow,
      start,
      si + 1 < starts.length ? starts[si + 1]!.pageIndex : null,
    );
    const culture: ExtractedCulture = {
      name: start.name,
      intro: "",
      description: "",
      typicalNames: "",
      quotes: [],
      traits: [],
      features: [],
      backgrounds: [],
      pages: [
        ...new Set(
          flow
            .filter((p) => p.blocks.some((b) => blocks.includes(b)))
            .map((p) => p.page),
        ),
      ].sort((a, z) => a - z),
      warnings: [],
    };

    const sections = new Map<string, string[]>();
    const push = (mode: string, text: string) => {
      const list = sections.get(mode) ?? [];
      list.push(text);
      sections.set(mode, list);
    };
    let mode = "intro";
    for (const block of blocks) {
      if (start.ownHeadings.has(block)) continue;
      if (block.kind === "heading" && block.size >= 20) continue; // foreign
      const norm = normalizeName(block.text);
      if (
        block.kind === "subhead" &&
        block.size >= 11.5 &&
        SECTION_TITLES.has(norm)
      ) {
        mode = norm;
        continue;
      }
      if (block.kind === "subhead" && block.size < 11.5) {
        culture.quotes.push(block.text.trim()); // epigraph set as small subhead
        continue;
      }
      if (block.kind !== "body" && block.kind !== "small") continue;
      const t = block.text.trim();
      if (/^[“"']/.test(t)) {
        culture.quotes.push(t); // epigraph body lines
        continue;
      }
      push(mode, t);
    }

    const join = (name: string) =>
      repairSpacing(reglueLines(sections.get(name) ?? []));

    culture.intro = join("intro");
    culture.description = join("description");
    culture.typicalNames = join("typical names");

    const traitsText = join("cultural traits");
    if (traitsText) {
      const { items } = splitByLeads(traitsText);
      culture.traits = items;
      culture.features = items
        .filter((it) => !GENERIC_TRAIT_LABELS.has(normalizeName(it.lead)))
        .map((it) => ({ name: it.lead, text: it.text }));
    }

    culture.backgrounds = extractBackgrounds(join("backgrounds"));
    return culture;
  });

  const picked = opts.name
    ? cultures.filter(
        (c) => normalizeName(c.name) === normalizeName(opts.name!),
      )
    : cultures;
  if (opts.name && picked.length === 0) {
    warnings.push({
      code: "culture.not_found",
      message: `Culture "${opts.name}" not found among ${starts.length} detected`,
    });
  }
  return { cultures: picked, warnings, stats: { cultures: picked.length } };
}
