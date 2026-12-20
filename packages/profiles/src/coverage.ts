/**
 * P11 claim/coverage audit — "reading order and text integrity".
 *
 * Given a flow document (src/flow.ts contract) and the set of entries the
 * pipeline actually claims (by text or by explicit block refs), this computes:
 *
 *  a) which flow blocks are claimed (exact / fuzzy / by-ref),
 *  b) which are NOT claimed, grouped into clusters and classified by layout
 *     role (running header/footer, image-page artifacts, sidebars, table
 *     fragments, entry spillover) with page/half ranges and char counts,
 *  c) blocks claimed by more than one entry (multi-claims),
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
      { blocks: number; chars: number; claimed: number; claimedChars: number }
    >;
  };
  claims: {
    exact: number;
    fuzzy: number;
    ref: number;
    claimedBlocks: number;
    claimedChars: number;
    /** blockKey → claiming entry ids (all sources merged) */
    byBlock: Record<string, string[]>;
  };
  unclaimed: {
    blocks: number;
    chars: number;
    byClass: Record<
      LayoutClass,
      { blocks: number; chars: number; clusters: UnclaimCluster[] }
    >;
  };
  multiClaimed: Array<BlockRef & { blockKey: string; entries: string[] }>;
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

  // ---- claims ------------------------------------------------------------
  const claimsByBlock = new Map<string, Set<string>>();
  const claimSourceByBlock = new Map<string, ClaimSource>();
  const bump = (key: string, entryId: string, source: ClaimSource) => {
    if (!claimsByBlock.has(key)) claimsByBlock.set(key, new Set());
    claimsByBlock.get(key)!.add(entryId);
    const prev = claimSourceByBlock.get(key);
    const rank: Record<ClaimSource, number> = { exact: 2, ref: 1, fuzzy: 0 };
    if (prev === undefined || rank[source] > rank[prev])
      claimSourceByBlock.set(key, source);
  };

  for (const entry of entries) {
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

  const claims = {
    exact: 0,
    fuzzy: 0,
    ref: 0,
    claimedBlocks: 0,
    claimedChars: 0,
  };
  const byBlock: Record<string, string[]> = {};
  for (const [key, owners] of [...claimsByBlock].sort()) {
    const src = claimSourceByBlock.get(key)!;
    claims[src] += 1;
    claims.claimedBlocks += 1;
    claims.claimedChars += rawLen.get(key)!;
    byBlock[key] = [...owners].sort();
  }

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
    });
    slot.blocks += 1;
    slot.chars += n;
    if (claimsByBlock.has(key)) {
      slot.claimed += 1;
      slot.claimedChars += n;
    }
  }

  // ---- multi-claims ------------------------------------------------------
  const multiClaimed = Object.entries(byBlock)
    .filter(([, owners]) => owners.length > 1)
    .map(([key, owners]) => ({
      blockKey: key,
      ...parseBlockKey(key),
      entries: owners,
    }));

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
    if (claimsByBlock.has(key)) {
      flush(); // a claimed block always breaks a gap run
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
  for (const entry of [...entries].sort((a, b) => a.id.localeCompare(b.id))) {
    const perEntry = { ...detectTextDefects("") };
    for (const t of entry.texts ?? []) {
      const d = detectTextDefects(t);
      for (const code of Object.keys(perEntry) as DefectCode[])
        perEntry[code] += d[code];
    }
    for (const [code, count] of Object.entries(perEntry) as Array<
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
    unclaimed: { blocks: unclaimedBlocks, chars: unclaimedChars, byClass },
    multiClaimed,
    defects,
  };
}
