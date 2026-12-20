/**
 * LOTR Core calling (class-equivalent) profile — P13.
 *
 * The Callings chapter (verified 2026-12-19 on the local flow) prints one
 * decorative size-33 name heading per calling, at the top of the RIGHT column
 * of a fresh page; the progression table (kind `small`, two columns) sits at
 * the top of the left column of that same page — i.e. the table blocks come
 * BEFORE the name heading in reading order. A 12pt "calling features" subhead
 * marks the start of the feature region; feature items are body blocks
 * (≈9pt) whose name is an ALL-CAPS lead-in, with 8.5pt continuation blocks
 * below. A 12pt "<calling> <noun>" subhead starts the head section ("titles",
 * "ways", "paths", "traditions", "specialities", "oaths" — the calling's
 * subclass-equivalents); heads appear either as short lowercase 10pt subheads
 * or as body blocks starting with a short lowercase name followed by
 * capitalized prose. The "more than one calling" chapter carries a per-calling
 * ability-score-minimum table: the only printed source for stat requirements.
 *
 * Structure, not semantics: progression cells are carried verbatim, levels are
 * only recorded where the printed text states "At/Starting/Beginning at Nth
 * level", and choices the dnd5e class mapping cannot express (skill picks,
 * equipment alternatives) are preserved as explicit reference instructions —
 * never dropped, never auto-granted.
 */
import { stableId } from "@tomeshare/core";
import type { Block, ContentEntry, Warning } from "@tomeshare/schema";
import type { FlowBlock, FlowPage } from "../flow.js";
import { splitBulletItems, toDisplayName } from "../text.js";

/* ------------------------------ model ------------------------------ */

export type ExtractedChoice = {
  /** The feature or grant label that presents the choice. */
  source: string;
  /** `pick` = enumerable alternatives; `reference` = printed instruction
   * we cannot express as an option list — kept verbatim, never dropped. */
  kind: "pick" | "reference";
  min: number;
  max: number;
  options: string[];
  reference?: string;
  page: number;
};

export type FixedGrant = { label: string; text: string; page: number };

export type FeatureItem = {
  name: string;
  text: string;
  /** Printed starting level, ONLY when the text states one. */
  level?: number;
  page: number;
};

export type ProgressionRow = {
  level: number;
  ordinal: string;
  cells: Record<string, string>;
  page: number;
};

export type ExtractedHead = {
  name: string;
  /** Head description printed on the same block as the lowercase name. */
  description?: string;
  items: FeatureItem[];
  page: number;
};

export type ExtractedCalling = {
  name: string;
  headingPage: number;
  pages: number[];
  quotes: string[];
  intro: string;
  progression: ProgressionRow[];
  fixedGrants: FixedGrant[];
  choices: ExtractedChoice[];
  features: FeatureItem[];
  shadowPath?: { name: string; text: string; page: number };
  heads: ExtractedHead[];
  /** Which noun the book uses for this calling's heads ("titles"/"ways"/...). */
  headSectionKind?: string;
  headChoice?: ExtractedChoice;
  requirements?: {
    abilityMinimum: string;
    proficienciesGained?: string;
  };
  warnings: Warning[];
};

export type CallingsResult = {
  book: "lotr-core";
  fingerprint: string;
  callings: ExtractedCalling[];
  warnings: Warning[];
  stats: {
    callings: number;
    features: number;
    heads: number;
    headItems: number;
    progressionRows: number;
    choices: number;
    fixedGrants: number;
    quotes: number;
  };
};

export type ExtractCallingsOpts = {
  /** Display names of the known callings, per the project inventory. */
  callings: string[];
  name?: string;
};

/* --------------------------- small helpers --------------------------- */

type SeqItem = { page: number; seq: number; b: FlowBlock };

export const norm = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export const squash = (s: string): string => s.replace(/\s+/g, " ").trim();

/** Display casing that keeps minor words lowercase unless first:
 * "GREED OF KNOWING" → "Greed of Knowing". Wraps toDisplayName, whose
 * every-word capitalization is shared with other extractors. */
const MINOR_WORDS = new Set([
  "of",
  "the",
  "and",
  "or",
  "a",
  "an",
  "to",
  "at",
  "by",
  "from",
]);
export const displayName = (segment: string): string => {
  const base = toDisplayName(segment);
  const words = base.split(" ");
  return words
    .map((w, i) =>
      i > 0 && MINOR_WORDS.has(w.toLowerCase()) ? w.toLowerCase() : w,
    )
    .join(" ");
};

const capWords = (s: string): string =>
  squash(s)
    .split(/([\s-])/)
    .map((p) => (/^[a-z]/.test(p) ? p[0]!.toUpperCase() + p.slice(1) : p))
    .join("");

/** ALL-CAPS feature lead-in: "TRUE MAP At 3rd level" → name "TRUE MAP".
 * Tokens may be hyphenated ("BEAST-SPEAK", "MARK-WARDENS"). */
export const FEATURE_LEAD =
  /^((?:[A-Z][A-Z'’.]*|[A-Z])(?:[ -](?:[A-Z][A-Z'’.]*|[A-Z]))*)\s+(?=[A-Z0-9“"…])/;

/** Short lowercase name lead used by the lowercase body-head variant. */
const HEAD_STOP = new Set([
  "and",
  "for",
  "but",
  "nor",
  "the",
  "his",
  "her",
  "its",
  "when",
  "with",
  "then",
  "thus",
  "here",
  "there",
  "they",
  "them",
  "this",
  "that",
  "into",
  "upon",
  "while",
  "after",
  "before",
]);
const LOWER_LEAD = /^([a-z][a-z'’-]{2,20})\s+(?=[A-Z0-9“"…])/;

const ordinalLevel = (ord: string): number =>
  parseInt(ord.replace(/[^0-9]/g, ""), 10);

const NUM_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
};

/** Printed starting level, ONLY where the printed text states it
 * (case-sensitive: "At", "Starting at", "Beginning at"). */
const printLevel = (text: string): number | undefined => {
  const m = text.match(
    /\b(?:At|Starting at|Beginning at)\s+(\d{1,2})(?:st|nd|rd|th)\b/,
  );
  return m ? parseInt(m[1]!, 10) : undefined;
};

export const isQuoteish = (text: string): boolean => {
  const t = squash(text);
  return t.startsWith("“") || t.startsWith("…") || /[“”]/.test(t);
};

const nameShape = (text: string): boolean =>
  /^[a-z][a-z'’-]*(?:\s+[a-z][a-z'’-]*){0,3}$/.test(squash(text)) &&
  !squash(text)
    .split(" ")
    .some((w) => HEAD_STOP.has(w));

/** "Choose two from A, B, C, and D" -> pick. Returns null if unparseable. */
const parseChooseFrom = (
  value: string,
): { min: number; options: string[] } | null => {
  const m = value.match(
    /^choose\s+(one|two|three|four|five|six)\s+from\s+(.+)$/i,
  );
  if (!m) return null;
  const n = NUM_WORDS[m[1]!.toLowerCase()]!;
  const options = squash(m[2]!)
    .replace(/[.]$/, "")
    .split(/,\s*(?:and\s+)?|\s+and\s+/)
    .map((o) => o.trim())
    .filter(Boolean);
  if (options.length < n) return null;
  return { min: n, options };
};

/* ------------------- requirement table (multiple callings) ------------------- */

export type MultipleCallingsResult = {
  requirements: Record<
    string,
    { abilityMinimum: string; proficienciesGained?: string }
  >;
  warnings: Warning[];
};

/** Parse the per-calling "ability score minimum" table printed in the
 * "more than one calling" section, keyed by normalized calling name. */
export function extractMultipleCallings(
  flow: FlowPage[],
  callings: string[],
): MultipleCallingsResult {
  const warnings: Warning[] = [];
  const requirements: MultipleCallingsResult["requirements"] = {};
  for (const name of callings) {
    const re = new RegExp(
      `^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+(.+)$`,
    );
    for (const p of flow) {
      for (const b of p.blocks) {
        if (b.kind !== "small" || b.size >= 9) continue;
        const m = squash(b.text).match(re);
        if (!m) continue;
        const gained = p.blocks.find(
          (o) =>
            o.kind === "small" &&
            o.size < 9 &&
            o.col !== b.col &&
            Math.abs(o.y - b.y) <= 2 &&
            !callings.some((c) =>
              squash(o.text).toLowerCase().startsWith(c.toLowerCase()),
            ) &&
            !/^[A-Z ]+$/.test(squash(o.text)),
        );
        const key = norm(name);
        if (requirements[key]) {
          if (!requirements[key]!.abilityMinimum)
            requirements[key]!.abilityMinimum = squash(m[1]!);
        } else {
          requirements[key] = {
            abilityMinimum: squash(m[1]!),
            ...(gained ? { proficienciesGained: squash(gained.text) } : {}),
          };
        }
      }
    }
  }
  return { requirements, warnings };
}

/* --------------------------- main extraction --------------------------- */

const HEAD_SECTION_WORDS = [
  "titles",
  "ways",
  "paths",
  "traditions",
  "specialities",
  "specialties",
  "oaths",
];

const GRANT_LABELS: Record<string, string> = {
  "HIT DICE": "Hit Dice",
  "HIT POINTS AT 1ST LEVEL": "Hit Points at 1st Level",
  "HIT POINTS AT HIGHER LEVELS": "Hit Points at Higher Levels",
  ARMOUR: "Armour",
  ARMOR: "Armor",
  WEAPONS: "Weapons",
  TOOLS: "Tools",
  "SAVING THROWS": "Saving Throws",
  SKILLS: "Skills",
  LANGUAGES: "Languages",
};

function parseGrantsBlock(
  kind: "hit-points" | "proficiencies",
  text: string,
  page: number,
  grants: FixedGrant[],
  choices: ExtractedChoice[],
): void {
  const labels =
    kind === "hit-points"
      ? ["HIT POINTS AT HIGHER LEVELS", "HIT POINTS AT 1ST LEVEL", "HIT DICE"]
      : [
          "SKILLS",
          "SAVING THROWS",
          "LANGUAGES",
          "TOOLS",
          "WEAPONS",
          "ARMOUR",
          "ARMOR",
        ];
  const head = kind === "hit-points" ? "HIT POINTS" : "PROFICIENCIES";
  const bodyStart = text.toUpperCase().indexOf(head) + head.length;
  const body = squash(text.slice(bodyStart));
  const hits: { label: string; start: number }[] = [];
  for (const label of labels) {
    const at = body.indexOf(label + ":");
    if (at >= 0) hits.push({ label, start: at + label.length + 1 });
  }
  hits.sort((a, b) => a.start - b.start);
  for (let i = 0; i < hits.length; i++) {
    const end =
      i + 1 < hits.length
        ? hits[i + 1]!.start - (hits[i + 1]!.label.length + 1)
        : body.length;
    const value = squash(body.slice(hits[i]!.start, end)).replace(/^:\s*/, "");
    const label = GRANT_LABELS[hits[i]!.label] ?? capWords(hits[i]!.label);
    if (!value) continue;
    const pick = parseChooseFrom(value);
    if (pick) {
      choices.push({
        source: label,
        kind: "pick",
        min: pick.min,
        max: pick.min,
        options: pick.options,
        page,
      });
    } else {
      grants.push({ label, text: value, page });
    }
  }
}

function parseEquipmentBlock(
  text: string,
  page: number,
  grants: FixedGrant[],
  choices: ExtractedChoice[],
): void {
  const anchor = text
    .replace(/\s+/g, " ")
    .match(/standard of living[:\s]*([\s\S]*)$/i);
  if (!anchor) {
    grants.push({ label: "Starting Equipment", text: squash(text), page });
    return;
  }
  const { items } = splitBulletItems(anchor[1]!);
  for (const raw of items) {
    const item = raw.trim();
    if (!item) continue;
    const alt = item.match(/^\(?a\)?\s*(.+?)\s+or\s+\(?b\)?\s*(.+)$/i);
    if (alt) {
      choices.push({
        source: "Starting Equipment",
        kind: "pick",
        min: 1,
        max: 1,
        options: [alt[1]!.trim(), alt[2]!.trim()],
        page,
      });
    } else {
      grants.push({ label: "Starting Equipment", text: item, page });
    }
  }
}

export function extractCallings(
  flow: FlowPage[],
  fingerprint: string,
  opts: ExtractCallingsOpts,
): CallingsResult {
  const warnings: Warning[] = [];
  const wanted = opts.name ? [opts.name] : opts.callings;
  const seq: SeqItem[] = [];
  for (const p of flow)
    p.blocks.forEach((b) =>
      seq.push({
        page: p.page,
        seq: seq.length,
        b: { ...b, text: squash(b.text) },
      }),
    );

  const starts = seq.filter(
    (s) =>
      s.b.kind === "heading" &&
      s.b.size >= 29 &&
      wanted.some((name) => norm(name) === norm(s.b.text)),
  );
  if (wanted.length && starts.length === 0) {
    warnings.push({
      code: "section.not_found",
      message: "no known calling heading found in flow",
    });
  }

  const reqs = extractMultipleCallings(flow, wanted).requirements;

  const callings: ExtractedCalling[] = starts.map((start) => {
    const name =
      wanted.find((n) => norm(n) === norm(start.b.text)) ??
      capWords(start.b.text);
    const local: Warning[] = [];
    let endSeq = seq.length;
    const boundary = seq.find(
      (s) => s.seq > start.seq && s.b.kind === "heading" && s.b.size >= 20,
    );
    if (boundary) {
      endSeq = boundary.seq;
      // The decorative name is the first content on its page VISUALLY but
      // not in the array (its left-column table comes first), so a
      // boundary on a later page starts at that page's FIRST block.
      if (boundary.page !== start.page) {
        const firstOnPage = seq.find((s) => s.page === boundary.page);
        if (firstOnPage) endSeq = firstOnPage.seq;
      }
    }

    // Everything before the decorative heading on ITS OWN page belongs to
    // this calling: the left-column progression table, the intro prose and
    // the "calling features" marker all sit there in reading order.
    const inSlice = new Set<number>();
    for (const s of seq) {
      if (s.seq >= start.seq && s.seq < endSeq) inSlice.add(s.seq);
      else if (s.page === start.page && s.seq < start.seq) inSlice.add(s.seq);
    }
    const slice = seq.filter((s) => inSlice.has(s.seq));

    const pages = [...new Set(slice.map((s) => s.page))].sort((a, b) => a - b);

    /* -------- region split: front matter vs feature/head regions -------- */
    const isSectionMarker = (b: FlowBlock): boolean =>
      b.kind === "subhead" && b.size >= 11;
    const isCfMarker = (b: FlowBlock): boolean =>
      isSectionMarker(b) && norm(b.text) === "calling features";
    const isHeadSectionMarker = (b: FlowBlock): boolean =>
      isSectionMarker(b) &&
      HEAD_SECTION_WORDS.some((w) => norm(b.text).endsWith(w));
    const isGrantLead = (t: string): boolean =>
      /^(HIT POINTS|PROFICIENCIES|EQUIPMENT|SHADOW PATH)\b/.test(
        t.toUpperCase(),
      ) || FEATURE_LEAD.test(t);

    let splitIdx = slice.findIndex((s) => isCfMarker(s.b));
    let initialRegion: "features" | "heads" = "features";
    if (splitIdx < 0) {
      // fallback when no "calling features" marker is present: split at the
      // first section marker or the first feature/grant lead block
      const mIdx = slice.findIndex((s, i) => i > 0 && isSectionMarker(s.b));
      const lIdx = slice.findIndex(
        (s, i) => i > 0 && s.b.size >= 8.9 && isGrantLead(s.b.text),
      );
      const cand = [mIdx, lIdx].filter((i) => i >= 0);
      splitIdx = cand.length ? Math.min(...cand) : slice.length;
      if (cand.length && isHeadSectionMarker(slice[splitIdx]!.b))
        initialRegion = "heads";
    }
    const front = slice.slice(0, splitIdx);
    const tail = slice.slice(splitIdx);

    /* -------- phase 1: front matter (epigraphs, intro) -------- */
    const quotes: string[] = [];
    const introParts: string[] = [];
    const grants: FixedGrant[] = [];
    const choices: ExtractedChoice[] = [];
    const features: FeatureItem[] = [];
    const heads: ExtractedHead[] = [];
    let shadowPath: { name: string; text: string; page: number } | undefined;
    let headSectionKind: string | undefined;

    for (const s of front) {
      if (s.seq === start.seq) continue; // the decorative name itself
      if (isSectionMarker(s.b)) continue; // cf / head-section markers
      if (s.b.kind === "small" || s.b.size < 8.5) continue;
      const t = s.b.text;
      if (/^[a-z(]/.test(t)) continue; // overflow from the previous calling
      if (/^as a\s/i.test(t)) continue; // "As a X you gain…" preamble
      if (/^(hit points|proficiencies|equipment|shadow path)/i.test(t))
        continue;
      if (isQuoteish(t) || (s.page === start.page && s.b.size >= 9.5)) {
        quotes.push(t);
        continue;
      }
      introParts.push(t);
    }

    /* -------- phase 2: progression table (kind small rows) -------- */
    type LeftRow = {
      level: number;
      ordinal: string;
      bonus?: string;
      y: number;
      page: number;
      seq: number;
    };
    const leftRows: LeftRow[] = [];
    const rightCells: { y: number; page: number; text: string }[] = [];
    let mergedFirstRow: string | undefined;
    let hasCraftSlots = false;
    for (const s of slice) {
      if (s.b.kind !== "small" || s.b.size >= 9) continue;
      const t = s.b.text;
      const row = t.match(/^(\d{1,2}(?:st|nd|rd|th))(?:\s+\+?(-?\d+))?$/i);
      if (row) {
        leftRows.push({
          level: ordinalLevel(row[1]!),
          ordinal: row[1]!.toLowerCase(),
          bonus: row[2] !== undefined ? `+${row[2]}` : undefined,
          y: s.b.y,
          page: s.page,
          seq: s.seq,
        });
        continue;
      }
      if (/^LEVEL\b/.test(t)) continue;
      const feat = t.match(/^FEATURES\b(?:\s+(CRAFT SLOTS))?\s*(.*)$/i);
      if (feat) {
        if (feat[1]) hasCraftSlots = true;
        if (feat[2] && feat[2].trim()) mergedFirstRow = feat[2].trim();
        continue;
      }
      if (/^(CALLING|ABILITY|PROFICIENCIES GAINED)/.test(t)) continue;
      rightCells.push({ y: s.b.y, page: s.page, text: t });
    }
    leftRows.sort((a, b) => a.level - b.level || a.y - b.y);
    const usedRight = new Set<number>();
    const progression: ProgressionRow[] = leftRows.map((row) => {
      const cells: Record<string, string> = {};
      if (row.bonus) cells["proficiency-bonus"] = row.bonus;
      const match = rightCells
        .map((c, ci) => ({ c, ci }))
        .filter(
          ({ c, ci }) =>
            !usedRight.has(ci) &&
            c.page === row.page &&
            Math.abs(c.y - row.y) <= 4,
        )
        .sort((a, b) => Math.abs(a.c.y - row.y) - Math.abs(b.c.y - row.y))[0];
      if (match) {
        usedRight.add(match.ci);
        cells["features"] = match.c.text;
      } else if (row.level === 1 && mergedFirstRow) {
        cells["features"] = mergedFirstRow;
      } else {
        local.push({
          code: "progression.missing_cell",
          message: `no features cell paired for level ${row.level}`,
          page: row.page,
        });
      }
      if (hasCraftSlots && cells["features"]) {
        const slots = cells["features"].match(/\s(\d{1,2})$/);
        if (slots) {
          cells["craft-slots"] = slots[1]!;
          cells["features"] = cells["features"]
            .slice(0, -slots[0].length)
            .trim();
        }
      }
      return {
        level: row.level,
        ordinal: row.ordinal,
        cells,
        page: row.page,
      };
    });
    if (leftRows.length === 0) {
      local.push({
        code: "progression.not_found",
        message: `no level rows found for ${name}`,
        page: start.page,
      });
    }

    /* -------- phase 3: feature/head regions -------- */
    let region: "features" | "heads" | "other" = initialRegion;
    let activeItem: FeatureItem | undefined;
    let activeHead: ExtractedHead | undefined;
    let lastGrant: FixedGrant | undefined;

    for (const s of tail) {
      const b = s.b;
      const t = b.text;
      if (s.seq === start.seq) continue; // the decorative name itself
      if (b.kind === "heading" && b.size >= 20) break; // chapter end

      if (isSectionMarker(b)) {
        if (isCfMarker(b)) region = "features";
        else if (isHeadSectionMarker(b)) {
          region = "heads";
          headSectionKind = HEAD_SECTION_WORDS.find((w) => norm(t).endsWith(w));
        } else region = "other";
        activeItem = undefined;
        activeHead = undefined;
        lastGrant = undefined;
        continue;
      }

      if ((b.kind === "small" && b.size < 9) || b.size < 8.2) continue;

      // epigraphs on the heading page print at 9.5–11pt
      if (
        isQuoteish(t) ||
        (s.page === start.page && b.size >= 9.5 && b.size < 11)
      ) {
        quotes.push(t);
        activeItem = undefined;
        continue;
      }

      // start a new head from the short lowercase subhead variant
      if (
        region === "heads" &&
        b.kind === "subhead" &&
        b.size <= 10.5 &&
        nameShape(t)
      ) {
        activeHead = {
          name: displayName(capWords(t)),
          items: [],
          page: s.page,
        };
        heads.push(activeHead);
        activeItem = undefined;
        continue;
      }

      // start a new head from the lowercase body-lead variant
      if (region === "heads" && b.size < 9.6) {
        const lm = t.match(LOWER_LEAD);
        if (lm && !HEAD_STOP.has(lm[1]!.toLowerCase())) {
          activeHead = {
            name: displayName(capWords(lm[1]!)),
            items: [],
            page: s.page,
          };
          const rest = t.slice(lm[1]!.length).trim();
          if (rest.length > 20) activeHead.description = rest;
          heads.push(activeHead);
          activeItem = undefined;
          continue;
        }
      }

      const pushItem = (lead: string, rest: string, page: number) => {
        const level = printLevel(rest);
        const item: FeatureItem = {
          name: displayName(lead),
          text: rest,
          ...(level !== undefined ? { level } : {}),
          page,
        };
        if (region === "heads" && activeHead) activeHead.items.push(item);
        else if (region === "heads")
          local.push({
            code: "heads.items_without_head",
            message: `feature "${item.name}" found in head section before any head`,
            page,
          });
        else if (region === "features") features.push(item);
        activeItem = item;
      };

      if (b.size >= 8.9) {
        const up = t.toUpperCase();
        if (/^SHADOW PATH\b/.test(up)) {
          const m = t.match(/^SHADOW PATH\s+([^:]+):\s*([\s\S]*)$/i);
          if (m) {
            shadowPath = {
              name: displayName(m[1]!.trim()),
              text: m[2]!.trim(),
              page: s.page,
            };
            activeItem = undefined;
            continue;
          }
        }
        if (/^HIT POINTS\b/.test(up)) {
          parseGrantsBlock("hit-points", t, s.page, grants, choices);
          lastGrant = grants[grants.length - 1];
          activeItem = undefined;
          continue;
        }
        if (/^PROFICIENCIES\b/.test(up)) {
          parseGrantsBlock("proficiencies", t, s.page, grants, choices);
          lastGrant = grants[grants.length - 1];
          activeItem = undefined;
          continue;
        }
        if (/^EQUIPMENT\b/.test(up)) {
          parseEquipmentBlock(t, s.page, grants, choices);
          lastGrant = grants[grants.length - 1];
          activeItem = undefined;
          continue;
        }
        const lead = t.match(FEATURE_LEAD);
        if (lead && lead[1]!.trim().length >= 3) {
          pushItem(
            lead[1]!.replace(/[.:]+$/, "").trim(),
            t.slice(lead[0].length - 1).trimStart(),
            s.page,
          );
          continue;
        }
      }

      // continuation: the active item, an unterminated grant, or — before
      // any item/grant is active — the printed intro prose.
      if (activeItem) {
        activeItem.text =
          (activeItem.text.endsWith("-")
            ? activeItem.text.slice(0, -1)
            : activeItem.text + " ") + t;
      } else if (lastGrant && !/[.!?]$/.test(lastGrant.text)) {
        lastGrant.text =
          (lastGrant.text.endsWith("-")
            ? lastGrant.text.slice(0, -1)
            : lastGrant.text + " ") + t;
      } else if (
        region === "features" &&
        !/^[a-z(]/.test(t) &&
        !/^as a\s/i.test(t) &&
        !/^(hit points|proficiencies|equipment|shadow path)/i.test(t)
      ) {
        introParts.push(t);
      }
    }

    /* -------- head selection from the printed choose sentence -------- */
    let headChoice: ExtractedChoice | undefined;
    const chooser = features.find((f) =>
      /choose\s+[A-Z][A-Za-z'’-]+(\s+or\s+[A-Z][A-Za-z'’-]+)+/i.test(f.text),
    );
    if (chooser) {
      const m = chooser.text.match(
        /choose\s+((?:[A-Z][A-Za-z'’-]+)(?:\s+or\s+[A-Z][A-Za-z'’-]+)+)/i,
      );
      const options = m
        ? m[1]!
            .split(/\s+or\s+/i)
            .map((o) => o.trim())
            .filter(Boolean)
        : [];
      headChoice = {
        source: chooser.name,
        kind: "pick",
        min: 1,
        max: 1,
        options,
        page: chooser.page,
      };
    } else if (heads.length) {
      headChoice = {
        source: headSectionKind ? `Head (${headSectionKind})` : "Head",
        kind: "reference",
        min: 1,
        max: 1,
        options: heads.map((h) => h.name),
        reference:
          "the head options are described in full at the end of the calling description",
        page: start.page,
      };
      local.push({
        code: "heads.no_choose_sentence",
        message: `no printed choose-sentence for ${name}; head list built from the head section`,
        page: start.page,
      });
    }
    if (headChoice) choices.unshift(headChoice);

    const requirements = reqs[norm(name)];

    const res: ExtractedCalling = {
      name,
      headingPage: start.page,
      pages,
      quotes,
      intro: introParts.join(" "),
      progression,
      fixedGrants: grants,
      choices,
      features,
      heads,
      ...(headSectionKind ? { headSectionKind } : {}),
      ...(headChoice ? { headChoice } : {}),
      ...(requirements ? { requirements: { ...requirements } } : {}),
      warnings: local,
    };
    if (shadowPath) res.shadowPath = shadowPath;
    if (heads.length === 0 && headSectionKind)
      local.push({
        code: "heads.none_found",
        message: `head section found for ${name} but no heads parsed`,
        page: start.page,
      });
    return res;
  });

  const stats = {
    callings: callings.length,
    features: callings.reduce((n, c) => n + c.features.length, 0),
    heads: callings.reduce((n, c) => n + c.heads.length, 0),
    headItems: callings.reduce(
      (n, c) => n + c.heads.reduce((m, h) => m + h.items.length, 0),
      0,
    ),
    progressionRows: callings.reduce((n, c) => n + c.progression.length, 0),
    choices: callings.reduce((n, c) => n + c.choices.length, 0),
    fixedGrants: callings.reduce((n, c) => n + c.fixedGrants.length, 0),
    quotes: callings.reduce((n, c) => n + c.quotes.length, 0),
  };
  return {
    book: "lotr-core",
    fingerprint,
    callings,
    warnings: [...warnings, ...callings.flatMap((c) => c.warnings)],
    stats,
  };
}

/* ------------------------------ assembler ------------------------------ */

export function assembleCallings(
  res: CallingsResult,
  o: { fingerprint: string; bookTitle: string; edition: string },
): ContentEntry[] {
  const prov = (pages: number[], sectionPath: string[]) => ({
    book: {
      fingerprint: o.fingerprint,
      title: o.bookTitle,
      edition: o.edition,
    },
    pages: pages.map((p) => ({ start: p })),
    sectionPath,
  });

  return res.callings.map(
    (c) =>
      ({
        id: stableId(o.fingerprint, "class", c.name),
        kind: "class" as const,
        name: c.name,
        body: [
          ...c.quotes.map((text) => ({ type: "quote" as const, text })),
          ...(c.intro ? [{ type: "paragraph" as const, text: c.intro }] : []),
          { type: "heading" as const, level: 2 as const, text: "Requirements" },
          {
            type: "definition" as const,
            term: "Ability Score Minimum",
            text:
              c.requirements?.abilityMinimum ??
              "none printed in the multiple-callings table",
          },
          ...(c.requirements?.proficienciesGained
            ? [
                {
                  type: "definition" as const,
                  term: "Proficiencies Gained",
                  text: c.requirements.proficienciesGained,
                },
              ]
            : []),
          {
            type: "heading" as const,
            level: 2 as const,
            text: "Starting Grants",
          },
          ...c.fixedGrants.map((g) => ({
            type: "definition" as const,
            term: g.label,
            text: g.text,
          })),
          ...c.choices
            .filter((ch) => ch !== c.headChoice)
            .map((ch) => ({
              type: "definition" as const,
              term: `${ch.source} — choice (preserve as reference instruction)`,
              text:
                ch.kind === "pick"
                  ? `Choose ${ch.min === ch.max ? ch.min : `${ch.min}-${ch.max}`} of: ${ch.options.join(" • ")}`
                  : (ch.reference ?? ch.options.join(" • ")),
            })),
          {
            type: "heading" as const,
            level: 2 as const,
            text: "Level Progression",
          },
          {
            type: "table" as const,
            header: [
              "Level",
              "Proficiency Bonus",
              "Features",
              ...(c.progression.some((p) => p.cells["craft-slots"])
                ? ["Craft Slots"]
                : []),
            ],
            rows: c.progression.map((p) => [
              { text: `${p.level} (${p.ordinal})` },
              { text: p.cells["proficiency-bonus"] ?? "" },
              { text: p.cells["features"] ?? "" },
              ...(c.progression.some((x) => x.cells["craft-slots"])
                ? [{ text: p.cells["craft-slots"] ?? "" }]
                : []),
            ]),
          },
          {
            type: "heading" as const,
            level: 2 as const,
            text: "Calling Features",
          },
          ...c.features.map((f) => ({
            type: "definition" as const,
            term: f.name,
            text: f.text,
          })),
          ...(c.shadowPath
            ? [
                {
                  type: "heading" as const,
                  level: 2 as const,
                  text: "Shadow Path",
                },
                {
                  type: "definition" as const,
                  term: c.shadowPath.name,
                  text: c.shadowPath.text,
                },
              ]
            : []),
          ...(c.heads.length
            ? [
                {
                  type: "heading" as const,
                  level: 2 as const,
                  text: `Heads (${c.headSectionKind ?? "options"})`,
                },
                ...c.heads.map((h) => ({
                  type: "definition" as const,
                  term: h.name,
                  text: h.items.map((i) => `${i.name}. ${i.text}`).join(" "),
                })),
              ]
            : []),
        ] as Block[],
        tags: ["calling", "class", "lotr-core"],
        progression: c.progression.map((p) => ({
          level: p.level,
          cells: p.cells,
        })),
        subclassOptions: [],
        ...(c.headChoice
          ? {
              choices: {
                min: c.headChoice.min,
                max: c.headChoice.max,
                options: c.headChoice.options.map((name) => ({ name })),
                note: `printed selection from the ${c.name} description; heads are not inventoried as separate subclass entries (P13 scope)`,
              },
            }
          : {}),
        links: [
          ...c.heads.map((h) => ({
            role: "has-subclass-option",
            name: h.name,
            note: h.items.map((i) => i.name).join("; "),
          })),
          ...c.choices
            .filter((ch) => ch !== c.headChoice)
            .map((ch) => ({
              role: "has-choice",
              name: ch.source,
              note:
                ch.kind === "pick"
                  ? `choose ${ch.min === ch.max ? ch.min : `${ch.min}-${ch.max}`} of: ${ch.options.join("; ")}`
                  : (ch.reference ?? ""),
            })),
          ...(c.shadowPath
            ? [{ role: "has-shadow-path", name: c.shadowPath.name }]
            : []),
        ],
        provenance: prov(c.pages, ["Callings", c.name]),
        warnings: c.warnings,
      }) as unknown as ContentEntry,
  );
}
