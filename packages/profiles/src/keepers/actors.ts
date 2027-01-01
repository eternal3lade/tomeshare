/**
 * Keepers of the Elven Rings — "Adversaries and Allies" stat-block profile
 * (P25.1). The book prints ~42 NPC/creature blocks: a Title-Case sz13
 * heading, a biography paragraph, then a stat block beginning with a
 * size+type line. Two score formats appear: social-only inline triples
 * ("INT 14 (+2) WIS 16 (+3) …") for NPCs and paired six-ability header+value
 * lines ("STR DEX CON INT WIS CHA" / "14 (+2) 18 (+4) …") for warriors and
 * beasts. Biography prose interleaves inside stat blocks (pp. 26, 69, 84) and
 * must never land in scores/stats fields; it becomes the entry biography.
 *
 * Name resolution is a documented four-pass cascade over the real flow
 * (audit-c611fd8):
 *  P1 headings — nearest sz12–14 heading above the block in the same column
 *     (rejects chapter labels and score-bearing split rows); wrapped-column
 *     continuation: a heading ending one column (bottom, pp. x≈323) labels
 *     the block starting the top of the next page's first column (Elladan
 *     and Elrohir, p. 43→44), and a bottom-of-page x79 heading labels the
 *     x323 block top above it (Glorfindel, p. 44).
 *  P2 split social rows — the name trailing the score line of a heading
 *     block ("INT 18 (+4) … Lord Celeborn", p. 58).
 *  P3 index registry — pp. 147+ name the NPCs with printed page numbers
 *     (PDF pages = printed + offset, derived from heading agreement); an
 *     unused record whose aligned page range covers the block names it.
 *     Also canonicalises prose-tailed glued headings ("Zagruk, the Voice
 *     From Beyond on a staff …", p. 66).
 *  P4 spread continuation — an unnamed block joins a column-exclusive
 *     P1/P2-named host in the same column within one page.
 * Unnamed blocks that fail every pass are dropped with a warning; the entry
 * is never silently mislabelled.
 */
import { stableId } from "@tomeshare/core";
import type { ContentEntry, Warning } from "@tomeshare/schema";
import type { Flow, FlowBlock, FlowPage } from "../flow.js";
import type { AssembleOpts } from "../lotr-core/assemble.js";

const PATRONS = ["galadriel", "celeborn"];

const SIZE_TYPE =
  /\b(Tiny|Small|Medium|Large|Huge|Gargantuan)\s+([a-z][a-z]*(?:\([^)]*\))?(?:\s+[a-z][a-z ]*)?)/;
const ABILITY_HEADER = /STR\s+DEX\s+CON(?:\s+INT(?:\s+WIS(?:\s+CHA)?)?)?/;
const SCORE_CELL = /(\d+)\s*\(([+−-]\d+)\)/g;
const VALUE_RUN = /^((?:\s*\d+\s*\([+−-]\d+\))+\s*)/;
const INLINE_SCORES =
  /(?:^|\s)(?:STR|DEX|CON|INT|WIS|CHA)\s+\d+\s*\([+−-]\d+\)(?:\s+(?:STR|DEX|CON|INT|WIS|CHA)\s+\d+\s*\([+−-]\d+\))*/g;
const TRAIT_LEAD =
  /^([A-Z][A-Z'’][A-Z'’\-, ]{1,38}?)(\s*\([^)]*\))?\s*[.:]\s+(?=\S)/;
/** Use counters printed inside feature heading parens: "(1/day)", "(3/day)",
 * "(1/scene)". Anything else in parens stays in the body text verbatim. */
const USE_COUNTER =
  /^\s*\(\s*(\d+)\s*\/\s*(long rest|short rest|day|scene|dawn|rest)\s*\)$/i;
// P26.2 (defect-audit D5): the book's refresh-wording that USE_COUNTER does
// not cover — "(Recharges after a Long rest)" refreshes on a long rest, and
// "(Recharge N)" / "(Recharge N–M)" is the native recharge period (the
// printed range minimum is the recovery formula; omitting it defaults to 6
// at prepare time — verified live, native-dnd5e-shapes.md).
const RECOVERY_LINE =
  /^\s*\(\s*recharges?\s+(?:after|when)\s+(?:an?\s+)?(long|short)\s+rest\.?\s*\)$/i;
const RECHARGE_LINE =
  /^\s*\(\s*recharge\s*(\d{1,2})?\s*(?:[–—-]\s*\d{1,2}\s*)?\.?\s*\)$/i;
function parseUsage(paren: string | undefined): Item["usage"] | null {
  if (!paren) return null;
  const m = USE_COUNTER.exec(paren);
  if (m) {
    const per = (
      /^(?:long|rest)$/i.test(m[2]!)
        ? "long"
        : /^short$/i.test(m[2]!)
          ? "short"
          : m[2]!.toLowerCase()
    ) as "day" | "scene" | "dawn" | "short" | "long";
    return { value: Number(m[1]), per };
  }
  const rl = RECOVERY_LINE.exec(paren);
  if (rl) return { value: 1, per: rl[1]!.toLowerCase() as "long" | "short" };
  const rc = RECHARGE_LINE.exec(paren);
  if (rc)
    return rc[1]
      ? { value: 1, per: "recharge", formula: rc[1] }
      : { value: 1, per: "recharge" };
  return null;
}
/** An item (trait/attack) name starts a segment or follows sentence-ending
 * punctuation; anything else — even ALL-CAPS runs inside a name — stays
 * attached. (A plain `(?=[A-Z]…[.:]\s)` lookahead splits mid-name:
 * "MAGIC GREAT BOW." would also split at "GREAT BOW.".) Names may carry a
 * use counter before the period ("MIGHT OF THE FIRSTBORN (2/day) ."). */
const ITEM_SPLIT =
  /(?:(?<=^)|(?<=[.!?]['"\u201d]?\s))(?=[A-Z][A-Z'’\-][A-Z'’\-, ]*?(?:\s*\([^)]*\))?\s*[.:]\s)/g;

const VALUE_MARK = /(?:\+\d|\d+d\d+|\bft\.?\b|\bm\b|\b(?:gp|sp|cp|xp)\b|%)/;
const BARE = (t: string): string => t.replace(/[^\p{L}\p{N}'’.-]/gu, "");
const isLowerTok = (t: string): boolean => /^\p{Ll}/u.test(BARE(t));
const isUpperTok = (t: string): boolean => /^\p{Lu}\p{Ll}/u.test(BARE(t));

/** Split biography prose that interleaved with stat values (the right-hand
 * text column shares extraction lines with the stat box). Values are kept
 * as everything that is not prose: proper-noun/skill/unit tokens. A prose
 * run starts at a lowercase token with no number/unit within two tokens
 * ("was born in", "of his great age"), or at a comma-less Capitalised word
 * followed by two lowercase words ("Celeborn is very tall"). Value tokens
 * resume after a prose run (Westron… -> "Westron, telepathy 60 ft.",
 * "Nature +16"). Parenthesised fragments and comma-separated capital lists
 * are always value. */
function proseSplit(seg: string): [string, string[]] {
  const toks = seg.split(/\s+/);
  const value: string[] = [];
  const prose: string[] = [];
  let run: string[] = [];
  let depth = 0;
  let phrase = false;
  const flushRun = (): void => {
    if (run.length) prose.push(run.join(" "));
    run = [];
  };
  const isGrade = (i: number): boolean => {
    const t = toks[i] ?? "";
    if (VALUE_MARK.test(t)) return true;
    if (/^\+?\d[\d,.]*$/.test(t))
      // "N." immediately followed by a Capitalised heading is page chrome
      return !(/^\d+\.$/.test(t) && /^\p{Lu}/u.test(BARE(toks[i + 1] ?? "")));
    return false;
  };
  const adjacent = (i: number): boolean =>
    [0, 1, 2].some((k) => isGrade(i + k));
  // conjunctions never open a stat value, even when followed by one
  const CONNECTIVE =
    /^(?:until|before|after|since|while|though|although|whenever)$/;
  const STOPWORD =
    /^(?:the|a|an|this|that|of|in|on|to|with|and|was|were|is|are|his|her|he|she|they|it|for|at|by)$/;
  // Sentence-starting function words: at a segment start "The" opens prose,
  // but "Master" can open a name value ("OCCUPATION Master of the Havens").
  const SENT_START =
    /^(?:the|a|an|this|that|these|those|he|she|it|they|we|you|i|his|her|its|their|my|your|in|at|on|by|as|when|while|after|before|but|and|so|there|here|if|though|although|until|since|however)$/;
  const hasStopwordAhead = (i: number): boolean => {
    for (let k = i; k <= i + 3; k++)
      if (STOPWORD.test(BARE(toks[k] ?? ""))) return true;
    return false;
  };
  // A lowercase token glued between two name words ("Master of the Havens")
  // is part of the value — but only without list punctuation before it
  // ("Nature +16, of the House of the Swanship" is interleaved biography).
  const nameChain = (i: number): boolean => {
    const prev = toks[i - 1] ?? "";
    if (!value.length || /[,.!?;:]/.test(prev) || !isUpperTok(prev))
      return false;
    for (let k = i + 1; k <= i + 2; k++)
      if (isUpperTok(toks[k] ?? "")) return true;
    return false;
  };
  const proseStart = (i: number): boolean => {
    if (depth > 0) return false;
    const bare = BARE(toks[i] ?? "");
    if (CONNECTIVE.test(bare)) return true;
    // "7. THE EAST GATE" — a numbered page heading is never a value
    if (/^\d+\.$/.test(bare) && /^\p{Lu}/u.test(BARE(toks[i + 1] ?? "")))
      return true;
    // Verb-led values ("understands Black Speech but can't speak") run on
    // until the segment end; only an obvious new sentence cuts them off.
    if (
      value.length &&
      isLowerTok(BARE(value[0] ?? "")) &&
      !hasStopwordAhead(i)
    )
      return false;
    if (isLowerTok(toks[i] ?? ""))
      return (
        !adjacent(i) &&
        (i > 0 || (isLowerTok(toks[1] ?? "") && isLowerTok(toks[2] ?? "")))
      );
    if (
      isUpperTok(toks[i] ?? "") &&
      /[.!?]["'”]?$/.test(toks[i + 1] ?? "") &&
      !isGrade(i + 1)
    )
      return true; // "…HIT POINTS 52 (8d8 + 16) Orcish standards." — biography
    if (i === 0 && isUpperTok(toks[i] ?? "") && !SENT_START.test(bare))
      return false; // a proper name may open a value right after a label
    const prevTok = toks[i - 1] ?? "";
    if (/[,:]$/.test(prevTok) && isUpperTok(prevTok) && !/,$/.test(bare))
      return false; // last item of a comma-separated capital list
    if (/,$/.test(bare)) return false; // list member
    return (
      isUpperTok(toks[i] ?? "") &&
      isLowerTok(toks[i + 1] ?? "") &&
      isLowerTok(toks[i + 2] ?? "")
    );
  };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i] ?? "";
    depth = Math.max(
      0,
      depth - ((toks[i - 1] ?? "").match(/\)/g)?.length ?? 0),
    );
    depth += t.match(/\(/g)?.length ?? 0;
    if (!run.length && isLowerTok(t) && nameChain(i)) {
      phrase = true;
      value.push(t);
      continue;
    }
    if (phrase && !/[.:!?"]/.test(t)) {
      value.push(t);
      continue;
    }
    phrase = false;
    if (run.length) {
      const resumes =
        !proseStart(i) &&
        (adjacent(i) ||
          (isUpperTok(t) &&
            !isLowerTok(toks[i + 1] ?? "") &&
            !/[.,]$/.test(BARE(t)) &&
            adjacent(i + 1)));
      if (!resumes) {
        run.push(t);
        continue;
      }
      flushRun();
    }
    if (proseStart(i)) {
      flushRun();
      run = [t];
      continue;
    }
    value.push(t);
  }
  flushRun();
  return [value.join(" ").trim(), prose];
}

/** ALL-CAPS stat labels; each cut ends the previous field. */
const FIELD_LABELS: [string, string][] = [
  ["occupation", "OCCUPATION"],
  ["distinctive_features", "DISTINCTIVE FEATURES"],
  ["armour_class", "ARMOUR CLASS"],
  ["hit_points", "HIT POINTS"],
  ["speed", "SPEED"],
  ["saving_throws", "S ?(?:SA)?AVING THROWS"],
  ["skills", "S ?(?:SK?ILLS|KILLS)"],
  ["damage_vulnerabilities", "DAMAGE VULNERABILITIES"],
  ["damage_resistances", "DAMAGE RESISTANCES"],
  ["damage_immunities", "DAMAGE IMMUNITIES"],
  ["condition_immunities", "CONDITION IMMUNITIES"],
  ["senses", "SENSES"],
  ["languages", "LANGUAGES"],
  ["treasure", "TREASURE"],
];
const ITEM_BUCKET = new Set(["actions", "reactions", "traits"]);

const clean = (s: string): string =>
  s
    .replace(/\u2019/g, "'")
    .replace(/\s+/g, " ")
    .replace(/([a-zA-ZÀ-ÿ])- ?([a-z])/g, "$1-$2")
    .trim();
const norm = (s: string): string =>
  clean(s)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}'’ ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
const tokens = (s: string): string[] =>
  norm(s)
    .split(" ")
    .filter((t) => t && !["lady", "lord", "the"].includes(t));
const entityKey = (s: string): string => tokens(s).join(" ");
const STOP = new Set([
  "the",
  "of",
  "a",
  "an",
  "and",
  "on",
  "in",
  "at",
  "to",
  "for",
  "with",
  "his",
  "her",
  "its",
]);
/** Cut a glued prose tail off a heading name ("Zagruk, the Voice From
 * Beyond on a staff topped with an owl skull for support." -> "Zagruk, the
 * Voice From Beyond"; "Osklhûg cover the presence of the Dragon." ->
 * "Osklhûg"): the name ends at the first multi-letter lowercase word that
 * is not a function word, then trailing function words are dropped. */
function trimHeadingTail(name: string): string {
  const toks = name.split(" ");
  let end = toks.length;
  for (let i = 1; i < toks.length; i++) {
    const t = (toks[i] ?? "").replace(/[^\p{L}]/gu, "");
    if (t.length >= 4 && t === t.toLowerCase() && !STOP.has(t)) {
      end = i;
      break;
    }
  }
  while (
    end > 2 &&
    STOP.has((toks[end - 1] ?? "").replace(/[^\p{L}]/gu, "").toLowerCase())
  )
    end--;
  return toks
    .slice(0, end)
    .join(" ")
    .replace(/[.,;:]+$/, "")
    .trim();
}

type NameRecord = { name: string; page: number; page2: number };

/** The book's index (pp. 147+) names every indexed NPC with printed page
 * numbers/spans. Locations ("Lothlórien 43 – 54") carry long spans; keep
 * only records that can address a single stat block (span ≤ 2). */
function indexRegistry(pages: FlowPage[]): NameRecord[] {
  const out: NameRecord[] = [];
  for (const p of pages) {
    if (p.page < 146) continue;
    for (const b of p.blocks) {
      if (b.size > 7 || b.text.length < 40) continue;
      const re =
        /([A-Z][A-Za-zÀ-ÿ'’Ũäëïöû][A-Za-zÀ-ÿ'’Ũäëïöû ,.\\-–—]*?)\s(\d{1,3})(?:\s*[–-]\s*(\d{1,3}))?(?=\s+[A-Z]|$)/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(b.text))) {
        const name = clean(m[1] ?? "");
        const page = Number(m[2]);
        const page2 = Number(m[3] ?? m[2]);
        if (page < 11 || page > 146 || name.length < 3) continue;
        if (tokens(name).length === 0) continue;
        // Locations and magic items are indexed too; they never head a stat
        // block ("Library of Elrond, The 39", "Nenya, the Ring of Water 46").
        if (
          /(?:\b(ring|sword|blade|amulet|torc|cloak| dagger|shield|helm)\b|, the$)/i.test(
            name,
          )
        )
          continue;
        if (
          /^(?:the\s+)?(?:library|hall|halls|cave|caves|tower|towers|forest|woods|lake|river|vale|valley|mountains?|isle|city|citadel|bridge|gates?|haven|harbou?r|shores?|fields?|plains?|roads?|glen|waterfall|spring|pools?|orchard|garden|chambers?|steps?|stair)\b/i.test(
            name,
          )
        )
          continue;
        if (page2 - page > 2) continue;
        out.push({ name, page, page2 });
      }
    }
  }
  // PDF page = printed page + offset. Derive the offset as the mode of
  // (heading page − printed page) over records whose name appears verbatim
  // as a heading somewhere in the book.
  const votes = new Map<number, number>();
  const headings = pages
    .filter((p) => p.page < 146)
    .flatMap((p) =>
      p.blocks
        .filter((b) => b.size >= 12 && b.size < 15)
        .map((b) => ({ pg: p.page, key: entityKey(b.text) })),
    );
  for (const r of out)
    for (const h of headings) {
      const d = h.pg - r.page;
      // The offset is the unnumbered front-matter count: non-negative and
      // bounded; unconstrained voting lets section-title coincidences win.
      if (d < 0 || d > 30) continue;
      if (
        h.key &&
        (h.key === entityKey(r.name) ||
          h.key.startsWith(entityKey(r.name)) + " ")
      )
        votes.set(d, (votes.get(d) ?? 0) + 1);
    }
  const offset = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 4;
  return out.map((r) => ({
    ...r,
    page: r.page + offset,
    page2: r.page2 + offset,
  }));
}

/** Letterspaced chapter/special-matter titles survive extraction as
 * tracking noise ("W ay l ayers"); names never look like this. */
export function isTrackedNoise(text: string): boolean {
  const toks = text.split(/\s+/).filter(Boolean);
  if (toks.length < 3) return false;
  return toks.filter((t) => t.length === 1).length / toks.length > 0.25;
}

/** A single-line size-12+ block that reads as a name/epithet rather than a
 * sentence ("Arblaud the Misguided", "Captain of Mithlond"). */
function isNameLikeText(text: string): boolean {
  const t = text.trim();
  if (t.length < 3 || t.length > 60 || /[.!?]$/.test(t) || /\s{2,}/.test(t))
    return false;
  const toks = t.split(/\s+/);
  if (toks.length > 5) return false;
  if (!/^[A-Z]/.test(toks[0] ?? "")) return false;
  return !toks.some(
    (w) =>
      /^[a-z]{2,}$/.test(w) &&
      !/^(the|of|and|a|an|and|el|the)$/.test(w.toLowerCase()),
  );
}

function isNameHeading(b: FlowBlock): boolean {
  return (
    (((b.kind === "heading" || b.kind === "subhead") && b.size >= 12) ||
      // A name printed in body size (the "Elrond" label on p. 43 sits at
      // body font size): accept only very short, name-shaped text.
      (b.kind === "body" &&
        b.size >= 8 &&
        isNameLikeText(b.text) &&
        b.text.trim().length <= 30)) &&
    b.size < 15 &&
    b.text.trim().length >= 3 &&
    !new RegExp(INLINE_SCORES.source).test(b.text) &&
    !isTrackedNoise(b.text) &&
    !/S C H E M|SCHEMES AND TROUBLE|CONTENTS|INDEX|SPECIAL MATTER/.test(
      norm(b.text).toUpperCase(),
    )
  );
}

/** A label that also appears ≥sz20 on the page is chapter art, not a name. */
function isChapterLabel(name: string, p: FlowPage): boolean {
  const key = norm(name).replace(/[^a-zà-ÿ ]/g, "");
  return p.blocks.some(
    (b) =>
      b.size >= 20 &&
      norm(b.text)
        .replace(/[^a-zà-ÿ ]/g, "")
        .includes(key) &&
      key.length > 3,
  );
}

function isStatBlock(b: FlowBlock): boolean {
  if (
    b.kind === "heading" ||
    b.kind === "subhead" ||
    b.size > 9.5 ||
    b.text.length < 80
  )
    return false;
  if (
    new RegExp(INLINE_SCORES.source).test(b.text) ||
    ABILITY_HEADER.test(b.text)
  )
    return true;
  // Prose-first blocks (Lord Celeborn, p. 58) lack the size/type anchor.
  return (
    /OCCUPATION/.test(b.text) &&
    /ARMOUR CLASS|HIT POINTS|DISTINCTIVE FEATURES/.test(b.text)
  );
}

type Item = {
  name: string;
  text: string;
  usage?: {
    value: number;
    per: "day" | "scene" | "dawn" | "short" | "long" | "recharge";
    /** Printed recharge range minimum ("Recharge 5–6" → "5"). */
    formula?: string;
  };
};
type Parsed = {
  type: string;
  scores: Record<string, number>;
  stats: Record<string, string>;
  traits: Item[];
  actions: Item[];
  reactions: Item[];
  prose: string[];
};

function parseScores(text: string): Record<string, number> {
  const scores: Record<string, number> = {};
  const inline = /(?:^|\s)(STR|DEX|CON|INT|WIS|CHA)\s+(\d+)\s*\(([+−-]\d+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = inline.exec(text)))
    if (m[1]) scores[m[1].toLowerCase()] = Number(m[2]);
  const hdr = ABILITY_HEADER.exec(text);
  if (hdr?.index !== undefined) {
    const keys = hdr[0]
      .trim()
      .split(/\s+/)
      .map((k) => k.toLowerCase());
    const tail = text.slice(hdr.index + hdr[0].length);
    // The value row usually follows the header directly, but interleaved
    // biography can push it down the block (Zagruk p. 66, Osklhûg p. 125):
    // take the first run of at least keys.length score cells.
    let cells = [...(VALUE_RUN.exec(tail)?.[1] ?? "").matchAll(SCORE_CELL)];
    if (cells.length < keys.length) {
      for (const run of tail.matchAll(/(?:\s*\d+\s*\([+−-]\d+\))+/g)) {
        const found = [...run[0].matchAll(SCORE_CELL)];
        if (found.length >= keys.length) {
          cells = found;
          break;
        }
      }
    }
    cells.slice(0, keys.length).forEach((c, i) => {
      const k = keys[i];
      if (k) scores[k] = Number(c[1]);
    });
  }
  return scores;
}

type Cut = {
  /** Index just past the cut text — where the next segment begins. */
  at: number;
  /** Where this cut's own marker text begins (label text must not bleed
   * into the previous field's value). Equal to `at` for anonymous cuts. */
  from: number;
  label: string | null;
};

function cutsFor(text: string): Cut[] {
  const cuts: Cut[] = [];
  const size = /^ACTIONS\b/.test(text) ? null : SIZE_TYPE.exec(text);
  if (size?.index !== undefined)
    cuts.push({
      at: size.index + size[0].length,
      from: size.index,
      label: null,
    });
  const hdr = ABILITY_HEADER.exec(text);
  for (const m of text.matchAll(INLINE_SCORES))
    if (
      m.index !== undefined &&
      (!hdr || m.index < hdr.index || m.index >= hdr.index + hdr[0].length)
    )
      cuts.push({ at: m.index + m[0].length, from: m.index, label: null });
  if (hdr?.index !== undefined) {
    const values = VALUE_RUN.exec(text.slice(hdr.index + hdr[0].length));
    cuts.push({
      at: hdr.index + hdr[0].length + (values?.[1]?.length ?? 0),
      from: hdr.index,
      label: null,
    });
  }
  for (const [key, label] of FIELD_LABELS) {
    const re = new RegExp(`(?:^|\\s)(?:${label})\\s+`, "g");
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)))
      if (m.index !== undefined)
        cuts.push({
          at: m.index + m[0].length,
          from: m.index + (/^\s/.test(m[0]) ? 1 : 0),
          label: key,
        });
  }
  const chal = /(?:^|\s)CHALLENGE\s+\d+(?:\/\d+)?(?:\s*\([^)]*\))?/.exec(text);
  if (chal?.index !== undefined)
    cuts.push({
      at: chal.index + chal[0].length,
      from: chal.index + (/^\s/.test(chal[0]) ? 1 : 0),
      label: null,
    });
  for (const sec of ["ACTIONS", "REACTIONS"]) {
    const re = new RegExp(`(?:^|\\s)${sec}\\s+`, "g");
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)))
      if (m.index !== undefined)
        cuts.push({
          at: m.index + m[0].length,
          from: m.index + (/^\s/.test(m[0]) ? 1 : 0),
          label: sec.toLowerCase(),
        });
  }
  return cuts
    .sort((a, b) => a.at - b.at)
    .filter((c, i, arr) => i === 0 || c.at > (arr[i - 1]?.at ?? -1));
}

/** P26.2 (defect-audit D2/D3): an ALL-CAPS feature heading can survive the
 * column de-interleave glued behind sentence-detached debris — a stray
 * lowercase fragment from a hyphenated word split across the gutter
 * ("…a language. earth UNARMOURED DEFENCE. …") or the book's " - " bullet
 * separator ("…across. - WALK WITHOUT SOUND OR FOOTFALL. …"). ITEM_SPLIT's
 * punctuation lookbehind then never fires. Detach a heading preceded by at
 * most three lowercase words after a sentence end; never touch prose that
 * merely contains capitals mid-sentence (a heading must end in ".:" after
 * the uppercase run). */
function detachBuriedHeadings(text: string): string {
  return text.replace(
    /(?<=[.!?])\s+(?:(?:\p{Ll}[a-z'-]*|[-–—])\s+){0,3}(?=[A-Z][A-Z'’][A-Z'’\- ]{2,}[.:]\s)/gu,
    ". ",
  );
}

function parseItems(text: string): Item[] {
  const out: Item[] = [];
  for (const part of detachBuriedHeadings(text).split(ITEM_SPLIT)) {
    const lead = part.trim();
    if (!lead) continue;
    const m = TRAIT_LEAD.exec(lead);
    if (m?.[1] && m.index !== undefined) {
      const usage = parseUsage(m[2]);
      // A non-usage parenthetical in a heading (e.g. "(at will)") stays
      // verbatim at the head of the body instead of being dropped.
      const kept = m[2] && !usage ? `${m[2].trim()} ` : "";
      const item: Item = {
        name: m[1].trim(),
        text: (kept + lead.slice(m[0].length).trim()).trim(),
      };
      if (usage) item.usage = usage;
      out.push(item);
    } else {
      const last = out[out.length - 1];
      if (last) last.text += " " + lead;
    }
  }
  return out;
}

function parseStatBlock(text: string): Parsed {
  const out: Parsed = {
    type: "",
    scores: parseScores(text),
    stats: {},
    traits: [],
    actions: [],
    reactions: [],
    prose: [],
  };
  const size = /^ACTIONS\b/.test(text) ? null : SIZE_TYPE.exec(text);
  if (size?.[1] && size[2])
    out.type = `${size[1]} ${size[2].trim()}`.replace(/\s+/g, " ").trim();
  const challenge = /(?:^|\s)CHALLENGE\s+(\d+(?:\/\d+)?(?:\s*\([^)]*\))?)/.exec(
    text,
  );
  if (challenge?.[1])
    out.stats["challenge"] = challenge[1].replace(/\s+/g, " ").trim();
  let prev = 0;
  let current: string | null = null;
  const flush = (raw: string) => {
    const seg = raw
      .replace(/\u2019/g, "'")
      .replace(/\s+/g, " ")
      .trim();
    if (!seg) return;
    // Leftover from the SIZE_TYPE cut: a bare parenthesised creature-type
    // fragment ("(Orc)", "(Elf)") — the type is already in out.type.
    if (/^\([\p{L} ,.'’-]+\)$/u.test(seg)) return;
    if (!current) {
      if (TRAIT_LEAD.test(seg)) out.traits.push(...parseItems(seg));
      else out.prose.push(seg);
      return;
    }
    if (ITEM_BUCKET.has(current))
      (out[current as "traits" | "actions" | "reactions"] as Item[]).push(
        ...parseItems(seg),
      );
    else {
      const [value, tails] =
        /_(?:immunities|resistances)$/.test(current) ||
        /^understands /.test(seg)
          ? ([seg, []] as [string, string[]])
          : proseSplit(seg);
      if (value)
        out.stats[current] = out.stats[current]
          ? `${out.stats[current]} ${value}`
          : value;
      out.prose.push(...tails);
    }
  };
  for (const c of cutsFor(text)) {
    if (c.at <= prev) continue;
    flush(text.slice(prev, Math.max(prev, c.from)));
    current = c.label;
    prev = c.at;
  }
  flush(text.slice(prev));
  // A stat value may end on a period that came from interleaved biography
  // ("…Orcish standards.") — trim it unless it terminates a unit/abbrev.
  for (const [k, v] of Object.entries(out.stats)) {
    const m = /^(.*?)([.:;]+)$/.exec(v);
    if (
      m?.[1] &&
      !/\b(?:ft|yd|gp|sp|cp|xp|min|mins|sec|hrs|hr|approx|dept|nos?)$/i.test(
        m[1],
      )
    )
      out.stats[k] = m[1].trim();
  }
  return out;
}

type Candidate = {
  page: number;
  block: FlowBlock;
  parsed?: Parsed;
  name?: string;
  nameSource: string;
};

/** Detect a printed stat block that describes two named individuals with
 * per-person SKILLS rows, e.g. "SKILLS (Elladan) Animal Handling +5, …
 * (Elrohir) Animal Handling +8, …". Returns one descriptor per person —
 * own name, own skills row, and distinctive features filtered to entries
 * not attributed to the *other* person ("Wary" stays shared, "Bold
 * (Elladan)" goes only to Elladan). Returns null unless every skill row is
 * person-prefixed and each prefix is a single name token of the entry name
 * (group blocks like "Dwarves of Copperhall" must never split). */
function pairedPersons(
  parsed: Parsed,
  entryName: string,
): { name: string; skills: string; features: string }[] | null {
  const skills = parsed.stats["skills"] ?? "";
  const rows = [
    ...skills.matchAll(
      /\((\p{Lu}\p{Ll}[\p{Ll}’-]*)\)\s*([^()]+?)(?=\s*\(\p{Lu}|\s*$)/gu,
    ),
  ];
  if (rows.length < 2) return null;
  const names = [...new Set(rows.map((r) => r[1]!))];
  if (names.length < 2 || new Set(names).size !== rows.length) return null;
  const nameTokens = new Set(
    entryName
      .split(/[^\p{L}]+/u)
      .map((t) => t.toLowerCase())
      .filter(Boolean),
  );
  if (!names.every((n) => nameTokens.has(n.toLowerCase()))) return null;
  const allSkillRows =
    (skills.match(/\(\p{Lu}/gu) ?? []).length === rows.length;
  if (!allSkillRows || !rows.every((r) => /\+\d/.test(r[2]!))) return null;
  const rawFeatures = parsed.stats["distinctive_features"];
  const splitFeatures = (): string[] =>
    rawFeatures
      ? rawFeatures
          .split(/,(?![^(]*\))/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
  return names.map((target) => ({
    name: target,
    skills:
      rows
        .filter((r) => r[1] === target)
        .map((r) => r[2]!.trim())
        .join(", ") || "",
    features: splitFeatures()
      .filter((f) => {
        const m = /\((\p{Lu}\p{Ll}[\p{Ll}’-]*)\)\s*$/u.exec(f);
        return !m || m[1] === target;
      })
      .map((f) => f.replace(/\s*\((\p{Lu}\p{Ll}[\p{Ll}’-]*)\)\s*$/u, ""))
      .join(", "),
  }));
}

export function actors(
  input: Flow | FlowPage[],
  o: AssembleOpts,
): ContentEntry[] {
  const pages = Array.isArray(input) ? input : input.flow;
  const registry = indexRegistry(pages);
  const byPage = new Map<number | string, FlowPage>();
  for (const p of pages) {
    // Flow JSON carries page numbers as strings; lookups may compute with
    // them (`c.page - 1` yields a number), so index both spellings.
    byPage.set(p.page as unknown as number, p);
    const n = Number(p.page);
    if (Number.isFinite(n)) byPage.set(n, p);
  }
  const blocks: Candidate[] = [];
  for (const p of pages)
    for (const b of p.blocks)
      if (isStatBlock(b))
        blocks.push({ page: p.page, block: b, nameSource: "" });

  const canonical = (name: string, page: number): string => {
    const base = name.replace(/^\d+\s*[:–-]?\s*/, "").trim() || name;
    const trimmed = trimHeadingTail(base);
    const tkey = entityKey(trimmed);
    if (!tkey) return trimmed || name;
    // Index records near the page are authoritative for split heads
    // ("Edrain, Steward" -> "Edrain, Steward of the Dwarf House"), chapter-
    // glued headings ("2977: ATTACK ON DWARFERRY Dorlas the Messenger") and
    // prose-tailed glue ("Zagruk, the Voice From Beyond on a staff …").
    // The more complete name wins: a heading that STARTS with the record
    // ("Galdor of the Quill" vs index "Galdor") keeps the heading. The
    // substring clause must not fire when the heading is a genuine title
    // form ("Captain of Mithlond") whose trailing word is a bare indexed
    // place ("Mithlond 27"): a Title-Case lead before the record is the
    // person's own printed title, not chapter glue.
    const titleLeadBefore = (recordName: string): boolean => {
      const low = trimmed.toLowerCase();
      const at = low.lastIndexOf(" " + entityKey(recordName));
      if (at <= 0) return false;
      const lead = trimmed.slice(0, at).trim();
      if (!lead) return false;
      return lead
        .split(/\s+/)
        .every(
          (w) =>
            /^(?:of|the|and|a|an|in|on|from|to|de|van)$/.test(
              w.toLowerCase(),
            ) || /^[A-Z][\p{Ll}à-ÿ'’-]+$/u.test(w),
        );
    };
    const reg = registry.find(
      (r) =>
        Math.abs(r.page - page) <= 2 &&
        (tkey === entityKey(r.name) ||
          (entityKey(r.name).startsWith(tkey) &&
            !tkey.startsWith(entityKey(r.name))) ||
          (!tkey.startsWith(entityKey(r.name)) &&
            tkey.includes(entityKey(r.name)) &&
            !titleLeadBefore(r.name))),
    );
    return reg ? reg.name : trimmed;
  };

  // Split social-row names: heading blocks whose text is scores plus a name
  // tail ("INT 18 (+4) … Lord Celeborn").
  const splitNames: {
    page: number;
    y: number;
    x: number;
    name: string;
    scores: Record<string, number>;
  }[] = [];
  for (const p of pages)
    for (const b of p.blocks)
      if (
        b.kind === "heading" &&
        b.size >= 12 &&
        new RegExp(INLINE_SCORES.source).test(b.text)
      ) {
        const tail = clean(
          b.text.replace(new RegExp(INLINE_SCORES.source, "g"), " "),
        );
        if (tail.length >= 3 && tail.length <= 60 && /^[A-Z]/.test(tail))
          splitNames.push({
            page: p.page,
            y: b.y,
            x: b.x,
            name: canonical(tail, p.page),
            scores: parseScores(b.text),
          });
      }

  const used = new Set<string>();
  const claim = (name: string, extra: string | null = null): boolean => {
    const keys = [entityKey(name), ...(extra ? [entityKey(extra)] : [])];
    if (keys.some((k) => k === "" || STOP.has(k))) return false;
    if (keys.some((k) => used.has(k) || !k)) return false;
    keys.forEach((k) => used.add(k));
    return true;
  };
  const headingAbove = (p: FlowPage, c: Candidate, minY: number): FlowBlock[] =>
    p.blocks
      .filter(
        (h) =>
          Math.abs(h.x - c.block.x) < 60 &&
          isNameHeading(h) &&
          h.y > minY &&
          !p.blocks.some(
            (s) =>
              isStatBlock(s) &&
              Math.abs(s.x - c.block.x) < 60 &&
              s.y < h.y &&
              s.y > minY,
          ),
      )
      .sort((a, b) => a.y - b.y);

  const resolveP1 = (c: Candidate): { name: string; source: string } | null => {
    // Standard: nearest heading above in the same column, same page, then
    // previous page (top-of-page blocks only).
    for (const [pg] of [[c.page, c.block.y] as const]) {
      const p = byPage.get(pg);
      if (!p) continue;
      for (const h of headingAbove(p, c, c.block.y)) {
        const raw = clean(h.text);
        if (isChapterLabel(raw, p) || /^[a-z]/.test(raw)) continue;
        const name = canonical(raw, pg);
        if (!name || tokens(name).length === 0 || STOP.has(name.toLowerCase()))
          continue;
        // A small body-sized name label is only trusted when the index
        // confirms the entity (page furniture never reaches the index).
        if (h.kind === "body" && h.size < 12) {
          const k = entityKey(name);
          if (!registry.some((r) => entityKey(r.name) === k)) continue;
        }
        if (!registry.some((r) => entityKey(r.name) === entityKey(name))) {
          const covering = [
            ...new Map(
              registry
                .filter(
                  (r) =>
                    r.page - 1 <= c.page &&
                    r.page2 + 1 >= c.page &&
                    !used.has(entityKey(r.name)),
                )
                .map((r) => [entityKey(r.name), r] as const),
            ).values(),
          ];
          // A spread shared by two named subjects ("The Lord and Lady of
          // Lórien" over both Galadriel's and Celeborn's blocks) leaves the
          // covering set ambiguous; the block's own text settles it.
          const self = norm(c.block.text);
          // A heading printed with the entity's full name ("Captain of
          // Mithlond") is never improved by a bare index item it contains
          // (the place "Mithlond"): a heading on this spread already
          // carries it.
          const spreadHeads = headingAbove(p, c, c.block.y).map((h) =>
            entityKey(canonical(clean(h.text), pg)),
          );
          const mentioned = covering.filter((r) => {
            const k = entityKey(r.name);
            return (
              k.length > 3 &&
              !spreadHeads.some(
                (hk) => hk && (" " + hk + " ").includes(" " + k + " "),
              ) &&
              self.includes(" " + k + " ")
            );
          });
          // Index often carries both "Celeborn" and "Lord Celeborn"; keep
          // the most complete mention.
          const fullest = mentioned.filter(
            (r) =>
              !mentioned.some(
                (q) =>
                  q !== r &&
                  entityKey(q.name).endsWith(" " + entityKey(r.name)),
              ),
          );
          const pick =
            fullest.length === 1
              ? fullest[0]
              : covering.length === 1
                ? covering[0]
                : undefined;
          if (pick && (fullest.length || h.size < 12)) {
            if (claim(pick.name)) return { name: pick.name, source: "index" };
          }
        }
        if (claim(name, raw)) return { name, source: "heading" };
      }
    }
    // Wrapped-column continuation, part 0: reading order runs the previous
    // page's LAST (right-hand) column into the next page's first column
    // (Elladan and Elrohir p. 43→44). Prefer that column over the same-x
    // column when the candidate enters at the top of the first column.
    if (
      c.block.x < 200 &&
      !blocks.some(
        (q) => q.page === c.page && q.block.x < 200 && q.block.y > c.block.y,
      )
    ) {
      const p = byPage.get(c.page - 1);
      if (p) {
        const inCol = (b: FlowBlock) => b.x >= 260;
        const foreign = (s: FlowBlock) =>
          blocks.some((q) => q.name && q.block === s);
        const hogs = p.blocks
          .filter(
            (h) =>
              isNameHeading(h) &&
              inCol(h) &&
              h.size >= 12 &&
              !p.blocks.some(
                (s) => isStatBlock(s) && inCol(s) && s.y < h.y && !foreign(s),
              ),
          )
          .sort((a, b) => a.y - b.y); // lowest heading first — nearest the column end
        for (const h of hogs) {
          const raw = clean(h.text);
          if (isChapterLabel(raw, p) || /^[a-z]/.test(raw)) continue;
          const name = canonical(raw, c.page - 1);
          if (!name || !claim(name, raw)) continue;
          if (name !== raw && !used.has(entityKey(name)))
            used.add(entityKey(name));
          return { name, source: "heading-wrap" };
        }
      }
    }
    // Wrapped-column continuation, part 1: a block at the top of a page is
    // labelled by the deepest same-column heading on the previous page whose
    // column runs unbroken to the page bottom (Morlhoss p. 64→65; Lady
    // Galadriel p. 58→59; Elladan and Elrohir p. 43→44).
    if (c.block.y >= 550) {
      const p = byPage.get(c.page - 1);
      if (p) {
        const inCol = (b: FlowBlock) => Math.abs(b.x - c.block.x) < 60;
        // A stat block already attributed to another entity (Celeborn's
        // social row drifting into the neighbouring column) does not
        // interrupt this column's flow.
        const foreign = (s: FlowBlock) =>
          blocks.some((q) => q.name && q.block === s);
        const hogs = p.blocks
          .filter(
            (h) =>
              isNameHeading(h) &&
              inCol(h) &&
              !p.blocks.some(
                (s) => isStatBlock(s) && inCol(s) && s.y < h.y && !foreign(s),
              ),
          )
          .sort((a, b) => a.y - b.y);
        for (const h of hogs) {
          const raw = clean(h.text);
          if (isChapterLabel(raw, p) || /^[a-z]/.test(raw)) continue;
          const name = canonical(raw, c.page - 1);
          if (!name || !claim(name, raw)) continue;
          if (name !== raw && !used.has(entityKey(name)))
            used.add(entityKey(name));
          return { name, source: "heading-wrap" };
        }
      }
    }
    // Wrapped-column continuation, part 2: block at the top of a page's
    // second column is labelled by a heading at the bottom of page N's
    // first column (Glorfindel spread, p. 44).
    if (c.block.x >= 260 && c.block.y >= 550) {
      const p = byPage.get(c.page);
      if (p)
        for (const h of [...p.blocks]
          .filter((h) => h.x < 200 && isNameHeading(h) && h.y < 300)
          .sort((a, b) => b.y - a.y)) {
          if (p.blocks.some((s) => isStatBlock(s) && s.x < 200 && s.y < h.y))
            continue;
          const raw = clean(h.text);
          if (isChapterLabel(raw, p) || /^[a-z]/.test(raw)) continue;
          const name = canonical(raw, c.page);
          if (claim(name, raw)) return { name, source: "heading-wrap" };
        }
    }
    // Spread heading: the name is printed on the art side of the spread and
    // the block sits in the facing column (same page or next page):
    // Zagruk p.66→67, Osklhûg p.125. Only headings whose own column carries
    // no stat block between it and the candidate (column-exclusive).
    for (const pg of [c.page, c.page - 1]) {
      const p = byPage.get(pg);
      if (!p) continue;
      const cands = p.blocks
        .filter(
          (h) =>
            isNameHeading(h) &&
            Math.abs(h.x - c.block.x) >= 60 &&
            Math.abs(h.y - c.block.y) < 500 &&
            !p.blocks.some(
              (s) =>
                isStatBlock(s) &&
                Math.abs(s.x - h.x) < 60 &&
                s.y > h.y - 5 &&
                (pg !== c.page || s.y < c.block.y),
            ),
        )
        .sort((a, b) => Math.abs(a.y - c.block.y) - Math.abs(b.y - c.block.y));
      for (const h of cands) {
        const raw = clean(h.text);
        if (isChapterLabel(raw, p) || /^[a-z]/.test(raw)) continue;
        const name = canonical(raw, pg);
        if (claim(name, raw)) return { name, source: "spread-heading" };
      }
    }
    return null;
  };

  const resolveP2 = (c: Candidate): { name: string; source: string } | null => {
    for (const s of splitNames)
      if (
        Math.abs(s.page - c.page) <= 1 &&
        Math.abs(s.x - c.block.x) < 60 &&
        s.y >= c.block.y
      ) {
        const name = canonical(s.name, s.page);
        if (claim(name, s.name)) return { name, source: "split-heading" };
      }
    return null;
  };

  const resolveLead = (
    c: Candidate,
  ): { name: string; source: string } | null => {
    // Window must clear the leading score tokens ("INT 18 (+4) WIS 18 (+4)
    // CHA 20 (+5) Lord Celeborn …" puts the name at word 11).
    const head = c.block.text.split(/\s+/).slice(0, 24).join(" ").toLowerCase();
    // A block that already has its own printed heading gets its name from
    // the heading pass; an index name merely MENTIONED in the block's first
    // words ("Argond was among the founders of Mithlond") must not steal it.
    const above = byPage.get(c.page);
    if (
      above &&
      headingAbove(above, c, c.block.y).some(
        (h) => !isChapterLabel(clean(h.text), above),
      )
    )
      return null;
    const rec = registry.find(
      (r) =>
        r.page - 1 <= c.page &&
        r.page2 + 1 >= c.page &&
        !used.has(entityKey(r.name)) &&
        entityKey(r.name).length > 2 &&
        head.includes(entityKey(r.name) + " "),
    );
    if (rec && claim(rec.name)) return { name: rec.name, source: "lead-name" };
    return null;
  };

  const resolveP3 = (c: Candidate): { name: string; source: string } | null => {
    const covering = registry.filter(
      (r) => r.page - 1 <= c.page && r.page2 + 1 >= c.page,
    );
    const free = [
      ...new Map(
        covering
          .filter((r) => !used.has(entityKey(r.name)))
          .map((r) => [entityKey(r.name), r] as const),
      ).values(),
    ];
    if (free.length === 1 && free[0]) {
      claim(free[0].name);
      return { name: free[0].name, source: "index" };
    }
    // Ambiguous covering set: the block text names its own subject.
    const self = norm(c.block.text);
    const mentioned = free.filter((r) => {
      const k = entityKey(r.name);
      return k.length > 3 && self.includes(" " + k + " ");
    });
    const fullest = mentioned.filter(
      (r) =>
        !mentioned.some(
          (q) => q !== r && entityKey(q.name).endsWith(" " + entityKey(r.name)),
        ),
    );
    if (fullest.length === 1 && fullest[0] && claim(fullest[0].name))
      return { name: fullest[0].name, source: "index-mention" };
    return null;
  };

  for (const pass of [resolveP2, resolveLead, resolveP1, resolveP1, resolveP3])
    for (const c of blocks)
      if (!c.name && (c.parsed ??= parseStatBlock(c.block.text))) {
        const r = pass(c);
        if (r) {
          c.name = r.name;
          c.nameSource = r.source;
        }
      }

  // P4: spread continuation — chain into a column-exclusive named host.
  for (const c of blocks.filter((x) => !x.name)) {
    const sameCol = blocks.filter(
      (x) =>
        x.name &&
        x.parsed &&
        Math.abs(x.block.x - c.block.x) < 60 &&
        Math.abs(x.page - c.page) <= 1,
    );
    const hosts = sameCol.filter(
      (x) =>
        !sameCol.some(
          (y) =>
            y !== x &&
            Math.abs(y.page - x.page) <= 1 &&
            !y.nameSource.startsWith("merged"),
        ),
    );
    hosts.sort((a, b) => Math.abs(a.page - c.page) - Math.abs(b.page - c.page));
    const host = hosts[0];
    const hp = host?.parsed;
    const cp = c.parsed;
    if (!host?.name || !hp || !cp || host.nameSource === "index") continue;
    for (const [k, v] of Object.entries(cp.scores)) hp.scores[k] ??= v;
    for (const [k, v] of Object.entries(cp.stats)) hp.stats[k] ??= v;
    hp.traits.push(...cp.traits);
    hp.actions.push(...cp.actions);
    hp.reactions.push(...cp.reactions);
    c.name = host.name;
    c.nameSource = "merged:" + host.name;
  }

  // Continuation fragments without their own stat lines — an "ACTIONS"
  // column printed beside the entry's stat block (Osklhûg p. 125) — attach
  // to the named entry their text spells out. A column already holding a
  // named entry's stat block belongs to that entry, not to a mention.
  for (const [pg, p] of byPage) {
    if (typeof pg === "string" && !Number.isFinite(Number(pg))) continue;
    for (const b of p.blocks) {
      if (isStatBlock(b) || isNameHeading(b) || b.text.length < 60) continue;
      const k = norm(b.text);
      const named = blocks.filter(
        (q) => q.name && !q.nameSource.startsWith("merged:"),
      );
      // P27.2: a biography paragraph mentions its subject by head-name only
      // ("Zagruk was born…" — never the full "Zagruk, the Voice From
      // Beyond"), so a full entity key never matches. Try the full key
      // first, then fall back to the head token (the distinguishing first
      // word). Multi-host ambiguity is resolved below by column ownership,
      // then by preferring an unambiguous full-key host.
      const fullHits = named.filter(
        (h) =>
          h.parsed &&
          (h.page as unknown as string) === (p.page as unknown as string) &&
          entityKey(h.name ?? "").length > 3 &&
          k.includes(" " + entityKey(h.name ?? "") + " "),
      );
      const headHits = named.filter((h) => {
        if (
          !h.parsed ||
          (h.page as unknown as string) !== (p.page as unknown as string)
        )
          return false;
        const head = tokens(h.name ?? "")[0] ?? "";
        return head.length > 3 && k.includes(" " + head + " ");
      });
      const hosts = fullHits.length === 1 ? fullHits : headHits;
      const eligible = hosts.filter(
        (h) =>
          !named.some(
            (q) =>
              q.name !== h.name &&
              Math.abs(
                (q.page as unknown as number) - (p.page as unknown as number),
              ) < 1 &&
              Math.abs(q.block.x - b.x) < 60,
          ),
      );
      const host = eligible[0];
      if (!host?.name || !host.parsed) continue;
      const frag = parseStatBlock(b.text);
      for (const [kk, v] of Object.entries(frag.scores))
        host.parsed.scores[kk] ??= v;
      for (const [kk, v] of Object.entries(frag.stats))
        host.parsed.stats[kk] ??= v;
      host.parsed.traits.push(...frag.traits);
      host.parsed.actions.push(...frag.actions);
      host.parsed.reactions.push(...frag.reactions);
      host.parsed.prose.push(...frag.prose);
    }
  }

  // Orphan split social rows (e.g. Lord Celeborn's INT/WIS/CHA line, whose
  // real block sits in the next column): inject scores into that entry.
  const orphans = splitNames.filter(
    (s) =>
      !blocks.some(
        (b) =>
          b.nameSource === "split-heading" &&
          b.name !== undefined &&
          entityKey(b.name) === entityKey(s.name),
      ),
  );

  const entries: ContentEntry[] = [];
  for (const c of blocks) {
    if (!c.name || !c.parsed || c.nameSource.startsWith("merged:")) continue;
    const norm0 = c.name.toLowerCase();
    const tags = ["adversary", "keepers-elven-rings"];
    if (PATRONS.some((p) => norm0.includes(p))) tags.push("patron");
    const parsed = c.parsed;
    // Narrow final column: CHA may land in the adjacent text block.
    if (parsed.scores.wis && !parsed.scores.cha && parsed.scores.str) {
      const cells = byPage.get(c.page)?.blocks.flatMap((b) => {
        if (b.x <= c.block.x || Math.abs(b.y - c.block.y) > 40) return [];
        const match = /\bCHA\s+(?:[^()\d]{0,100}?)?(\d+)\s*\([+−-]\d+\)/.exec(
          b.text,
        );
        return match ? [Number(match[1])] : [];
      });
      if (cells?.length === 1) parsed.scores.cha = cells[0]!;
    }
    for (const s of orphans)
      if (entityKey(s.name) === entityKey(c.name))
        for (const [k, v] of Object.entries(s.scores)) parsed.scores[k] ??= v;
    const warnings: Warning[] = [];
    if (Object.keys(parsed.scores).length < 3)
      warnings.push({
        code: "adversary.incomplete_scores",
        message: `Stat block on p.${c.page} x${Math.round(c.block.x)} yielded fewer than three ability scores.`,
        page: c.page,
      });
    // A single printed stat block can describe two named individuals with
    // per-person SKILLS rows ("(Elladan) … (Elrohir) …"). Split those into
    // one entry per person: shared physical/statistic block, individual
    // skills, and only that person's own distinctive features.
    const persons = pairedPersons(parsed, c.name);
    const variants: { name: string; parsed: Parsed }[] = persons
      ? persons.map((p) => ({
          name: p.name,
          parsed: {
            ...parsed,
            stats: {
              ...parsed.stats,
              skills: p.skills,
              ...(parsed.stats["distinctive_features"]
                ? { distinctive_features: p.features }
                : {}),
            },
          },
        }))
      : [{ name: c.name, parsed }];
    for (const v of variants) {
      entries.push({
        id: stableId(o.fingerprint, "adversary", v.name),
        kind: "adversary",
        name: v.name,
        body: v.parsed.prose.length
          ? v.parsed.prose.map((text) => ({
              type: "paragraph" as const,
              text,
            }))
          : [],
        scores: v.parsed.scores,
        stats: v.parsed.stats,
        traits: v.parsed.traits.map((t) => ({
          name: t.name,
          body: [{ type: "paragraph" as const, text: t.text }],
          ...(t.usage ? { usage: t.usage } : {}),
          warnings: [],
        })),
        attacks: v.parsed.actions.map((a) => ({
          name: a.name,
          body: [{ type: "paragraph" as const, text: a.text }],
          ...(a.usage ? { usage: a.usage } : {}),
        })),
        activities: [],
        reactions: v.parsed.reactions.map((a) => ({
          name: a.name,
          body: [{ type: "paragraph" as const, text: a.text }],
          ...(a.usage ? { usage: a.usage } : {}),
          warnings: [],
        })),
        tags,
        provenance: {
          book: {
            fingerprint: o.fingerprint,
            title: o.bookTitle,
            edition: o.edition,
          },
          pages: [{ start: c.page }],
          sectionPath: ["Adversaries and Allies", v.name],
        },
        warnings,
      } as unknown as ContentEntry);
    }
  }
  const dropped = blocks.filter(
    (c) => !c.name || c.nameSource.startsWith("merged:"),
  );
  if (dropped.length) {
    const w: Warning = {
      code: "adversary.not_found",
      message: `${dropped.length} stat block(s) could not be assigned a name and were dropped (p. ${dropped.map((d) => d.page).join(", ")}).`,
    };
    entries[entries.length - 1]?.warnings.push(w);
  }
  return entries;
}
/** @internal test seam */
export const __test = {
  indexRegistry,
  trimHeadingTail,
  isTrackedNoise,
  parseScores,
  parseStatBlock,
  parseItems,
  parseUsage,
  pairedPersons,
  proseSplit,
};
