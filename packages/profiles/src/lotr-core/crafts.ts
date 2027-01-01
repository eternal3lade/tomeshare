/**
 * LOTR Core crafts profile — P13 (craft family → schema `feature` kind).
 *
 * The Crafts chapter (verified 2026-12-19 on the local flow) is a flat run:
 * one size-24 "crafts" chapter heading, then a two-column sequence in which
 * every craft is an ALL-CAPS lead-in inside a ~9pt body block — the same
 * lead-in shape the calling features use. There is NO per-craft subhead: the
 * lead-in is the only boundary, so the craft list is driven by the project
 * inventory and cross-checked against what the chapter actually prints
 * (a craft whose name never appears is reported, never invented).
 *
 * Continuation blocks are 8.5pt and may start mid-sentence, lowercase or
 * with a parenthesis, including at the TOP of the next column — they belong
 * to the last lead-in seen in reading order, never to the next craft.
 * Epigraph quotations (curly quotes, 8.5–10pt) and the chapter's shared
 * craft-slot rules are NOT craft bodies and are kept out of them.
 *
 * Reference-first: no dnd5e class-feature auto-grants are inferred. Each
 * craft becomes a self-contained feature entry whose body is the printed
 * text verbatim, with the shared rules carried as a reference note — a
 * wrong auto-grant is worse than none.
 */
import { stableId } from "@tomeshare/core";
import type { Block, ContentEntry, Warning } from "@tomeshare/schema";
import type { FlowBlock, FlowPage } from "../flow.js";
import { FEATURE_LEAD, displayName, norm, squash } from "./callings.js";

export type ExtractedCraft = {
  name: string;
  /** Printed craft text, verbatim, continuations joined. */
  text: string;
  pages: number[];
};

export type CraftsResult = {
  book: "lotr-core";
  fingerprint: string;
  /** The chapter's shared rules text ("Each of the above options …"). */
  chapterIntro: string;
  chapterPages: number[];
  quotes: string[];
  crafts: ExtractedCraft[];
  warnings: Warning[];
  stats: {
    /** Inventory denominators vs what the chapter actually printed. */
    craftsExpected: number;
    crafts: number;
    missing: string[];
    unexpected: string[];
    quotes: number;
  };
};

export type ExtractCraftsOpts = {
  /** Display names of the crafts, per the project inventory. */
  crafts: string[];
  /** Override the chapter heading text (default "crafts"). */
  chapter?: string;
};

type SeqItem = { page: number; seq: number; b: FlowBlock };

const chapterName = (o: ExtractCraftsOpts): string => o.chapter ?? "crafts";

/** Epigraph start: an opening curly quote (or a quote-continuation ellipsis).
 * Real p67: the SPEECH-CRAFT lead itself contains a quoted phrase inline —
 * only a quote START marks an epigraph, mere presence does not. */
const startsQuote = (t: string): boolean =>
  t.startsWith("\u201C") || t.startsWith("…");

export function extractCrafts(
  flow: FlowPage[],
  fingerprint: string,
  opts: ExtractCraftsOpts,
): CraftsResult {
  const warnings: Warning[] = [];
  const seq: SeqItem[] = [];
  for (const p of flow)
    p.blocks.forEach((b) =>
      seq.push({
        page: p.page,
        seq: seq.length,
        b: { ...b, text: squash(b.text) },
      }),
    );

  const chapter = chapterName(opts);
  const start = seq.find(
    (s) =>
      s.b.kind === "heading" &&
      s.b.size >= 20 &&
      norm(s.b.text) === norm(chapter),
  );
  if (!start) {
    warnings.push({
      code: "section.not_found",
      message: `no "${chapter}" chapter heading found in flow`,
    });
    return {
      book: "lotr-core",
      fingerprint,
      chapterIntro: "",
      chapterPages: [],
      quotes: [],
      crafts: [],
      warnings,
      stats: {
        craftsExpected: opts.crafts.length,
        crafts: 0,
        missing: [...opts.crafts],
        unexpected: [],
        quotes: 0,
      },
    };
  }

  const boundary = seq.find(
    (s) => s.seq > start.seq && s.b.kind === "heading" && s.b.size >= 20,
  );
  let endSeq = seq.length;
  if (boundary) {
    endSeq = boundary.seq;
    if (boundary.page !== start.page) {
      const firstOnPage = seq.find((s) => s.page === boundary.page);
      if (firstOnPage) endSeq = firstOnPage.seq;
    }
  }
  // The chapter's own left column starts ABOVE the decorative heading in
  // reading order, so the slice begins at that page's first block.
  const firstOnStartPage = seq.find((s) => s.page === start.page) ?? start;
  const slice = seq.filter(
    (s) => s.seq >= firstOnStartPage.seq && s.seq < endSeq,
  );
  const chapterPages = [...new Set(slice.map((s) => s.page))].sort(
    (a, b) => a - b,
  );

  const wanted = new Map(opts.crafts.map((c) => [norm(c), c]));
  const quotes: string[] = [];
  const introParts: string[] = [];
  const found: ExtractedCraft[] = [];
  const unexpected: string[] = [];
  let active: ExtractedCraft | undefined;
  const append = (target: ExtractedCraft, t: string): void => {
    target.text =
      (target.text.endsWith("-")
        ? target.text.slice(0, -1)
        : `${target.text} `) + t;
  };

  for (const s of slice) {
    const b = s.b;
    const t = b.text;
    if (b.kind === "heading") continue;
    if (b.kind === "subhead") continue; // chapter has none; ignore furniture
    if (b.kind === "small" || b.size < 8.2) continue;

    if (startsQuote(t)) {
      quotes.push(t);
      active = undefined;
      continue;
    }

    const lead = b.size >= 8.9 ? t.match(FEATURE_LEAD) : null;
    const leadName = lead ? lead[1]!.replace(/[.:]+$/, "").trim() : undefined;
    if (lead && leadName && leadName.length >= 3) {
      const known = wanted.get(norm(leadName));
      if (!known) {
        // A printed lead we do not have in the inventory: report it, do not
        // invent a unit for it and do not let it absorb later prose.
        unexpected.push(displayName(leadName));
        active = undefined;
        warnings.push({
          code: "craft.unexpected",
          message: `craft lead-in "${displayName(leadName)}" is not in the inventory`,
          page: s.page,
        });
        continue;
      }
      const rest = t.slice(lead[0].length - 1).trimStart();
      active = { name: displayName(leadName), text: rest, pages: [s.page] };
      found.push(active);
      continue;
    }

    if (active) {
      append(active, t);
      if (!active.pages.includes(s.page)) active.pages.push(s.page);
      continue;
    }
    // Before any craft lead: the chapter's shared rules text.
    introParts.push(t);
  }

  const missing = opts.crafts.filter(
    (c) => !found.some((f) => norm(f.name) === norm(c)),
  );
  for (const m of missing) {
    warnings.push({
      code: "craft.not_found",
      message: `inventory craft "${m}" has no lead-in in the chapter`,
      page: start.page,
    });
  }

  return {
    book: "lotr-core",
    fingerprint,
    chapterIntro: introParts.join(" "),
    chapterPages,
    quotes,
    crafts: found,
    warnings,
    stats: {
      craftsExpected: opts.crafts.length,
      crafts: found.length,
      missing,
      unexpected,
      quotes: quotes.length,
    },
  };
}

/* ------------------------------ assembler ------------------------------ */

export function assembleCrafts(
  res: CraftsResult,
  o: { fingerprint: string; bookTitle: string; edition: string },
): ContentEntry[] {
  const prov = (pages: number[], name: string) => ({
    book: {
      fingerprint: o.fingerprint,
      title: o.bookTitle,
      edition: o.edition,
    },
    pages: pages.map((p) => ({ start: p })),
    sectionPath: ["Crafts", name],
  });
  const sharedRules = res.chapterIntro
    ? [
        {
          type: "definition" as const,
          term: "Craft rules (shared)",
          text: res.chapterIntro,
        },
      ]
    : [];

  return res.crafts.map(
    (c) =>
      ({
        id: stableId(o.fingerprint, "feature", c.name),
        kind: "feature" as const,
        name: c.name,
        body: [
          { type: "paragraph" as const, text: c.text },
          ...sharedRules,
        ] as Block[],
        tags: ["craft", "feature", "lotr-core"],
        // Reference-first: the printed rules decide usage, so nothing is
        // auto-granted here.
        links: [
          {
            role: "has-reference",
            name: "Craft rules",
            note: res.chapterIntro || "shared chapter rules not parsed",
          },
        ],
        provenance: prov(c.pages, c.name),
        warnings: [],
      }) as unknown as ContentEntry,
  );
}
