/**
 * P11 claim/coverage audit — "reading order and text integrity".
 *
 * Given a flow document (src/flow.ts contract) and the set of entries the
 * pipeline actually claims (by text or by explicit block refs), this computes:
 *
 *  a) which flow blocks are claimed (exact / fuzzy / by-ref), each block
 *     attributed to exactly ONE owner entry — the first claimer in the
 *     deterministic claim order (entry id ascending),
 *  b) which are NOT claimed, grouped into clusters and classified by layout
 *     role (running header/footer, image-page artifacts, sidebars, table
 *     fragments, entry spillover) with page/half ranges and char counts,
 *  c) shared boilerplate: blocks claimed by `boilerplateMinEntries` entries
 *     or more (running headers, folios, repeated captions). These are
 *     classified separately and EXCLUDED from entry attribution counts —
 *     shared boilerplate is never an entry-attribution defect. Two-entry
 *     collisions stay visible as resolved conflicts (owner = first claimer),
 *  d) text-integrity defects inside claimed entry text (glued words, broken
 *     hyphenation leftovers, doubled spaces, ligature artifacts).
 *
 * Deterministic and generic: no book data, no thresholds derived from one
 * title. The report intentionally contains NO extracted prose — only numbers,
 * ids, keys and page ranges (Content Handling Policy).
 */
import type { FlowBlock, FlowBlockKind, FlowPage } from "./flow.js";

/** A flow block addressed by layout coordinates (identity of a block line). */
export type BlockRef = { page: number; half: number; col: number; y: number };

/** An entry the pipeline claims to have extracted. `texts` are the body
 *  strings the entry ended up exporting (paragraphs, quotes, definitions…);
 *  `blockRefs` are explicit claims the profile recorded. */
export type ClaimedEntry = {
  id: string;
  /** provenance pages, used only to label defects — never rendered text. */
  pages?: number[];
  texts?: string[];
  blockRefs?: BlockRef[];
};

export type CoverageOptions = {
  /** Minimum normalized length for a text-based claim (guards against page
   *  numbers and single tokens matching everywhere). Default 6. */
  minClaimChars?: number;
  /** Fraction of page height treated as running header/footer band. Default 0.07. */
  edgeBand?: number;
  /** Relative font size below which unclaimed small text counts as sidebar.
   *  Default 0.95 × half bodySize. */
  sidebarSizeRatio?: number;
  /** Distinct claiming entries at which a block is reclassified as shared
   *  boilerplate instead of an entry collision. Default 3. */
  boilerplateMinEntries?: number;
};

export type ClaimSource = "exact" | "fuzzy" | "ref";

export type LayoutClass =
  | "running-header-footer"
  | "image-page-artifact"
  | "table-fragment"
  | "sidebar"
  | "entry-spillover"
  | "other";

export type DefectCode =
  "glued-word" | "broken-hyphenation" | "doubled-space" | "ligature-artifact";

export type UnclaimCluster = {
  cls: LayoutClass;
  pageStart: number;
  pageEnd: number;
  halfStart: number;
  halfEnd: number;
  blocks: number;
  chars: number;
  /** font sizes seen in the cluster (min, max) */
  sizeRange: [number, number];
  /** block kinds seen, as counts (describes the gap without quoting it) */
  kinds: Partial<Record<FlowBlockKind, number>>;
};

export type CoverageReport = {
  totals: {
    pages: number;
    blocks: number;
    chars: number;
    byKind: Record<
      string,
      {
        blocks: number;
        chars: number;
        claimed: number;
        claimedChars: number;
        boilerplate: number;
      }
    >;
  };
  claims: {
    exact: number;
    fuzzy: number;
    ref: number;
    /** attributed (single-owner) claimed blocks; boilerplate excluded */
    claimedBlocks: number;
    claimedChars: number;
    /** blockKey → [ownerEntryId] — every block has exactly one owner */
    byBlock: Record<string, string[]>;
  };
  /** blocks claimed by >= boilerplateMinEntries entries (shared headers,
   *  folios, repeated captions): measured separately, never attributed. */
  boilerplate: {
    minEntries: number;
    blocks: number;
    chars: number;
    /** fan-out histogram: distinct-claimer count → block count */
    byFanOut: Record<number, number>;
    entries: Array<BlockRef & { blockKey: string; fanOut: number }>;
  };
  /** per-entry attribution after single-owner resolution */
  perEntry: Record<
    string,
    { blocks: number; chars: number; boilerplateRefs: number }
  >;
  unclaimed: {
    blocks: number;
    chars: number;
    byClass: Record<
      LayoutClass,
      { blocks: number; chars: number; clusters: UnclaimCluster[] }
    >;
  };
  /** exactly-two-entry collisions, resolved to an owner (first claimer);
   *  boilerplate-fan-out blocks are NOT conflicts and never appear here */
  multiClaimed: Array<
    BlockRef & { blockKey: string; entries: string[]; owner: string }
  >;
  defects: Record<
    DefectCode,
    {
      count: number;
      entries: Array<{ entryId: string; pages: number[]; count: number }>;
    }
  >;
};

/** Collapse whitespace — the canonical form for exact substring claims. */
export function normalizeText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Aggressive fold for fuzzy claims: lowercase, strip everything that a
 *  legitimate re-glue may have removed or altered (spaces, hyphens,
 *  soft hyphens, ligature decompositions via NFKC). */
export function alphaFold(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/** Deterministic block identity from layout coordinates. */
export function blockKey(ref: BlockRef): string {
  return `${ref.page}:${ref.half}:${ref.col}:${ref.y}`;
}

function parseBlockKey(key: string): BlockRef {
  const [page, half, col, y] = key.split(":").map(Number) as [
    number,
    number,
    number,
    number,
  ];
  return { page, half, col, y };
}

const TABLE_ROW =
  /\d+\s*d\s*\d+|\d+\s*(?:gp|sp|cp|lb\.?|ft\.?)\b|\d+\s*[-–]\s*\d+\b|\d+%/i;

/** Deterministic layout-role classifier for an unclaimed block. Order matters:
 *  the first match wins (image pages contain edge bands contain everything). */
export function classifyLayout(
  block: { kind: FlowBlockKind; size: number; text: string; y: number },
  page: { height: number; bodySize: number },
  pageHasClaims: boolean,
  opts: Required<Pick<CoverageOptions, "edgeBand" | "sidebarSizeRatio">>,
): LayoutClass {
  if (page.bodySize === 0) return "image-page-artifact";
  if (
    block.y > page.height * (1 - opts.edgeBand) ||
    block.y < page.height * opts.edgeBand
  )
    return "running-header-footer";
  if (block.text.length <= 240 && TABLE_ROW.test(block.text))
    return "table-fragment";
  if (
    block.kind === "small" ||
    (page.bodySize > 0 && block.size < page.bodySize * opts.sidebarSizeRatio)
  )
    return "sidebar";
  if (pageHasClaims && /^[a-z,;:'")\]–—]/.test(normalizeText(block.text)))
    return "entry-spillover";
  return "other";
}

const DEFECT_PATTERNS: Record<DefectCode, RegExp> = {
  // lowercase letter immediately followed by a Capitalized word ("wordNext")
  "glued-word": /(?<=[a-z])(?=[A-Z][a-z])/gu,
  // hyphen + whitespace mid-word: a hyphenation split that was glued with a
  // space instead of removed ("ever- ything") — soft hyphens count too.
  "broken-hyphenation": /(?<=[A-Za-z])[-\u00AD][\u2010-\u2015\s]+[a-z]/gu,
  // runs of 2+ spaces inside text (kerning-loss artifacts survive here)
  "doubled-space": /(?<=\S)[ \t]{2,}(?=\S)/gu,
  // typographic ligature codepoints that survived NFKC-free export
  "ligature-artifact": /[\uFB00-\uFB04]/gu,
};

/** Count text-integrity defects in one exported text. */
export function detectTextDefects(text: string): Record<DefectCode, number> {
  const out = {} as Record<DefectCode, number>;
  for (const [code, re] of Object.entries(DEFECT_PATTERNS) as Array<
    [DefectCode, RegExp]
  >) {
    const matches = text.match(re);
    out[code] = matches ? matches.length : 0;
  }
  return out;
}

/** A flow block addressed by its half-page (FlowBlock has no page/half). */
type PlacedBlock = FlowBlock & { page: number; half: number };

/** Reading order: page, half, column, then top-to-bottom (y decreases). */
function readingOrder(flow: FlowPage[]): Array<PlacedBlock> {
  const out: PlacedBlock[] = [];
  const sortedPages = [...flow].sort(
    (a, b) => a.page - b.page || a.half - b.half,
  );
  for (const page of sortedPages)
    for (const block of [...page.blocks].sort(
      (a, b) => a.col - b.col || b.y - a.y,
    ))
      out.push({ ...block, page: page.page, half: page.half });
  return out;
}

const CLASS_LIST: LayoutClass[] = [
  "running-header-footer",
  "image-page-artifact",
  "table-fragment",
  "sidebar",
  "entry-spillover",
  "other",
];

/** Audit claimed entries against a flow document. Pure, deterministic. */
export function auditCoverage(
  flow: FlowPage[],
  entries: ClaimedEntry[],
  options: CoverageOptions = {},
): CoverageReport {
  const minClaimChars = options.minClaimChars ?? 6;
  const edgeBand = options.edgeBand ?? 0.07;
  const sidebarSizeRatio = options.sidebarSizeRatio ?? 0.95;
  const boilerMin = options.boilerplateMinEntries ?? 3;

  // deterministic claim order: entry id ascending — the first claimer of a
  // block is its owner, independent of input order.
  const orderedEntries = [...entries].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );

  // ---- index every block -------------------------------------------------
  const ordered = readingOrder(flow);
  const canonical = new Map<string, string>(); // blockKey → normalized text
  const rawLen = new Map<string, number>(); // blockKey → char count
  const halfPage = new Map<string, FlowPage>(); // "page:half" → page record
  for (const page of flow) halfPage.set(`${page.page}:${page.half}`, page);
  for (const block of ordered) {
    const key = blockKey(block);
    canonical.set(key, normalizeText(block.text));
    rawLen.set(key, block.text.length);
  }

  // ---- claims (candidate: blockKey → entryId → best claim source) --------
  const claimsByBlock = new Map<string, Map<string, ClaimSource>>();
  const bump = (key: string, entryId: string, source: ClaimSource) => {
    let byEntry = claimsByBlock.get(key);
    if (!byEntry) {
      byEntry = new Map();
      claimsByBlock.set(key, byEntry);
    }
    const rank: Record<ClaimSource, number> = { exact: 2, ref: 1, fuzzy: 0 };
    const prev = byEntry.get(entryId);
    if (prev === undefined || rank[source] > rank[prev])
      byEntry.set(entryId, source);
  };

  for (const entry of orderedEntries) {
    for (const ref of entry.blockRefs ?? [])
      if (canonical.has(blockKey(ref))) bump(blockKey(ref), entry.id, "ref");
    const texts = (entry.texts ?? [])
      .map((t) => ({ canon: normalizeText(t), fold: alphaFold(t) }))
      .filter((t) => t.canon.length > 0);
    if (texts.length === 0) continue;
    for (const [key, canon] of canonical) {
      if (canon.length < minClaimChars) continue;
      let source: ClaimSource | undefined;
      if (texts.some((t) => t.canon.includes(canon))) source = "exact";
      else {
        const fold = alphaFold(canonical.get(key)!);
        if (
          fold.length >= minClaimChars &&
          texts.some((t) => t.fold.includes(fold))
        )
          source = "fuzzy";
      }
      if (source) bump(key, entry.id, source);
    }
  }

  // ---- attribution: one owner per block, boilerplate excluded -------------
  const claims = {
    exact: 0,
    fuzzy: 0,
    ref: 0,
    claimedBlocks: 0,
    claimedChars: 0,
  };
  const byBlock: Record<string, string[]> = {};
  const perEntry: CoverageReport["perEntry"] = {};
  const boilerplate: CoverageReport["boilerplate"] = {
    minEntries: boilerMin,
    blocks: 0,
    chars: 0,
    byFanOut: {},
    entries: [],
  };
  const multiClaimed: CoverageReport["multiClaimed"] = [];
  const attributedKeys = new Set<string>();
  const boilerKeys = new Set<string>();
  const touchEntry = (id: string) =>
    (perEntry[id] ??= { blocks: 0, chars: 0, boilerplateRefs: 0 });

  for (const [key, byEntry] of [...claimsByBlock].sort()) {
    const claimants = [...byEntry.keys()].sort();
    const n = rawLen.get(key)!;
    if (claimants.length >= boilerMin) {
      // shared boilerplate: measured, never attributed to an entry
      boilerplate.blocks += 1;
      boilerplate.chars += n;
      boilerplate.byFanOut[claimants.length] =
        (boilerplate.byFanOut[claimants.length] ?? 0) + 1;
      boilerplate.entries.push({
        blockKey: key,
        ...parseBlockKey(key),
        fanOut: claimants.length,
      });
      boilerKeys.add(key);
      for (const id of claimants) touchEntry(id).boilerplateRefs += 1;
      continue;
    }
    const owner = claimants[0]!;
    claims[byEntry.get(owner)!] += 1;
    claims.claimedBlocks += 1;
    claims.claimedChars += n;
    byBlock[key] = [owner];
    attributedKeys.add(key);
    const slot = touchEntry(owner);
    slot.blocks += 1;
    slot.chars += n;
    if (claimants.length > 1)
      multiClaimed.push({
        blockKey: key,
        ...parseBlockKey(key),
        entries: claimants,
        owner,
      });
  }
  for (const entry of orderedEntries) touchEntry(entry.id);

  // ---- totals per kind ---------------------------------------------------
  const byKind: CoverageReport["totals"]["byKind"] = {};
  let totalChars = 0;
  for (const block of ordered) {
    const key = blockKey(block);
    const n = rawLen.get(key)!;
    totalChars += n;
    const slot = (byKind[block.kind] ??= {
      blocks: 0,
      chars: 0,
      claimed: 0,
      claimedChars: 0,
      boilerplate: 0,
    });
    slot.blocks += 1;
    slot.chars += n;
    if (attributedKeys.has(key)) {
      slot.claimed += 1;
      slot.claimedChars += n;
    } else if (boilerKeys.has(key)) {
      slot.boilerplate += 1;
    }
  }

  // ---- unclaimed clusters in reading order --------------------------------
  const pageClaimed = new Set<string>();
  for (const key of claimsByBlock.keys())
    pageClaimed.add(key.split(":").slice(0, 2).join(":"));

  const byClass = {} as CoverageReport["unclaimed"]["byClass"];
  for (const c of CLASS_LIST)
    byClass[c] = { blocks: 0, chars: 0, clusters: [] as UnclaimCluster[] };
  let current: UnclaimCluster | null = null;

  const flush = () => {
    if (!current) return;
    byClass[current.cls].clusters.push(current);
    current = null;
  };

  for (const block of ordered) {
    const key = blockKey(block);
    if (attributedKeys.has(key) || boilerKeys.has(key)) {
      flush(); // a claimed block (attributed or boilerplate) breaks a gap run
      continue;
    }
    const page = halfPage.get(`${block.page}:${block.half}`)!;
    const cls = classifyLayout(
      block,
      { height: page.height, bodySize: page.bodySize },
      pageClaimed.has(`${block.page}:${block.half}`),
      { edgeBand, sidebarSizeRatio },
    );
    const n = rawLen.get(key)!;
    byClass[cls].blocks += 1;
    byClass[cls].chars += n;
    const sameRun =
      current &&
      current.cls === cls &&
      current.pageStart === block.page &&
      current.halfStart === block.half;
    if (!sameRun) {
      flush();
      current = {
        cls,
        pageStart: block.page,
        pageEnd: block.page,
        halfStart: block.half,
        halfEnd: block.half,
        blocks: 0,
        chars: 0,
        sizeRange: [block.size, block.size],
        kinds: {},
      };
    }
    current!.blocks += 1;
    current!.chars += n;
    current!.sizeRange[0] = Math.min(current!.sizeRange[0], block.size);
    current!.sizeRange[1] = Math.max(current!.sizeRange[1], block.size);
    current!.kinds[block.kind] = (current!.kinds[block.kind] ?? 0) + 1;
  }
  flush();

  const unclaimedBlocks = Object.values(byClass).reduce(
    (s, g) => s + g.blocks,
    0,
  );
  const unclaimedChars = Object.values(byClass).reduce(
    (s, g) => s + g.chars,
    0,
  );

  // ---- text-integrity defects in claimed entry text ----------------------
  const defects = Object.fromEntries(
    (Object.keys(DEFECT_PATTERNS) as DefectCode[]).map((c) => [
      c,
      {
        count: 0,
        entries: [] as Array<{
          entryId: string;
          pages: number[];
          count: number;
        }>,
      },
    ]),
  ) as CoverageReport["defects"];
  for (const entry of orderedEntries) {
    const tally = { ...detectTextDefects("") };
    for (const t of entry.texts ?? []) {
      const d = detectTextDefects(t);
      for (const code of Object.keys(tally) as DefectCode[])
        tally[code] += d[code];
    }
    for (const [code, count] of Object.entries(tally) as Array<
      [DefectCode, number]
    >) {
      if (count === 0) continue;
      defects[code].count += count;
      defects[code].entries.push({
        entryId: entry.id,
        pages: [...new Set(entry.pages ?? [])].sort((a, b) => a - b),
        count,
      });
    }
  }

  return {
    totals: {
      pages: new Set(flow.map((p) => p.page)).size,
      blocks: ordered.length,
      chars: totalChars,
      byKind,
    },
    claims: { ...claims, byBlock },
    boilerplate,
    perEntry,
    unclaimed: { blocks: unclaimedBlocks, chars: unclaimedChars, byClass },
    multiClaimed,
    defects,
  };
}
