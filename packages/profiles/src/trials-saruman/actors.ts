/**
 * P34 "Trials of Saruman" (LOTR5e) — adversary + Loremaster-character
 * stat-block profile. Adapted from the Ruins of Eriador parser (same book
 * family, same 8pt stat grammar, same social INT/WIS/CHA + OCCUPATION
 * blocks); layout deltas found in the P34 survey:
 * - The book prints ~20 combat blocks ("Adversary: X" / "Adversaries: X"
 *   subheads) and ~25 social Loremaster-character blocks ("Loremaster
 *   Character: X" subheads). Both use the size+type anchor.
 * - Stat text spills across columns at the SAME 8pt size as narrative
 *   prose (which prints at 8.5pt); the Beithir p.49 block splits mid-
 *   sentence right→left column, Nambar p.56 interleaves biography.
 * - Name headings print at sz13 (subhead/heading), section heads sz12,
 *   part kickers sz15.4, chapter titles sz24/37 — name band 11.9–14.01.
 * The chapter guard refuses any flow whose sz37 chapter headings do not
 * agree with the printed anchors (frozen book, layout-anchored guards are
 * the proven pattern).
 */
import { stableId } from "@tomeshare/core";
import type { ContentEntry, Warning } from "@tomeshare/schema";
import type { Flow, FlowBlock, FlowPage } from "../flow.js";
import type { AssembleOpts } from "../lotr-core/assemble.js";

// Type words print title-case in this book's plates ("Medium Undead",
// "Large giant"): the first letter must match either case. The SIZE word
// itself stays title-case-only — prose prints it lowercase.
const ANCHOR_TYPES =
  "[Hh]umanoid|[Bb]east|[Mm]onstrosity|[Uu]ndead|[Pp]lant|[Cc]onstruct|[Ss]warm|[Ff]iend|[Ff]ey|[Oo]oze|[Dd]ragon|[Ee]lemental|[Gg]iant";
/** NO leading word boundary: the p.34 anchor is glued into facing-column
 * prose ("…some underMedium humanoid (Man) water giant…"). */
const SIZE_TYPE = new RegExp(
  `(Tiny|Small|Medium|Large|Huge|Gargantuan)\\s+(?:${ANCHOR_TYPES})[a-z]*(?:\\s+of\\s+[A-Z][a-z]+\\s+[a-z]+)?(?:\\s*\\([^)]*\\))?`,
);
/** Two blocks delegate their numbers to the base book; captured verbatim. */
const DELEGATION =
  /Use the same stats as ([^.]*) found on page (\d+) of ([^.]*[.!])/;
/** This book's delegation variants print the target creature without a page
 * ("Toirlas has the same stats as a Southerner Champion"; "Urien has the
 * stats of a Southerner Champion"; "Dunrach himself is a Southerner
 * Champion (also found on page 149 of …)"). The full sentence is a
 * relationship note: it is removed from field parsing, and a trailing
 * "…his warriors are X" clause is folded into the link note. The page/book
 * is resolved at assembly from the book's own printed cross-references. */
const DELEGATION_TRIG =
  /(?:has the same stats as|has the stats of|himself is a|herself is a)/;
const DELEGATION_NAME =
  /(?:has the same stats as|has the stats of|himself is a|herself is a)\s+(?:an?\s+)?([A-Z][A-Za-z][A-Za-z'’ -]{2,40}?)(?=[,.(!?])/u;
const DELEGATION_CITE =
  /\((?:also found on )?page (\d+) of ([^)]+)\)|\(see ([^,)]+), page (\d+)\)/i;
const DELEGATION_WARRIORS = /warriors are ([A-Z][A-Za-z'’ -]{2,40})/u;
const ABILITY_HEADER = /STR\s+DEX\s+CON(?:\s+INT(?:\s+WIS(?:\s+CHA)?)?)?/;
const SCORE_CELL = /(\d+)\s*\(([+−-]\d+)\)/g;
const VALUE_RUN = /^((?:\s*\d+\s*\([+−-]\d+\))+\s*)/;
const INLINE_SCORES =
  /(?:^|\s)(?:STR|DEX|CON|INT|WIS|CHA)\s+\d+\s*\([+−-]\d+\)(?:\s+(?:STR|DEX|CON|INT|WIS|CHA)\s+\d+\s*\([+−-]\d+\))*/g;

/* ---- P34 stat-segment detection ----
 * This book fuses stat boxes and prose into shared flow blocks (8pt stat
 * text and 8.5pt adventure prose interleave inside ONE block wherever two
 * columns share a band: Nambar p.56, Redtooth p.66, the Black Uruks
 * p.70, Lightroot p.88) and runs stat text over its own boundaries at
 * mid-sentence (Beithir p.49, Watcher p.108, Hill-troll p.135). A block
 * is therefore never the unit of a stat box: a SEGMENT is. segmentsOf()
 * finds every point where stat text begins inside a block; the seed pass
 * builds stat boxes from segments, not blocks. */
/** Field labels printed at the head of a stat box (or of a column
 * continuation of one): the box may begin at any of them. */
const LABEL_START =
  /^(?:STR\s+DEX\s+CON|ARMOUR CLASS|HIT POINTS|SPEED|S(?: AVING)? THROWS|S ?SK?ILLS|TOOLS|DAMAGE |CONDITION |SENSES|LANGUAGES|CHALLENGE|OCCUPATION|DISTINCTIVE FEATURES)/;
/** A merged block ending the previous entry's box and starting the next
 * one mid-text ("…warriors. 16 (+3) 12 (+1) …", p.66): an anchor
 * preceded by a lowercase letter is a mid-block stat start. Anchors that
 * occur mid-SENTENCE (never verified in this book's prose) are handled
 * by the sentence-punctuation alternative. */
// The p.42 box names its own alias one line above the printed
// ("SNOW-TROLL" / "The Beast of Dunland"), so a caps-word tail before the
// anchor is also an opening — prose never prints a caps word glued to a
// title-case size word.
const MID_ANCHOR = /(?:[a-z][,.;:]\s*|[\p{Ll}]\s|[\p{Lu}][\p{Lu}'’.-]*\s)$/u;
type SegKind =
  "anchor" | "header" | "labels" | "values" | "inline" | "fragment";
type Seg = { text: string; kind: SegKind; at: number };

function segmentsOf(b: FlowBlock): Seg[] {
  if (b.kind === "heading" || b.kind === "subhead" || b.size > 9.5) return [];
  const t = b.text;
  const pts: { at: number; kind: SegKind }[] = [];
  const stRe = new RegExp(SIZE_TYPE.source, "g");
  let m: RegExpExecArray | null;
  while ((m = stRe.exec(t))) {
    if (m.index === 0 || MID_ANCHOR.test(t.slice(0, m.index)))
      pts.push({ at: m.index, kind: "anchor" });
  }
  const headerRe = new RegExp(ABILITY_HEADER.source, "g");
  while ((m = headerRe.exec(t))) pts.push({ at: m.index, kind: "header" });
  const lblRe = new RegExp(LABEL_START.source, "gm");
  while ((m = lblRe.exec(t))) pts.push({ at: m.index, kind: "labels" });
  const inlRe = new RegExp(INLINE_SCORES.source, "g");
  while ((m = inlRe.exec(t))) pts.push({ at: m.index, kind: "inline" });
  // A values continuation must have its score run at/near the block head:
  // a box's numbers embedded mid-prose (Nambar's box fused into Gildor's
  // biography, p.56) must NOT open a values seed at 0 over that prose.
  if (VALUE_RUN.test(t.slice(0, 120))) pts.push({ at: 0, kind: "values" });
  // Lowercase mid-sentence fragments of a stat box: only ever joined
  // inside an already-open box (never seeds on their own).
  if (/^[a-z]/.test(t.trim()) && !/^\d+\.\s/.test(t.trim()))
    pts.push({ at: 0, kind: "fragment" });
  pts.sort((a, b2) => a.at - b2.at || kindRank(a.kind) - kindRank(b2.kind));
  const out: Seg[] = [];
  let last = -1;
  for (const p of pts) {
    if (p.at <= last) continue;
    last = p.at;
    out.push({ text: t.slice(p.at), kind: p.kind, at: p.at });
  }
  return out;
}
const KIND_RANK: Record<SegKind, number> = {
  anchor: 0,
  header: 1,
  labels: 2,
  inline: 3,
  values: 4,
  fragment: 5,
};
function kindRank(k: SegKind): number {
  return KIND_RANK[k];
}
/** A segment that can open a stat box at the head of a block. */
const SEED_KIND = new Set<SegKind>(["anchor", "header", "labels", "values"]);
/** Feature headings may carry qualifier AND use-counter parens
 * ("HATRED (HOBBITS) (Recharges after a Short or Long Rest)."). */
const TRAIT_LEAD =
  /^([A-Z][A-Z'’][A-Z'’\-, ]{1,38}?)((?:\s*\([^)]*\))*)\s*[.:]\s+(?=\S)/;
/** Use counters printed inside feature heading parens: "(1/day)", "(3/day)",
 * "(1/scene)". Anything else in parens stays attached to the name. */
const USE_COUNTER =
  /^\s*\(\s*(\d+)\s*\/\s*(long rest|short rest|day|scene|dawn|rest)\s*\)$/i;
/** The book's refresh wordings: "(Recharges after a Long rest)" and
 * "(Recharges after a Short or Long Rest)" — the first named rest in the
 * printed line is the recovery period. */
const RECOVERY_LINE =
  /^\s*\(\s*recharges?\s+(?:after|when)\s+(?:an?\s+)?(long|short)(?:\s+or\s+(?:long|short))?\s*rest\.?\s*\)$/i;
const RECHARGE_LINE =
  /^\s*\(\s*recharge\s*(\d{1,2})?\s*(?:[–—-]\s*\d{1,2}\s*)?\.?\s*\)$/i;

/* Browser-safe env access: the browser bundle has no `process` global. */
function env(): Record<string, string | undefined> {
  try {
    return typeof process === "undefined" ? {} : (process.env ?? {});
  } catch {
    return {};
  }
}
export type Usage = {
  value: number;
  per: "day" | "scene" | "dawn" | "short" | "long" | "recharge";
  /** Printed recharge range minimum ("Recharge 5–6" → "5"). */
  formula?: string;
};
function parseUsage(paren: string): Usage | null {
  const m = USE_COUNTER.exec(paren);
  if (m) {
    const per = (
      /^(?:long|rest)$/i.test(m[2]!)
        ? "long"
        : /^short$/i.test(m[2]!)
          ? "short"
          : m[2]!.toLowerCase()
    ) as Usage["per"];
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
 * punctuation; anything else — even ALL-CAPS runs inside prose — stays
 * attached. Names may carry qualifier/use-counter parens before the period
 * ("HATRED (HOBBITS) (Recharges after a Short or Long Rest)."). */
// An item boundary is an ALL-CAPS name (with optional qualifier parens)
// followed by ". " — reachable from the start, after end-sentence
// punctuation, or (the run-in layout of this book, and mandatory when
// interleaved biography breaks the sentence before a heading, p.122)
// after any space — but NOT when the previous token is itself ALL-CAPS
// (that would cut multi-word names: "SPIDER CLIMB." -> "CLIMB."). Verified
// against the flow: every in-body match of this pattern in the book is a
// real trait/action/reaction heading (GANG TACTICS., MULTIATTACK.,
// PARRY., …) — no prose false positives.
const ITEM_SPLIT = new RegExp(
  `(?:(?<=^)|(?<=[.!?]['"\u201d]?\\s)|(?<=[-\\s])(?<![A-Z'’][A-Z'’\\-]*[-\\s]))(?=[A-Z][A-Z'’\\-][A-Z'’\\-, ]*?(?:(?:\\s*\\([^)]*\\))*)\\s*[.:]\\s)`,
  "g",
);

const BARE = (t: string): string => t.replace(/[^\p{L}\p{N}'’.-]/gu, "");
const isLowerTok = (t: string): boolean => /^\p{Ll}/u.test(BARE(t));
const isUpperTok = (t: string): boolean => /^\p{Lu}\p{Ll}/u.test(BARE(t));
const VALUE_MARK = /(?:\+\d|\d+d\d+|\bft\.?\b|\bm\b|\b(?:gp|sp|cp|xp)\b|%)/;

/** Split biography prose that interleaved with stat values (the Hynda
 * p.34 and Dolomedia p.122 blocks fuse the facing lore column into the
 * stat text). Same grammar as the Keepers profile: values are everything
 * that is not prose (proper-noun/skill/unit tokens); a prose run starts at
 * a lowercase token with no number/unit within two tokens, or at a
 * comma-less Capitalised word followed by two lowercase words. */
function proseSplit(seg: string): [string, string[]] {
  const toks = seg.split(/\s+/);
  const value: string[] = [];
  const prose: string[] = [];
  let run: string[] = [];
  let depth = 0;
  let phrase = false;
  let phraseFrom = 0;
  const flushRun = (): void => {
    if (run.length) prose.push(run.join(" "));
    run = [];
  };
  const isGrade = (i: number): boolean => {
    const t = toks[i] ?? "";
    if (VALUE_MARK.test(t)) return true;
    if (/^\+?\d[\d,.]*$/.test(t))
      return !(/^\d+\.$/.test(t) && /^\p{Lu}/u.test(BARE(toks[i + 1] ?? "")));
    return false;
  };
  const adjacent = (i: number): boolean =>
    [0, 1, 2].some((k) => isGrade(i + k));
  const CONNECTIVE =
    /^(?:until|before|after|since|while|though|although|whenever)$/;
  const STOPWORD =
    /^(?:the|a|an|this|that|of|in|on|to|with|and|was|were|is|are|his|her|he|she|they|it|for|at|by)$/;
  const SENT_START =
    /^(?:the|a|an|this|that|these|those|he|she|it|they|we|you|i|his|her|its|their|my|your|in|at|on|by|as|when|while|after|before|but|and|so|there|here|if|though|although|until|since|however)$/;
  const hasStopwordAhead = (i: number): boolean => {
    for (let k = i; k <= i + 3; k++)
      if (STOPWORD.test(BARE(toks[k] ?? ""))) return true;
    return false;
  };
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
    if (/^\d+\.$/.test(bare) && /^\p{Lu}/u.test(BARE(toks[i + 1] ?? "")))
      return true;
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
      return true;
    if (i === 0 && isUpperTok(toks[i] ?? "") && !SENT_START.test(bare))
      return false;
    const prevTok = toks[i - 1] ?? "";
    if (/[,:]$/.test(prevTok) && isUpperTok(prevTok) && !/,$/.test(bare))
      return false;
    if (/,$/.test(bare)) return false;
    // "Hungry One lurks." — two Capitalised tokens followed by a lowercase
    // word that ends a clause is prose, not a proper-noun value chain
    // ("Old Lore +1" keeps its chain because the third token is a grade).
    const third = toks[i + 2] ?? "";
    if (
      isUpperTok(toks[i] ?? "") &&
      isUpperTok(toks[i + 1] ?? "") &&
      /[\p{L}]/u.test(BARE(third)) &&
      (/[.!?,]$/.test(third) || STOPWORD.test(BARE(third)))
    )
      return true;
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
      phraseFrom = value.length;
      value.push(t);
      continue;
    }
    if (phrase) {
      // A name phrase ("Mistress of Hynda's House") continues only through
      // stopwords and Capitalised tokens; the first other word ends it and
      // is re-evaluated below as prose or value. A token carrying a comma
      // or semicolon ends it too — that punctuation separates the value
      // from the next clause ("Westron the Fisher-folk; they call…" is
      // prose, not a title). A phrase that dies with a dangling stopword
      // was never a title: retract it ("Westron the" -> "Westron").
      const pb = BARE(t);
      const nameTok =
        !/[,;]/.test(t) && (isUpperTok(t) || /^(?:of|the|and|a|an)$/.test(pb));
      if (nameTok && !/[.:!?"]/.test(t)) {
        value.push(t);
        continue;
      }
      while (
        value.length > phraseFrom &&
        STOPWORD.test(BARE(value[value.length - 1] ?? ""))
      )
        value.pop();
      phrase = false;
      // fall through: re-evaluate this token normally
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

/** ALL-CAPS stat labels; each cut ends the previous field. "S ?" tolerates
 * the book's letter-spacing artifact ("S KILLS", "S AVING THROWS"); TOOLS
 * is out-of-grammar in the base contract but printed throughout this book. */
const FIELD_LABELS: [string, string][] = [
  ["occupation", "OCCUPATION"],
  ["distinctive_features", "DISTINCTIVE FEATURES"],
  ["armour_class", "ARMOUR CLASS"],
  ["hit_points", "HIT POINTS"],
  ["speed", "SPEED"],
  ["saving_throws", "S ?(?:SA)?AVING THROWS"],
  ["skills", "S ?(?:SK?ILLS|KILLS)"],
  ["tools", "TOOLS"],
  ["damage_vulnerabilities", "DAMAGE VULNERABILITIES"],
  ["damage_resistances", "DAMAGE RESISTANCES"],
  ["damage_immunities", "DAMAGE IMMUNITIES"],
  ["condition_immunities", "CONDITION IMMUNITIES"],
  ["senses", "SENSES"],
  ["languages", "LANGUAGES"],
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

/** Letterspaced chapter/special-matter titles survive extraction as
 * tracking noise ("W ay l ayers"); names never look like this. */
export function isTrackedNoise(text: string): boolean {
  const toks = text.split(/\s+/).filter(Boolean);
  if (toks.length < 3) return false;
  return toks.filter((t) => t.length === 1).length / toks.length > 0.25;
}

/** Section chrome that prints at name size and must never own a block
 * ("Schemes and Trouble" recurs as an sz12 subhead on several pages). */
const CHROME = [
  /^s ?c ?h ?e ?m ?e ?s? and trouble$/,
  /^schemes? and trouble$/,
  /^contents$/,
  /^index$/,
  /^special matter$/,
];

function isNameHeading(b: FlowBlock, page: FlowPage): boolean {
  const raw = b.text.trim();
  if (
    (b.kind !== "heading" && b.kind !== "subhead") ||
    b.size < 11.9 ||
    b.size >= 14.01 ||
    raw.length < 3 ||
    raw.length > 70 ||
    /[.!?]$/.test(raw) ||
    raw.split(/\s+/).length > 8 ||
    isTrackedNoise(raw)
  )
    return false;
  // A lowercase-initial candidate is only ever a split-pair continuation
  // ("Dolomedia," + "the Monstrous Water Spider"); unconsumed ones are
  // dropped before matching (see the merge pass).
  if (CHROME.some((re) => re.test(norm(raw)))) return false;
  // A name that also appears ≥sz20 on the page is chapter display art
  // ("Weathertop", "Mount Gram"), not a stat-block person.
  const key = norm(raw).replace(/[^a-zà-ÿ ]/g, "");
  if (
    key.length > 3 &&
    page.blocks.some(
      (t) =>
        t.size >= 20 &&
        norm(t.text)
          .replace(/[^a-zà-ÿ ]/g, "")
          .includes(key),
    )
  )
    return false;
  return true;
}

/** True when text (re)starts mid a stat box: an anchor, a stat field
 * label, a run of ability values, or an attack/damage line. Used to keep
 * split fragments out of biographies and to qualify cross-boundary
 * continuations. Prose that merely MENTIONS stats never passes. */
const PROSE_STATISH = new RegExp(
  [
    SIZE_TYPE.source,
    "STR\\s+DEX\\s+CON",
    "(?:ARMOUR CLASS|HIT POINTS|SENSES|LANGUAGES|CHALLENGE|SAVING THROWS)\\s",
    "\\d+\\s*\\([+−-]\\d+\\)\\s+\\d+\\s*\\([+−-]\\d+\\)",
    "to hit, reach|Weapon Attack|Hit:\\s*\\d+ \\(\\d+d\\d+",
  ].join("|"),
);

type Item = { name: string; text: string; usage?: Usage };
type Parsed = {
  scores: Record<string, number>;
  stats: Record<string, string>;
  traits: Item[];
  actions: Item[];
  reactions: Item[];
  prose: string[];
  delegation: {
    name: string;
    page: string;
    book: string;
    warriors?: string;
  } | null;
};

const ABILITY_KEYS = ["str", "dex", "con", "int", "wis", "cha"];

/** A six-column score table that prints only five column headers has lost
 * one column entirely — Giant Spider p.122 prints "STR DEX CON INT WIS"
 * and its CHA cell surfaces alone inside the interleaved attack line
 * ("reach 5 ft., one 8 (−1) target"), while its "CHA" header glues onto
 * the next line ("CHA BITE."). Report the missing ability plus such
 * orphaned score cells (a value+modifier pair followed by lowercase
 * words — a real value row is always followed by a cell or an UPPERCASE
 * label). */
function orphanedScoreCells(
  text: string,
): { key: string; value: number; at: number; len: number }[] {
  const hdr = ABILITY_HEADER.exec(text);
  if (hdr?.index === undefined) return [];
  const present = new Set(
    hdr[0]
      .trim()
      .split(/\s+/)
      .map((k) => k.toLowerCase()),
  );
  const missing = ABILITY_KEYS.filter((k) => !present.has(k));
  if (missing.length !== 1) return [];
  const [only] = missing;
  if (!only) return [];
  const found: { key: string; value: number; at: number; len: number }[] = [];
  for (const m of text.matchAll(
    /(?:^|\s)(\d{1,3})\s*\(\s*[+−-]\d{1,2}\s*\)\s+(?=\p{Ll})/gu,
  )) {
    if (m.index! > hdr.index && m.index < hdr.index + hdr[0].length) continue;
    found.push({
      key: only,
      value: Number(m[1]),
      at: m.index!,
      len: m[0].length,
    });
  }
  return found;
}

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
    // prose can push it down the block: take the first run of at least
    // keys.length score cells.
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
  for (const o of orphanedScoreCells(text))
    if (scores[o.key] === undefined) scores[o.key] = o.value;
  return scores;
}

type Cut = { at: number; from: number; label: string | null };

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
  for (const o of orphanedScoreCells(text))
    cuts.push({ at: o.at + o.len, from: o.at, label: null });
  for (const [key, label] of FIELD_LABELS) {
    // Boundaries via lookbehind: a label can also be glued straight onto a
    // lowercase prose word with NO separator ("…the FisherOCCUPATION
    // Mistress of…") or onto a hyphen/space (de-interleave artifacts).
    const re = new RegExp(
      `(?:^|(?<=[\\s\\-])|(?<=\\p{Ll}))(?:${label})\\s+`,
      "gu",
    );
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)))
      if (m.index !== undefined)
        cuts.push({ at: m.index + m[0].length, from: m.index, label: key });
  }
  const chal = /(?:^|\s)CHALLENGE\s+\d+(?:\/\d+)?(?:\s*\([^)]*\))?/.exec(text);
  if (chal?.index !== undefined)
    cuts.push({
      at: chal.index + chal[0].length,
      from: chal.index + (/^\s/.test(chal[0]) ? 1 : 0),
      label: null, // CHALLENGE closes the previous field and opens traits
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

/** An ALL-CAPS feature heading glued behind sentence-detached debris
 * (column de-interleave residue) is detached so ITEM_SPLIT can fire. */
function detachBuriedHeadings(text: string): string {
  return text.replace(
    /(?<=[.!?])\s+(?:(?:\p{Ll}[a-z'-]*|[-–—])\s+){0,3}(?=[A-Z][A-Z'’][A-Z'’\- ]{2,}[.:]\s)/gu,
    ". ",
  );
}

/** Printed use-counter parens occasionally break the "NAME (paren)."
 * grammar in this book in exactly two ways, both verified against the
 * flow (p.64 Beast of Angmar HIDEOUS TOUGHNESS; p.94 Alis SONG OF
 * TRIUMPH): the period lands BEFORE the paren, or the closing paren has
 * no period at all and the sentence runs on. Normalize both into the
 * canonical "NAME (paren)." so ITEM_SPLIT/TRAIT_LEAD see one grammar.
 * Anchored on the printed "Recharge…" word — no other parens in stat
 * regions carry use counters in this book. */
function normalizeUsageParens(text: string): string {
  return text
    .replace(
      /([A-Z][A-Z'’][A-Z'’\-, ]{1,38})\.\s+(\(\s*(?:Recharg|recharg)[^)]*\))\.?/g,
      "$1 $2.",
    )
    .replace(/(\(\s*(?:Recharg|recharg)[^)]*\))\s+(?=[A-Z][a-z])/g, "$1. ");
}

/** A value run cut apart by an interleaved prose fragment (Dolomedia
 * p.122: "taking 9 by her prudence in threading the path of Men. (2d8)
 * poison damage"): a digit, a lowercase-started fragment ending in a
 * period, then a dice paren. Detach the fragment into prose; keep the
 * numeric value contiguous. */
function detachValueFragments(items: Item[], prose: string[]): void {
  for (const it of items)
    it.text = it.text.replace(
      /(\s\d+(?:\s*\(\d+d\d+\))?)\s+([\p{Ll}][^()!?]*?\p{Lu}[^\s.]*\.)\s+(?=\(\d+d\d+\s*\))/gu,
      (_m, num: string, frag: string) => {
        prose.push(frag.trim());
        return num + " ";
      },
    );
}

function parseItems(text: string): Item[] {
  const out: Item[] = [];
  for (const part of detachBuriedHeadings(text).split(ITEM_SPLIT)) {
    const lead = part.trim();
    if (!lead) continue;
    const m = TRAIT_LEAD.exec(lead);
    if (m?.[1] && m.index !== undefined) {
      // A heading may print a qualifier paren and a use-counter paren
      // ("HATRED (HOBBITS) (Recharges after a Short or Long Rest)."): the
      // usage paren becomes structured usage; qualifier parens stay in the
      // printed name.
      const parens = (m[2] ?? "").match(/\([^)]*\)/g) ?? [];
      let usage: Usage | undefined;
      const kept: string[] = [];
      for (const p of parens) {
        const u = parseUsage(p);
        if (u && !usage) usage = u;
        else kept.push(p);
      }
      const name = clean(`${m[1]}${kept.length ? " " + kept.join(" ") : ""}`);
      const item: Item = { name, text: lead.slice(m[0].length).trim() };
      if (usage) item.usage = usage;
      out.push(item);
    } else {
      const last = out[out.length - 1];
      if (last) last.text += " " + lead;
    }
  }
  return out;
}

/** Delegation sentence → structured delegation. Extracts from the printed
 * sentence around the trigger without removing it (the text is adventure-
 * readable prose, unlike the Eriador-form "Use the same stats…" which is
 * a pure field instruction). */
function extractDelegation(text: string): Parsed["delegation"] {
  const tm = DELEGATION_TRIG.exec(text);
  if (!tm) return null;
  const nm = DELEGATION_NAME.exec(text);
  if (!nm?.[1]) return null;
  let s = 0;
  for (let k = tm.index; k-- > 0;)
    if (/[.!?]/.test(text[k]!)) {
      s = k + 1;
      break;
    }
  let e = text.length;
  const stop = /[.!?]/.exec(text.slice(tm.index));
  if (stop) e = tm.index + stop.index + 1;
  const sentence = text.slice(s, e);
  const cite = DELEGATION_CITE.exec(sentence);
  const warriors = DELEGATION_WARRIORS.exec(sentence);
  return {
    name: clean(nm[1]),
    page: cite?.[1] ?? cite?.[4] ?? "",
    book: clean(cite?.[2] ?? cite?.[3] ?? ""),
    ...(warriors?.[1] ? { warriors: clean(warriors[1]) } : {}),
  };
}

function parseStatBlock(raw: string, pairedCompanion = false): Parsed {
  // p.117 column glue: a stray leading "CHA" label from the previous
  // column's ability row is not part of this block.
  let text = raw.replace(
    /^(?:CHA|WIS|INT)\s+(?=(?:Tiny|Small|Medium|Large|Huge|Gargantuan)\s)/,
    "",
  );
  text = normalizeUsageParens(text);
  const out: Parsed = {
    scores: parseScores(text),
    stats: {},
    traits: [],
    actions: [],
    reactions: [],
    prose: [],
    delegation: null,
  };
  // The size+type line doubles as the creature_type the mapper needs to
  // set the native size (a missing creature_type silently defaults Medium).
  const ct = /^ACTIONS\b/.test(text) ? null : SIZE_TYPE.exec(text);
  if (ct?.[0]) out.stats["creature_type"] = ct[0].replace(/\s+/g, " ").trim();
  const d = DELEGATION.exec(text);
  if (d?.[1] && d[2] && d[3]) {
    out.delegation = {
      name: clean(d[1]),
      page: d[2],
      book: clean(d[3]).replace(/[.!]$/, ""),
    };
    // The printed delegation sentence is a relationship note, not a
    // distinctive-feature value: remove it before field segmentation.
    text = text.replace(d[0], " ");
  }

  let challenge: RegExpExecArray | null;
  {
    const chRe = /(?:^|\s)CHALLENGE\s+(\d+(?:\/\d+)?(?:\s*\([^)]*\))?)/g;
    challenge = null;
    if (pairedCompanion) {
      // Paired-box companion: the facing box's CHALLENGE row interleaves
      // before its own — take the last, which belongs to this box.
      let last: RegExpExecArray | null;
      while ((last = chRe.exec(text))) challenge = last;
    } else challenge = chRe.exec(text);
  }
  if (challenge?.[1]) {
    const raw = challenge[1].replace(/\s+/g, " ").trim();
    out.stats["challenge"] = raw;
    const cr = /^(\d+(?:\/\d+)?)/.exec(raw);
    if (cr) out.stats["challenge_rating"] = cr[1]!;
    const pb = /proficiency bonus\s*\+(\d+)/i.exec(raw);
    if (pb) out.stats["proficiency_bonus"] = pb[1]!;
  }
  // OCCUPATION / DISTINCTIVE FEATURES are bio fields, not features. When a
  // segment opens on one with no active field label, TRAIT_LEAD parses it
  // as an item (Finir, Gambold); route those back into stats so the mapper
  // renders them in the biography instead of the trait list.
  const pushTraitItems = (items: Item[]) => {
    for (const it of items) {
      const nm = it.name.trim().toUpperCase();
      const key =
        nm === "OCCUPATION"
          ? "occupation"
          : nm === "DISTINCTIVE FEATURES"
            ? "distinctive_features"
            : null;
      if (!key) {
        out.traits.push(it);
        continue;
      }
      const text = it.text.replace(/\s+/g, " ").trim();
      if (text)
        out.stats[key] = out.stats[key] ? `${out.stats[key]} ${text}` : text;
    }
  };
  let prev = 0;
  let current: string | null = null;
  const flush = (rawSeg: string) => {
    const seg = rawSeg
      .replace(/\u2019/g, "'")
      .replace(/\s+/g, " ")
      .trim();
    if (!seg) return;
    // A bare score cell (the p.117 orphan "18 (+4)") is neither a value
    // nor prose — drop it.
    if (/^(?:\d+\s*\([+−-]\d+\)\s*)+$/.test(seg)) return;
    if (!current) {
      if (TRAIT_LEAD.test(seg)) pushTraitItems(parseItems(seg));
      else {
        // A positional-trait region fused with the facing column's prose
        // ("…spawned CHALLENGE 1 (…) from the belly of … SPIDER CLIMB. …")
        // still contains parseable items after its prose lead-in; take the
        // items, drop the fused lead (the same lore is printed in full in
        // its own column).
        const items = parseItems(seg);
        if (items.length) pushTraitItems(items);
        else out.prose.push(seg);
      }
      return;
    }
    if (ITEM_BUCKET.has(current)) {
      const items = parseItems(seg);
      if (current === "traits") pushTraitItems(items);
      else (out[current as "actions" | "reactions"] as Item[]).push(...items);
    } else {
      const [value, tails] =
        /_(?:immunities|resistances)$/.test(current) ||
        /^understands /.test(seg)
          ? ([seg, []] as [string, string[]])
          : proseSplit(seg);
      if (value)
        if (pairedCompanion)
          // Paired-box companion: both boxes' rows interleave, each
          // box's own value printing last in the reading order.
          out.stats[current] = value;
        else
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
  // — trim it unless it terminates a unit/abbrev.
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
  // A lost score-column header glues onto the next line's first word
  // ("CHA BITE." = the CHA header cell printed at the row's end); the
  // ability prefix is glue only in that case — an ability genuinely
  // printed in an item title (Randur's "CHA ELVEN-SKILL", p.81, block
  // with all six headers intact) survives.
  for (const key of new Set(orphanedScoreCells(text).map((o) => o.key))) {
    const glue = key.toUpperCase() + " ";
    for (const list of [out.traits, out.actions, out.reactions])
      for (const it of list)
        if (it.name.startsWith(glue))
          it.name = it.name.slice(glue.length).trim();
  }
  detachValueFragments(
    [...out.traits, ...out.actions, ...out.reactions],
    out.prose,
  );
  // A section header split by the page/column edge glues its first word
  // onto the tail of the last item ("…against the attacker. LEGENDARY" —
  // the rest of "LEGENDARY ACTIONS" fell off the bottom of p.144). The
  // full header prints elsewhere in the same box, so the fragment is orphan.
  for (const list of [out.traits, out.actions, out.reactions])
    for (const it of list) {
      const m = /\s+([A-Z][A-Z'’ ]{2,25})\s*$/.exec(it.text);
      if (
        m &&
        ["LEGENDARY", "ACTIONS", "REACTIONS", "APPENDIX"].includes(
          m[1]!.trim(),
        ) &&
        new RegExp("\\b" + m[1]!.trim() + "\\s+[A-Z][A-Z'’ ]{2,25}\\b").test(
          text,
        )
      )
        it.text = it.text.slice(0, m.index).trim();
    }
  return out;
}

/** Attack lines ("… +5 to hit … Hit: 7 (1d8 + 3) slashing damage") are
 * attacks with toHit/damage; Multiattack and the book's other non-attack
 * actions (YELL OF TRIUMPH, DEFIANCE-like actions) are activities. */
const ATTACK_TEXT = /Weapon Attack|\+[−\d][\d]*\s*to hit/i;
function classifyActions(actions: Item[]): {
  attacks: Item[];
  activities: Item[];
} {
  const attacks: Item[] = [];
  const activities: Item[] = [];
  for (const a of actions)
    (ATTACK_TEXT.test(a.text) ? attacks : activities).push(a);
  return { attacks, activities };
}

type Heading = {
  gi: number;
  page: number;
  bi: number;
  col: number;
  x: number;
  y: number;
  name: string;
  takenBy: number | null;
  consumed: boolean;
};
type Seed = {
  sid: number;
  gi: number;
  page: number;
  bi: number;
  col: number;
  block: FlowBlock;
  parsed?: Parsed;
  heading: Heading | null;
  /** Text pieces of the stat box in reading order (segment-aware). */
  parts: string[];
  /** Blocks whose FULL text was absorbed (kept for the CHA-recovery and
   * floating-value passes, which key on blocks). */
  extraBlocks: FlowBlock[];
  bioBlocks: FlowBlock[];
  /** Synthesized flavor box: no stat fields exist to be missing. */
  descriptive?: boolean;
  /** The seed begins at a size/type anchor inside a fused block. */
  anchorOpened?: boolean;
  /** Smallest block body size carrying this box's own segments — the
   * printed box body. Adjacent sidebars print larger (9pt). */
  boxSize?: number;
  /** Prefix text of the seed's own block before the box starts. */
  ownBio: string | null;
  /** Paired-box companion: the printed inner box title names the entry,
   * not the section heading the fused box claimed. */
  nameOverride?: string;
  /** Set on the companion seed of a paired two-column box (p.70). */
  companionOf?: Seed;
};

export function actors(
  input: Flow | FlowPage[],
  o: AssembleOpts,
): ContentEntry[] {
  const pages = Array.isArray(input) ? input : input.flow;
  const giOf = new Map<FlowBlock, number>();
  let gi = 0;
  for (const p of pages)
    for (const b of p.blocks) {
      giOf.set(b, gi);
      gi++;
    }
  const byPage = new Map<number, FlowPage>();
  for (const p of pages) byPage.set(Number(p.page), p);

  // ---- name headings (with split-pair merge) ----
  const headings: Heading[] = [];
  for (const p of pages) {
    const pageBlocks: Heading[] = [];
    for (let bi = 0; bi < p.blocks.length; bi++) {
      const b = p.blocks[bi]!;
      if (!isNameHeading(b, p)) continue;
      pageBlocks.push({
        gi: giOf.get(b)!,
        page: Number(p.page),
        bi,
        col: b.col,
        x: b.x,
        y: b.y,
        name: clean(b.text),
        takenBy: null,
        consumed: false,
      });
    }
    for (let i = 0; i < pageBlocks.length; i++) {
      const h = pageBlocks[i]!;
      const next = pageBlocks[i + 1];
      // Split-pair: a heading line ending with "," wraps into the next
      // heading block of the same column ("Hugh Blackbriar,"+"…").
      if (
        next &&
        /,$/.test(h.name) &&
        !/,$/.test(next.name) &&
        next.col === h.col &&
        next.y < h.y && // the wrap line prints BELOW the comma line (y is up)
        h.y - next.y < 90
      ) {
        h.name = clean(`${h.name} ${next.name}`);
        next.consumed = true;
        i++;
      }
    }
    for (const h of pageBlocks)
      if (!h.consumed && !/^[a-z]/.test(h.name)) headings.push(h);
  }
  const claim = (h: Heading, sid: number): boolean => {
    const key = entityKey(h.name);
    if (!key) return false;
    if (
      headings.some(
        (q) =>
          q.name !== h.name && entityKey(q.name) === key && q.takenBy !== null,
      )
    )
      return false;
    if (h.takenBy !== null) return false;
    h.takenBy = sid;
    return true;
  };

  // ---- stat segments & box openings ----
  const pageOf = new Map<FlowBlock, FlowPage>();
  for (const p0 of pages) for (const b of p0.blocks) pageOf.set(b, p0);
  const segsOf = new Map<number, Seg[]>();
  const contOf = new Map<number, string>();
  const seedByGi = new Map<number, Seed>();
  const seeds: Seed[] = [];
  for (const p of pages) {
    let open: Seed | null = null;
    for (let bi = 0; bi < p.blocks.length; bi++) {
      const b = p.blocks[bi]!;
      if (b.kind === "heading" || b.kind === "subhead") {
        open = null;
        continue;
      }
      const segs = segmentsOf(b);
      if (!segs.length) {
        open = null;
        continue;
      }
      segsOf.set(giOf.get(b)!, segs);
      for (const g of segGroup(segs)) {
        if (!open) {
          if (!SEED_KIND.has(g.kind)) {
            // A lone prose fragment with no open box is adventure text —
            // UNLESS it resumes a box on this page whose own column was
            // interrupted (a sidebar printed under it, Saruman p.144):
            // then it is the stat column flowing into the next column,
            // which keeps the box body size and whose box text stopped
            // mid-sentence.
            let resumed: Seed | undefined;
            // The block itself must read as a continuation: it starts
            // mid-sentence (lowercase / connective), while adventure
            // prose at the top of a column starts a fresh sentence.
            const midSentence = /^[a-z,;)\u2019”]/.test(g.text.trim());
            if (g.kind === "fragment" && (b.size ?? 9) <= 8.2 && midSentence) {
              const tail = (sq: Seed) =>
                sq.parts.length
                  ? String(sq.parts[sq.parts.length - 1]).trim()
                  : "";
              resumed = seeds
                .filter(
                  (sq) =>
                    sq.page === Number(p.page) &&
                    !sq.descriptive &&
                    sq.boxSize != null &&
                    sq.boxSize === b.size &&
                    (sq.block.col ?? 0) !== (b.col ?? 0) &&
                    (tail(sq) === "" ||
                      !/[.!?\u201d\u2019…]\s*["”’]?\s*$/.test(tail(sq)) ||
                      midSentence),
                )
                .sort((a, c) => a.gi - c.gi)
                .pop();
            }
            if (!resumed) continue;
            resumed.parts.push(g.text);
            resumed.extraBlocks.push(b);
            contOf.set(giOf.get(b)!, g.text);
            continue;
          }
          // Prose printed before a mid-block box may be a biography for a
          // heading above it (Gildor's biography, p.56, before Nambar's
          // stat box). Surface it as a descriptive seed; claim passes
          // decide whether a heading owns it.
          if (g.at > 0 && g.kind === "anchor") {
            const prefix = b.text.slice(0, g.at);
            if (
              prefix.length >= 150 &&
              !SIZE_TYPE.test(prefix) &&
              !ABILITY_HEADER.test(prefix) &&
              !LABEL_START.test(prefix)
            ) {
              const ps = openSeed(b, bi, {
                text: prefix,
                kind: "fragment",
                at: 0,
              });
              if (ps) ps.descriptive = true;
            }
          }
          open = openSeed(b, bi, g);
          if (open && g.at > 0 && g.kind === "anchor") open.anchorOpened = true;
          continue;
        }
        const midAnchor = g.at > 0 && g.kind === "anchor";
        if (midAnchor) {
          const ns = openSeed(b, bi, g);
          if (ns) open = ns;
          else open.parts.push(g.text);
        } else if (
          !headings.some((h) => h.gi === giOf.get(b)) &&
          (b.size ?? 0) < 8.9
        ) {
          // Heading-less continuation of the open box: label runs, score
          // cells, interleaved prose columns (Kinir p.116 alternates
          // one-line stat lines with adventure text inside the box).
          // A bare prose FRAGMENT is different: printed below a box it is
          // usually the adventure text resuming (Gorgol p.111), and beside
          // it the parallel column's narrative (Baugrim p.70). Accept it
          // only when the box provably continues: same-column text with
          // more stat segments behind it (interleave), or a parallel-column
          // block right after the box's own text stopped mid-sentence
          // (a stat column flowing across the gutter, Ringwraith p.139).
          if (g.kind === "fragment") {
            const sameCol = (open.block.col ?? 0) === (b.col ?? 0);
            let accept: boolean;
            if (sameCol) {
              accept = false;
              for (let bj = bi + 1; bj < p.blocks.length; bj++) {
                const b2 = p.blocks[bj]!;
                if ((b2.col ?? 0) !== (b.col ?? 0)) continue;
                if (headings.some((h) => h.gi === giOf.get(b2))) break;
                const s2 = segmentsOf(b2);
                if (s2.some((gg) => gg.kind !== "fragment")) {
                  accept = true;
                  break;
                }
                if (s2.length === 0) break;
              }
            } else {
              // A stat column flowing into the next column keeps the box
              // body size (8pt); adventure prose is 8.5/9.
              accept =
                (b.size ?? 0) === (open.boxSize ?? open.block.size) &&
                (b.size ?? 0) <= 8.2;
            }
            if (!accept) continue;
          }
          if (g.kind !== "fragment")
            open.boxSize = Math.min(open.boxSize ?? b.size ?? 0, b.size ?? 0);
          open.parts.push(g.text);
          open.extraBlocks.push(b);
          contOf.set(giOf.get(b)!, g.text);
        } else {
          const ns = openSeed(b, bi, g);
          if (ns) open = ns;
          else open.parts.push(g.text);
        }
      }
    }
  }
  function openSeed(b: FlowBlock, bi: number, g: Seg): Seed | null {
    const gi = giOf.get(b)!;
    if (seedByGi.has(gi) && g.at === 0) return null; // the at-0 opening owns this block
    // A mid-block anchor opens a SECOND seed on the same block: the
    // columns are fused (Nambar p.56 opens at char 1625 of Gildor's
    // block; Baugrim p.70 inside his Black Uruks box).
    const s: Seed = {
      sid: seeds.length,
      gi,
      page: Number(pageOf.get(b)!.page),
      bi,
      col: b.col,
      block: b,
      heading: null,
      parts: [g.text],
      extraBlocks: [],
      bioBlocks: [],
      ownBio: null,
      boxSize: b.size,
    };
    if (!seedByGi.has(gi)) seedByGi.set(gi, s); // block-owner = first opener
    seeds.push(s);
    return s;
  }
  /** Group a block's cut points into the box openings it contains: at most
   * one opening at position 0 (highest-ranked kind wins) plus every
   * anchor-grade opening strictly inside the text. */
  function segGroup(segs: Seg[]): Seg[] {
    const at0 = segs.filter((s) => s.at === 0 && SEED_KIND.has(s.kind));
    const out: Seg[] = at0.length
      ? [at0.sort((a, b) => kindRank(a.kind) - kindRank(b.kind))[0]!]
      : [];
    if (!at0.length) {
      // An anchor slice already covers everything printed after it — a
      // second seed from the same block would duplicate it (Nambar p.56).
      const firstAnchor = segs.find(
        (s) => s.at > 0 && s.kind === "anchor" && s.kind === "anchor",
      );
      if (firstAnchor) out.push(firstAnchor);
      else
        for (const s of segs)
          if (s.at > 0 && SEED_KIND.has(s.kind) && s.kind !== "values")
            out.push(s);
    }
    if (!out.length) {
      const frag = segs.find((s) => s.kind === "fragment");
      if (frag) out.push(frag);
    }
    return out;
  }
  seeds.sort((a, b) => a.gi - b.gi);

  const headingAbove = (s: Seed): Heading | null => {
    const p = byPage.get(s.page);
    if (!p) return null;
    const above = headings
      .filter(
        (h) =>
          h.page === s.page &&
          h.col === s.col &&
          h.y > s.block.y &&
          // a candidate with another name heading between it and the anchor
          // is not the anchor's owner — the nearer heading is
          !headings.some(
            (h2) =>
              h2 !== h &&
              !h2.consumed &&
              h2.page === s.page &&
              h2.col === s.col &&
              h2.y > s.block.y &&
              h2.y < h.y,
          ) &&
          !seeds.some(
            (q) =>
              q.gi !== s.gi &&
              q.page === s.page &&
              q.col === s.col &&
              q.block.y < h.y &&
              q.block.y > s.block.y,
          ),
      )
      .sort((a, b) => a.y - b.y); // nearest above first
    for (const h of above) if (claim(h, s.sid)) return h;
    return null;
  };

  const backScan = (
    s: Seed,
    fromPage: number,
    startGi: number,
  ): Heading | null => {
    const found = headings
      .filter((h) => h.page === fromPage && h.gi < startGi && h.gi >= 0)
      .sort((a, b) => b.gi - a.gi); // nearest behind first in reading order
    for (const h of found) if (claim(h, s.sid)) return h;
    return null;
  };

  /** A box whose only opening is a bare prose fragment carries no printed
   * stat content; it must not squat on a name heading a real box further
   * down the page still wants (Edlenneth p.20, Toirlas p.39). */
  const weakBox = (s: Seed): boolean => {
    const t = s.parts.join(" ");
    if (/STR\s+DEX\s+CON|OCCUPATION|DISTINCTIVE FEATURES/.test(t)) return false;
    return !SIZE_TYPE.test(t) && !INLINE_SCORES_TEST.test(t);
  };
  const INLINE_SCORES_TEST = new RegExp(INLINE_SCORES.source);
  // P1 same-column above; P2 same-page backward; P3 previous-page
  // backward; P4 same-column forward (interleaved headings). Strong boxes
  // (real stat content) claim first, so weak fragment-openings can never
  // steal a heading.
  const claimPass = (fn: (s: Seed) => Heading | null, weak: boolean) => {
    for (const s of seeds) {
      // A mid-block anchor is never owned by a heading printed ABOVE its
      // block (Nambar p.56: the heading above is Gildor's, the owner's
      // heading prints below); descriptive prefixes only take the
      // geometrically-overlapped heading (headingAbove pass).
      if (s.anchorOpened || (s.descriptive && fn !== headingAbove)) continue;
      if (s.heading) continue;
      if (weakBox(s) !== weak) continue;
      s.heading = fn(s);
    }
  };
  claimPass(headingAbove, false);
  claimPass(backScanSelf, false);
  function backScanSelf(s: Seed): Heading | null {
    return backScan(s, s.page, s.gi);
  }
  const weakPass = () => {
    claimPass(headingAbove, true);
    claimPass(backScanSelf, true);
  };
  // Heading-driven forward claim: a name heading that no box claimed
  // takes the nearest UNBOUND stat box printed after it on the same page
  // (Dunrach p.31/39, Toirlas p.39, Nambar p.56, Redtooth p.66,
  // Baugrim p.70, Urien p.85, Lightroot p.88, Kinir p.116, Minon p.81,
  // Ringwraith p.139 — every one of these boxes prints below its heading,
  // but the anchor/label the box opens at is too far from the heading for
  // same-column matching, or a weak fragment-opening squatted first).
  const headingDriven = () => {
    for (const h of headings) {
      if (h.takenBy !== null || h.consumed) continue;
      const cands = seeds
        .filter((q) => !q.heading && q.gi > h.gi && q.page === h.page)
        .sort((a, b) => a.gi - b.gi);
      for (const q of cands) {
        const t = q.parts.join(" ");
        const social = /OCCUPATION|DISTINCTIVE FEATURES/.test(t);
        const combat = SIZE_TYPE.test(t) || /STR\s+DEX\s+CON/.test(t);
        // Pure-biography seeds (Gildor p.56) carry no stat grammar but
        // are real named entries; they may only take the heading nearest
        // above them, which is what cands order guarantees.
        if (!(social || combat || q.descriptive)) continue;
        if (claim(h, q.sid)) q.heading = h;
        break;
      }
    }
  };
  for (const s of seeds)
    if (!s.heading) {
      const prev = byPage.get(s.page - 1);
      if (prev) {
        const lastGi = giOf.get(prev.blocks[prev.blocks.length - 1]!) ?? s.gi;
        s.heading = backScan(s, s.page - 1, lastGi + 1);
      }
    }
  for (const s of seeds) {
    if (s.heading || s.descriptive) continue; // prefixes belong above
    const p = byPage.get(s.page);
    if (!p) continue;
    const below = headings
      .filter(
        (h) =>
          h.page === s.page &&
          (h.col === s.col || !!s.anchorOpened) &&
          h.bi > s.bi &&
          !seedByGi.has(h.gi) &&
          (!s.anchorOpened ||
            !headings.some(
              (h2) =>
                h2 !== h && h2.page === s.page && h2.bi > s.bi && h2.bi < h.bi,
            )),
      )
      .sort((a, b) => a.bi - b.bi);
    if (env().P34_DEBUG && s.page === 56)
      console.log(
        "BELOW-LOOP seed",
        s.sid,
        "bi",
        s.bi,
        "anchor",
        !!s.anchorOpened,
        "desc",
        !!s.descriptive,
        "cands",
        JSON.stringify(below.map((h) => [h.bi, h.name, h.takenBy])),
      );
    for (const h of below)
      if (claim(h, s.sid)) {
        s.heading = h;
        break;
      }
  }

  headingDriven();
  weakPass(); // weak fragment-openings claim only headings no real box wanted

  // ---- delegation-only NPC boxes (Dunrach p.31, Urien Blackthorn p.85) ----
  // Named NPCs with a full descriptive box but no printed stat fields: the
  // book states what to run them as inside the prose ("Dunrach himself is a
  // Southerner Champion (also found on page 149 of …)", "Urien has the
  // stats of a Southerner Champion."). No stat box exists to claim them,
  // so synthesize the entry from the description blocks under the heading.
  for (const h of env().P34_NO_DELEG ? [] : headings) {
    if (h.takenBy !== null || h.consumed || h.name.length < 3) continue;
    const p = byPage.get(h.page);
    if (!p) continue;
    const first = h.name.split(/[,\s]/)[0]!;
    const parts: string[] = [];
    let bFirst = -1;
    let descriptive = false;
    for (let bi = h.bi + 1; bi < p.blocks.length; bi++) {
      const b = p.blocks[bi]!;
      if (b.text.trim().length < 40) continue; // map numbers, page furniture
      if (b.kind === "heading" || b.kind === "subhead") break;
      if (seedByGi.has(giOf.get(b)!)) break; // another box owns this
      if ((b.size ?? 0) < 7.9 || (b.size ?? 99) > 9.2) break; // not prose
      if (!new RegExp(`\\b${first}\\b`).test(b.text)) continue; // another NPC
      const all = parts.join(" ") + " " + b.text;
      const delegated = extractDelegation(all) !== null;
      // After the first description block, stay in its column unless this
      // block carries the delegation (Dunrach's continuation prints in the
      // facing column, p.31). Adventure prose that merely mentions the
      // NPC in another column must not be collected (Minon p.81: the
      // "Leave Him in Bree" options block).
      if (
        parts.length &&
        !delegated &&
        Math.abs(b.x - p.blocks[bFirst]!.x) > 40
      )
        break;
      // Without a printed delegation the box must be pure description: no
      // stat box was claimed under this heading, and no stat grammar may
      // appear in the description itself.
      if (!delegated && (PROSE_STATISH.test(b.text) || SIZE_TYPE.test(b.text)))
        break;
      if (bFirst < 0) bFirst = bi;
      parts.push(b.text);
      if (delegated) break;
    }
    if (bFirst < 0) continue;
    const joinedBox = parts.join(" ");
    if (extractDelegation(joinedBox) === null) {
      // Descriptive-only NPCs (Redtooth p.66, Minon p.81, Arcinyas p.62):
      // name-class heading (13), real prose, the index lists them.
      if ((p.blocks[h.bi]?.size ?? 0) < 12.5) continue; // name-class only
      if (joinedBox.length < 200) continue;
      descriptive = true;
    }
    // "Dunrach, Captain of the Guard" — the entry name is the person, the
    // appositive is description (it stays in the body prose).
    h.name = clean(h.name.split(",")[0]!);
    const block = p.blocks[bFirst]!;
    const s: Seed = {
      sid: seeds.length,
      gi: giOf.get(block)!,
      page: h.page,
      bi: bFirst,
      col: h.col,
      block,
      heading: h,
      parts,
      extraBlocks: [],
      bioBlocks: [],
      ownBio: null,
      descriptive,
    };
    seedByGi.set(s.gi, s);
    seeds.push(s);
    h.takenBy = s.sid;
  }

  // ---- orphan backward merge ----
  // A box opening that starts at a bare header / label run can have its
  // values and prose printed at the END of the preceding block or blocks
  // (Kinir p.116: the "STR DEX CON…" header row opens a box whose values
  // continue in the next blocks; Hill-troll p.135: the seed is a bare
  // "Large giant" inside a merged prose block whose earlier text is the
  // tail of its own box). Pull those trailing un-owned segments in front
  // of the box. Owned blocks and name headings stop the walk.
  for (const s of seeds) {
    if (
      s.parts[0] !== undefined &&
      /^[^a-z]/.test(s.parts[0]) &&
      segmentsOf(s.block).some(
        (g) => g.kind === "anchor" && s.parts[0] === g.text,
      )
    )
      continue;
    const p = byPage.get(s.page);
    if (!p) continue;
    const prefix: string[] = [];
    for (let bi = s.bi - 1; bi >= 0; bi--) {
      const b = p.blocks[bi]!;
      if (b.kind === "heading" || b.kind === "subhead") break;
      if (seedByGi.has(giOf.get(b)!)) break;
      const segs = segmentsOf(b);
      if (!segs.length) break;
      if (headings.some((h) => h.gi === giOf.get(b))) break;
      // trailing segment of the previous block (its own last cut point)
      const tail = segs[segs.length - 1]!;
      if (!PROSE_STATISH.test(tail.text)) break;
      prefix.unshift(tail.text);
      s.extraBlocks.push(b);
    }
    s.parts.unshift(...prefix);
  }

  // ---- continuation & biography gathering ----
  for (const s of seeds) {
    if (!s.heading) continue;
    const p = byPage.get(s.page);
    if (!p) continue;
    let lastPartGi = s.gi;
    // On multi-column pages the reading-order merge interleaves blocks from
    // parallel columns by baseline, so the adventure text beside a stat box
    // (Trials p.70) can look like it follows the box. Box continuation is
    // a same-column phenomenon: ignore blocks printed in other columns.
    const ownCol = s.block.col ?? 0;
    const otherCol = (b: FlowBlock) => (b.col ?? 0) !== ownCol;
    for (let bi = s.bi + 1; bi < p.blocks.length; bi++) {
      const b = p.blocks[bi]!;
      const g = giOf.get(b)!;
      if (otherCol(b)) continue;
      const h = headings.find((q) => q.gi === g);
      if (h) {
        if (h.takenBy === s.sid) continue; // own (interleaved) heading
        if (h.takenBy !== null) break; // another entry's heading ends us
        continue; // unclaimed section chrome
      }
      if (seedByGi.has(g)) break; // next stat box owns its own text
      const cont = contOf.get(g);
      if (cont !== undefined) {
        if (!s.parts.includes(cont)) {
          s.parts.push(cont);
          if (!s.extraBlocks.includes(b)) s.extraBlocks.push(b);
        }
        lastPartGi = g;
        continue;
      }
      // Heavily interleaved stat pages (Kinir p.116: the stat column and
      // the adventure prose alternate block by block): a plain block with
      // box text on BOTH sides in reading order is the interleaved prose
      // column, not the end of the box.
      // Count stat-line blocks remaining before the next heading/box:
      // interleaved pages (Kinir p.116, Lightroot p.88, Redtooth p.66)
      // alternate one-line stat blocks ("small" 8pt) and prose. A plain
      // block is box-internal prose when more stat lines follow it.
      let ahead = 0;
      for (let bj = bi + 1; bj < p.blocks.length && ahead < 2; bj++) {
        const g2 = p.blocks[bj]!;
        if (otherCol(g2)) continue;
        if (headings.some((h) => h.gi === giOf.get(g2))) break;
        if (
          contOf.has(giOf.get(g2)!) ||
          (g2.kind === "small" && (g2.size ?? 0) <= 8.2)
        ) {
          ahead++;
          continue;
        }
        if (seedByGi.has(giOf.get(g2)!)) break;
        if (!segsOf.has(giOf.get(g2)!)) break;
      }
      if (b.size < 8.9 && ahead >= 2) {
        if (!s.parts.includes(b.text)) {
          s.parts.push(b.text);
          if (!s.extraBlocks.includes(b)) s.extraBlocks.push(b);
        }
        lastPartGi = g;
        continue;
      }
      if (
        b.size >= 8.4 &&
        ahead >= 1 &&
        lastPartGi === giOf.get(p.blocks[bi - 1] ?? b)
      )
        continue;
      // A delegation sentence printed as its own paragraph directly below
      // the box ("Should the Player-heroes come to fight him, Toirlas has
      // the same stats as a Southerner Champion…" p.39; Dunrach's second
      // paragraph p.31) is part of the entry: it states where its numbers
      // come from. Only blocks naming this entry qualify.
      if (
        /same stats as|has the stats of|himself is a|herself is a/i.test(
          b.text,
        ) &&
        new RegExp(`\\b${s.heading.name.split(/[,\\s]/)[0]}`).test(b.text)
      ) {
        if (!s.parts.includes(b.text)) {
          s.parts.push(b.text);
          if (!s.extraBlocks.includes(b)) s.extraBlocks.push(b);
        }
        continue;
      }
      // Plain prose: the run of the box ends where adventure text begins.
      break;
    }
    // Cross-page continuation: when the stat text ran to the bottom of its
    // column (nothing but headings/own text remains below it on the page),
    // it continues at the top of the NEXT page. Take leading blocks only
    // while they are box continuations; any box opening or non-stat block
    // ends the run.
    let exhausted = true;
    let inSidebar = false;
    const lastGi = lastPartGi;
    for (const bb of p.blocks) {
      const g = giOf.get(bb)!;
      if (g <= lastGi) continue;
      if (otherCol(bb)) continue; // text beside the box, not below it
      if (seedByGi.has(g) || contOf.has(g)) continue;
      if (
        bb.kind === "body" &&
        (bb.size ?? 0) >= 8.9 &&
        (bb.size ?? 0) < 11 &&
        /^[A-Z][A-Z'’ .,!?\\-–—0-9]{3,59}$/.test(bb.text.trim())
      ) {
        inSidebar = true;
        continue;
      }
      if (inSidebar && (bb.size ?? 0) < 8.9) continue; // sidebar prose
      exhausted = false;
      break;
    }
    const next = byPage.get(s.page + 1);
    if (exhausted && next)
      for (const b of next.blocks) {
        const g = giOf.get(b);
        if (g === undefined) break;
        if (seedByGi.has(g)) break;
        const cont = contOf.get(g);
        if (cont !== undefined) {
          s.parts.push(cont);
          s.extraBlocks.push(b);
          continue;
        }
        break;
      }
  }

  // ---- biography ----
  // Text printed between the entry's heading and the start of its box:
  // whole blocks, and the prose PREFIX of the box's own block when that
  // prefix belongs to this entry rather than to an earlier box that ended
  // inside the same block (Gildor p.56: his biography occupies the top of
  // the block in which the Sea-prince's stat box then opens).
  for (const s of seeds) {
    if (!s.heading) continue;
    for (const pp of pages)
      for (let bi = 0; bi < pp.blocks.length; bi++) {
        const b = pp.blocks[bi]!;
        const g = giOf.get(b)!;
        if (g <= s.heading.gi || g >= s.gi) continue;
        if (b.kind === "heading" || b.kind === "subhead") continue;
        const other = seedByGi.get(g);
        if (other && other !== s) continue; // another box opens here — its prefix belongs to that heading's owner
        if (contOf.has(g) && b.size < 8.6 && PROSE_STATISH.test(b.text))
          continue;
        if (b.size < 8.6 && PROSE_STATISH.test(b.text)) continue; // stat fragment
        if (b.text.trim().length < 40) continue;
        s.bioBlocks.push(b);
      }
    // prefix of the block where THIS box opens
    const head = s.heading;
    // When the box segment starts at character 0 there is no prefix: the
    // block itself is the box (Toirlas p.39: the OCCUPATION-only box was
    // duplicated into its own biography here).
    const prefixAt = segmentsOf(s.block)[0]?.at ?? 0;
    const prefix = s.block.text.slice(0, prefixAt);
    const earlierOpening = seeds.some(
      (q) => q !== s && q.gi > head.gi && q.gi < s.gi,
    );
    if (
      !earlierOpening &&
      prefix.trim().length >= 40 &&
      !PROSE_STATISH.test(prefix.slice(0, 200))
    )
      s.ownBio = prefix;
  }

  if (env().P34_DEBUG) {
    console.error(
      JSON.stringify(
        seeds.map((q) => ({
          sid: q.sid,
          page: q.page,
          bi: q.bi,
          x: Math.round(q.block.x),
          kind: segmentsOf(q.block).find((g) => g.text === q.parts[0])?.kind,
          head: q.heading?.name ?? null,
          headGi: q.heading?.gi ?? null,
          parts: q.parts.length,
          len: q.parts.join(" ").length,
          open: q.parts[0]!.slice(0, 70).replace(/\s+/g, " "),
        })),
        null,
        0,
      ),
    );
  }
  // ---- parse & emit ----
  const entries: ContentEntry[] = [];
  // ---- box continuation through interleaved columns ----
  // This book prints long stat boxes as alternating thin strips (p.116
  // alternates Kinir's stat rows with adventure prose; p.91 Zoril's
  // ACTIONS block carries no segment markers at all). Extend a claimed
  // box down its own column through strips that segmentsOf cannot see.
  for (const s of seeds) {
    if (!s.heading) continue;
    const p2 = byPage.get(s.page);
    if (!p2) continue;
    const colX = s.block.x;
    let lastY = s.block.y;
    let skips = 0;
    for (let bi = s.bi + 1; bi < p2.blocks.length; bi++) {
      const b = p2.blocks[bi]!;
      const sz = b.size ?? 0;
      const inCol = Math.abs(b.x - colX) <= 30;
      if (b.kind === "heading" || b.kind === "subhead") {
        if (!inCol) continue; // facing-column section chrome is not ours
        const own = headings.find((h) => h.gi === giOf.get(b));
        if (own?.takenBy === s.sid) continue; // our own interleaved name
        break;
      }
      if (!inCol) continue; // facing-column prose never owns this column
      const owner = seedByGi.get(giOf.get(b)!);
      if (owner === s) {
        lastY = b.y;
        skips = 0;
        continue; // our own segment block
      }
      if (owner && !owner.heading) {
        // An unowned label fragment inside our column: absorb it here so
        // the later rescue pass does not duplicate it.
        for (const t of owner.parts) {
          s.parts.push(t);
        }
        for (const eb of owner.extraBlocks)
          if (!s.extraBlocks.includes(eb)) s.extraBlocks.push(eb);
        owner.parts = [""];
        owner.heading = { consumedDrop: true } as unknown as Seed["heading"];
        lastY = b.y;
        skips = 0;
        continue;
      }
      if (owner) break; // another claimed box owns this
      if (sz > 8.35) {
        if (++skips >= 3) break; // sustained different-column content
        continue; // a fused prose/section line (p.116 "…saving t H e…")
      }
      if (SIZE_TYPE.test(b.text)) break; // the next NPC's box begins
      if (b.y >= lastY + 2) break; // not flowing downward: new structure
      if (b.text.trim().length < 6) {
        skips++;
        continue;
      }
      if (!s.parts.some((t) => t.trim() === b.text.trim()))
        s.parts.push(b.text);
      lastY = b.y;
      skips = 0;
    }
  }

  // ---- fragment rescue ----
  // Boxes split across interleaved prose open their trailing label runs as
  // heading-less fragments (Kinir p.116: DAMAGE RESISTANCES / IMMUNITIES /
  // SENSES / CHALLENGE lines print after interleaved adventure blocks;
  // Hill-troll p.135). Merge such a fragment into the claimed box of the
  // same column whose opening is closest on the page.
  const realHead = (q: Seed) =>
    !!q.heading &&
    !(q.heading as unknown as { consumedDrop?: boolean }).consumedDrop;
  for (const f of seeds.filter((q) => !q.heading)) {
    const host = seeds
      .filter(
        (q) =>
          realHead(q) &&
          q.page === f.page &&
          q !== f &&
          Math.abs(q.block.x - f.block.x) < 40,
      )
      .sort(
        (a, b) =>
          Math.abs(a.gi - f.gi) - Math.abs(b.gi - f.gi) || b.sid - a.sid,
      )[0]; // tie: the most recently opened box on the page
    if (!host) continue;
    // Only merge when the fragment carries stat text the host lacks.
    const fTxt = f.parts.join(" ");
    if (
      !/(DAMAGE |SENSES|CHALLENGE|LANGUAGES|SKILLS|SAVING THROWS|TOOLS)|(?:^|\s)(?:\d{1,2}\s*\([+−-]\d+\)\s*){2,}/.test(
        fTxt,
      ) &&
      // mid-sentence tail of the box above it ("…adds 2 to his AC against
      // one", p.56 continues "melee attack that would hit him.")
      !/^[a-z][^]{99,}/.test(fTxt)
    )
      continue;
    const between = seeds.some(
      (q) =>
        realHead(q) &&
        q.page === f.page &&
        ((q.gi > host.gi && q.gi < f.gi) || (q.gi < host.gi && q.gi > f.gi)) &&
        Math.abs(q.block.x - f.block.x) < 40,
    );
    if (between) continue;
    const tail = f.gi > host.gi;
    for (const t of f.parts) {
      if (tail) {
        host.parts.push(t);
      } else host.parts.unshift(t);
    }
    for (const b of f.extraBlocks)
      if (!host.extraBlocks.includes(b)) host.extraBlocks.push(b);
    f.heading = { consumedDrop: true } as unknown as Seed["heading"]; // mark merged
    host.parsed = undefined;
  }
  // ---- paired boxes: a second printed box fused into one seed ----
  // p.70 prints Baugrim and the indexed "BLACK URUK SOLDIER" side by
  // side; reading order fuses them into one text run (the inner box's
  // title, anchor and fields interleave with the outer box's). A second
  // box opening is an all-caps box title followed within a line by its
  // own size/type anchor and its own stat fields. The companion parses
  // from that anchor onward; features naming the primary creature are
  // dropped from it afterwards.
  const CAPS_LABEL = new Set([
    "ARMOUR",
    "ARMOR",
    "CLASS",
    "HIT",
    "POINTS",
    "SAVING",
    "SKILLS",
    "SENSES",
    "LANGUAGES",
    "SPEED",
    "DAMAGE",
    "CHALLENGE",
    "PROFICIENCY",
    "WEAPONS",
    "STRENGTH",
    "DEFENSE",
    "ABILITIES",
    "TRAITS",
    "ACTIONS",
  ]);
  // ---- box-title renames ----
  // A seed whose own block carries a printed ALL-CAPS box title directly
  // above its anchor (p.70 "BLACK URUK SOLDIER") is named by that line,
  // not by the section heading above it ("Baugrim's Black Uruks"). The
  // biography pass drops such short prefixes (<40 chars) as non-biography,
  // but the title still names the box. (Split-column layouts make this the
  // ordinary case; fused columns reached it via the companion pass below.)
  for (const s of seeds) {
    if (!s.heading || s.descriptive || s.companionOf || s.nameOverride)
      continue;
    const prefix = s.block.text.slice(0, segmentsOf(s.block)[0]?.at ?? 0);
    const t = /(?:^|\n)([A-Z][A-Z'’-]*(?:\s+[A-Z][A-Z'’-]*)+)\s*$/.exec(prefix);
    if (!t) continue;
    const words = t[1]!.trim().split(/\s+/);
    while (words.length && CAPS_LABEL.has(words[words.length - 1]!))
      words.pop();
    if (words.length < 2) continue;
    const name = words.map((w) => w[0] + w.slice(1).toLowerCase()).join(" ");
    if (
      entityKey(name) === entityKey(s.heading.name) ||
      seeds.some(
        (q) =>
          q !== s &&
          q.heading?.name &&
          entityKey(q.heading.name) === entityKey(name),
      )
    )
      continue;
    s.nameOverride = name;
  }
  const companionTitles = new Set<string>();
  for (const s of [...seeds]) {
    if (!s.heading || s.descriptive || s.companionOf) continue;
    const joined = s.parts.join(" ").trim();
    const re = new RegExp(SIZE_TYPE.source, "g");
    let m: RegExpExecArray | null;
    while ((m = re.exec(joined))) {
      if (m.index === 0) continue;
      const before = joined.slice(Math.max(0, m.index - 140), m.index);
      const title =
        /([A-Z][A-Z'’-]*(?:\s+[A-Z][A-Z'’-]*)+)(?:\s+[\s\S]{0,45})?$/.exec(
          before,
        );
      if (!title) continue;
      // The uppercase run greedily swallows the next row's labels
      // ("BLACK URUK SOLDIER HIT POINTS"); they are not part of the
      // box title.
      const words = title[1]!.trim().split(/\s+/);
      while (words.length && CAPS_LABEL.has(words[words.length - 1]!))
        words.pop();
      if (words.length < 2) continue;
      const tail = joined.slice(m.index);
      if (
        !/ARMOUR CLASS[\s\S]{0,400}HIT POINTS|HIT POINTS[\s\S]{0,400}ARMOUR CLASS/.test(
          tail,
        )
      )
        continue;
      if (!/\d+\s*\([+−-]\d+\)/.test(tail.slice(0, 400))) continue;
      const name = words.map((w) => w[0] + w.slice(1).toLowerCase()).join(" ");
      if (
        entityKey(name) === entityKey(s.heading.name) ||
        companionTitles.has(entityKey(name)) ||
        seeds.some(
          (q) =>
            q.heading?.name && entityKey(q.heading.name) === entityKey(name),
        )
      )
        continue;
      seeds.push({
        sid: seeds.length,
        gi: s.gi,
        page: s.page,
        bi: s.bi,
        col: s.col,
        block: s.block,
        heading: s.heading,
        parts: [tail],
        extraBlocks: [],
        bioBlocks: [],
        ownBio: null,
        nameOverride: name,
        companionOf: s,
      });
      break; // one companion per fused box
    }
  }

  const dropped: Seed[] = [];
  // Orphan label seeds: on heavily interleaved stat pages the printed
  // box's own label rows ("DAMAGE RESISTANCES ...", "CHALLENGE ...")
  // can split off as heading-less seeds of their own (Kinir p.116, where
  // the adventure column alternates with every stat line). They would be
  // dropped with their fields lost. Return each one to the nearest stat
  // seed printed above it on the same page — unless that seed already
  // carries the label (then it belongs to a different box).
  const LABEL_LEAD =
    /^(ARMOUR CLASS|ARMOR CLASS|HIT POINTS|SPEED|CHALLENGE|SKILLS|SAVING THROWS|DAMAGE RESISTANCES|DAMAGE IMMUNITIES|CONDITION IMMUNITIES|SENSES|LANGUAGES|PROFICIENCY BONUS|STRENGTH|WEAPONS)\b/;
  for (const o of seeds) {
    if (o.heading || o.companionOf) continue;
    const first = o.parts.map((p) => p.trim()).find(Boolean);
    if (!first || !LABEL_LEAD.test(first)) continue;
    let best: Seed | null = null;
    for (const s of seeds) {
      if (
        !s.heading ||
        s.descriptive ||
        s.companionOf ||
        s === o ||
        s.page !== o.page ||
        s.bi > o.bi
      )
        continue;
      if (!best || s.bi > best.bi) best = s;
    }
    if (!best) continue;
    const have = best.parts.join(" ");
    const labelKey = first.split(/\s+/).slice(0, 2).join(" ");
    if (have.includes(labelKey)) continue;
    best.parts.push(...o.parts);
    best.extraBlocks.push(...o.extraBlocks);
  }
  // Same rule for label blocks that never became seeds at all: SKILLS on
  // p.116 sits above the orphan run and was skipped outright. Claim any
  // unowned small block that opens with a stat label.
  for (const p of pages) {
    const page = byPage.get(Number(p.page));
    if (!page || page !== p) continue;
    for (const b of p.blocks) {
      if ((b.size ?? 0) >= 8.9 || !LABEL_LEAD.test(b.text.trim())) continue;
      const g = giOf.get(b);
      if (g === undefined || seedByGi.has(g)) continue;
      const owned = seeds.some(
        (s) =>
          (byPage.get(s.page)?.blocks.includes(b) ?? false) &&
          (s.extraBlocks.includes(b) ||
            s.block === b ||
            s.parts.some((x) => x === b.text || x.includes(b.text.trim()))),
      );
      if (owned) continue;
      let best: Seed | null = null;
      for (const s of seeds) {
        if (
          !s.heading ||
          s.descriptive ||
          s.companionOf ||
          !byPage.get(s.page)?.blocks.includes(b) ||
          (byPage.get(s.page)!.blocks.indexOf(s.block) as number) >
            p.blocks.indexOf(b)
        )
          continue;
        if (!best || p.blocks.indexOf(s.block) > p.blocks.indexOf(best.block))
          best = s;
      }
      if (!best) continue;
      const labelKey = b.text.trim().split(/\s+/).slice(0, 2).join(" ");
      if (best.parts.join(" ").includes(labelKey)) continue;
      best.parts.push(b.text);
      best.extraBlocks.push(b);
    }
  }
  for (const s of seeds) {
    if (!s.heading) {
      dropped.push(s);
      continue;
    }
    if ((s.heading as unknown as { consumedDrop?: boolean }).consumedDrop)
      continue; // merged into its box above
    let joined = s.parts.join(" ").trim();
    // A stat block cut mid-sentence at a page end continues at the top of
    // the following page(s) even when the exhausted gate cannot see it —
    // the intervening page is full of the facing adventure text
    // (Dolomedia p.122 -> p.123: BITE ends "...or half as much", the next
    // page opens with the lowercase completion "damage on a successful
    // one."). Only lowercase-started small blocks that carry stat grammar
    // (an attack/damage/save token) qualify: biography prose that merely
    // runs over a page break (Lady Stock p.60: the facing column continues
    // with another NPC's life story) must never be attributed here.
    for (
      let pg = s.page + 1;
      pg <= s.page + 2 && !/[.!?'"]$/.test(joined);
      pg++
    ) {
      const np = byPage.get(pg);
      if (!np) break;
      for (const bb of np.blocks) {
        if ((bb.size ?? 99) >= 8.9 || seedByGi.has(giOf.get(bb)!)) break;
        if (!/^[a-z,;:]/.test(bb.text.trim())) break;
        if (
          !/[^\p{L}](?:Weapon Attack|to hit\b|\d+d\d+\b|damage|saving throw|Recharge|Hit:)/u.test(
            bb.text.slice(0, 400),
          )
        )
          break;
        joined += " " + bb.text.trim();
      }
    }
    // A delegation sentence printed as its own trailing part (block) must
    // not reach field segmentation — it would run into the preceding
    // label's value (Toirlas p.39: DISTINCTIVE FEATURES swallowed the
    // whole paragraph). Keep it verbatim as body prose instead.
    const delIdx = env().P34_NO_DELEG
      ? -1
      : s.parts.findIndex(
          (t, i) => i > 0 && DELEGATION_TRIG.test(t) && !SIZE_TYPE.test(t),
        );
    const tailParts = delIdx > 0 ? s.parts.slice(delIdx) : [];
    const fieldText =
      delIdx > 0 ? s.parts.slice(0, delIdx).join(" ").trim() : joined;
    const parsed = (s.parsed ??= parseStatBlock(fieldText, !!s.companionOf));
    if (env().P34_DEBUG && /Kinir/.test(s.heading?.name ?? "")) {
      console.log("KINIR parts", s.parts.length, "len", joined.length);
      console.log("KINIR FIELDTAIL:", fieldText.slice(300, 1400));
    }
    if (s.companionOf?.heading) {
      // The fused text carries both boxes' features; anything that names
      // the primary creature (printed as such) is not this box's trait.
      const foreign = (s.companionOf.heading.name ?? "")
        .split(/\s+/)
        .map((w) => w.replace(/[^A-Za-z']/g, ""))
        .filter(
          (w) =>
            w.length >= 4 &&
            !/^(with|from|that|this|their|they|when|into|onto|over|under|after|before|have|been|will)$/.test(
              w.toLowerCase(),
            ),
        );
      if (foreign.length) {
        const re = new RegExp(
          `\\b(${foreign.map((w) => w.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\$&")).join("|")})\\b`,
        );
        const duplicates = new Set(
          [...parsed.traits, ...parsed.actions, ...parsed.reactions]
            .map((i) => i.name.toUpperCase().trim())
            .filter((n, _idx, all) => all.filter((m) => m === n).length > 1),
        );
        // Each box prints its own copy of the shared traits; in the
        // fused reading order the companion's copy always comes last.
        const keepLast = (list: { name: string; text: string }[]) => {
          const last = new Map<string, (typeof list)[number]>();
          for (const i of list) last.set(i.name.toUpperCase().trim(), i);
          return list.filter(
            (i) => last.get(i.name.toUpperCase().trim()) === i,
          );
        };
        // Traits printed ONCE that name the primary creature belong to it.
        // Duplicated names are each box's own copy — keep this box's last.
        const own = (i: { name: string; text: string }) =>
          duplicates.has(i.name.toUpperCase().trim()) ||
          !re.test(`${i.name} ${i.text}`);
        const filtered = (list: { name: string; text: string }[]) =>
          keepLast(list.filter(own));
        parsed.traits = filtered(parsed.traits);
        parsed.actions = filtered(parsed.actions);
        parsed.reactions = filtered(parsed.reactions);
      }
    }
    if (tailParts.length) {
      for (const t of tailParts) parsed.prose.push(clean(t));
      parsed.delegation ??= extractDelegation(tailParts.join(" "));
    }
    parsed.delegation ??= extractDelegation(joined);
    // Narrow side columns can drop the CHA cell out of the ability header
    // (Hugh p.24, Thunir p.76); recover it from the adjacent block, as the
    // Keepers profile does.
    if (parsed.scores.wis && !parsed.scores.cha && parsed.scores.str) {
      const cells = byPage.get(s.page)?.blocks.flatMap((b) => {
        if (b.x <= s.block.x || Math.abs(b.y - s.block.y) > 45) return [];
        if (b === s.block || s.extraBlocks.includes(b)) return [];
        const match = /\bCHA\s+(?:[^()\d]{0,100}?)?(\d+)\s*\([+−-]\d+\)/.exec(
          b.text,
        );
        return match ? [Number(match[1])] : [];
      });
      if (cells?.length === 1) parsed.scores.cha = cells[0]!;
    }
    // A dropped ENTIRE ability column (header and cell) can leave its
    // value floating in an unrelated paragraph on the page — the PDF
    // reader-order put Sulrien's CHA cell inside the following location
    // prose ("the huge roots emerge from the 12 (+1) ground" p.84). Only
    // act when the block has a printed table (>=3 scores) with exactly one
    // missing column and the page holds exactly one unclaimed value cell;
    // the cell pattern demands a lowercase continuation, i.e. a mid-
    // sentence fragment, never a table cell or item prose.
    const scoreKeys = ["str", "dex", "con", "int", "wis", "cha"];
    const missing = scoreKeys.filter((k) => parsed.scores[k] === undefined);
    if (missing.length === 1 && Object.keys(parsed.scores).length >= 3) {
      const claimed = new Set<number>([s.gi]);
      for (const b of [...s.extraBlocks, ...s.bioBlocks])
        claimed.add(giOf.get(b) ?? -1);
      for (const other of seeds) claimed.add(other.gi);
      for (const other of seeds)
        for (const b of [...other.extraBlocks, ...other.bioBlocks])
          claimed.add(giOf.get(b) ?? -1);
      const found: { value: number }[] = [];
      for (const b of byPage.get(s.page)?.blocks ?? []) {
        if (claimed.has(giOf.get(b)!)) continue;
        if (b === s.block || giOf.get(b) === s.heading.gi) continue;
        for (const m of b.text.matchAll(
          /(?<![\d(.])\b(\d{1,2})\s*\(([+−-]\d)\)\s+(?=\p{Ll})/gu,
        )) {
          const [, v] = m;
          if (!v) continue;
          found.push({ value: Number(v) });
        }
      }
      const [onlyMissing] = missing;
      const [onlyFound] = found;
      if (found.length === 1 && onlyMissing && onlyFound)
        parsed.scores[onlyMissing] = onlyFound.value;
    }
    if (parsed.delegation && !parsed.delegation.page) {
      // The delegation names the target without a citation; the book cites
      // it in full elsewhere ("…Southerner Champion (also found on page
      // 149 of The Lord of the Rings Roleplaying)", p.31/p.90).
      const dn = parsed.delegation.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(
        dn +
          "\\s*\\((?:also found on )?page (\\d+) of ([^)]+)\\)|" +
          dn +
          "\\s*\\(see ([^,)]+), page (\\d+)\\)",
        "i",
      );
      for (const pp of pages) {
        let done = false;
        for (const b of pp.blocks) {
          const m = re.exec(b.text);
          if (!m) continue;
          parsed.delegation.page = m[1] ?? m[4] ?? "";
          parsed.delegation.book = clean(m[2] ?? m[3] ?? "");
          done = true;
          break;
        }
        if (done) break;
      }
    }
    const name = s.nameOverride ?? s.heading.name;
    if (env().P34_DEBUG && /Toirlas/.test(name))
      console.error(
        "TRACE",
        name,
        JSON.stringify({
          head: s.heading.gi,
          seedGi: s.gi,
          parts: s.parts,
          extra: s.extraBlocks.map((b) => b.text.slice(0, 40)),
          bio: s.bioBlocks.map((b) => b.text.slice(0, 40)),
          prose: parsed.prose,
        }),
      );
    const { attacks, activities } = classifyActions(parsed.actions);
    const warnings: Warning[] = [];
    if (
      !parsed.delegation &&
      !s.descriptive &&
      Object.keys(parsed.scores).length < 3
    )
      warnings.push({
        code: "adversary.incomplete_scores",
        message: `Stat block on p.${s.page} x${Math.round(s.block.x)} yielded fewer than three ability scores.`,
        page: s.page,
      });
    const body = [
      ...s.bioBlocks.map((b) => clean(b.text)),
      ...(s.ownBio ? [clean(s.ownBio)] : []),
      ...parsed.prose.filter(
        (t) => t.length >= 12 && !/^\d+\s*\([+−-]\d+\)$/.test(t),
      ),
    ].map((text) => ({ type: "paragraph" as const, text }));
    const itemJson = (i: Item, withRoll: boolean) => {
      const toHit = /([+−-]\d+)\s*to hit/.exec(i.text);
      const dmg = /Hit:\s*([\s\S]*?)(?=\.\s|$)/.exec(i.text);
      return {
        name: i.name,
        ...(withRoll && toHit?.[1]
          ? { toHit: toHit[1].replace("−", "-") }
          : {}),
        ...(withRoll && dmg?.[1] ? { damage: clean(dmg[1]) } : {}),
        ...(i.usage ? { usage: i.usage } : {}),
        body: [{ type: "paragraph" as const, text: i.text }],
      };
    };
    const links = parsed.delegation
      ? [
          {
            role: "stats-delegation",
            name: parsed.delegation.name,
            note:
              `Use the same stats as ${parsed.delegation.name}` +
              (parsed.delegation.page
                ? ` found on page ${parsed.delegation.page} of ${parsed.delegation.book}`
                : "") +
              (parsed.delegation.warriors
                ? `. His warriors use the stats of ${parsed.delegation.warriors}.`
                : ""),
          },
        ]
      : [];
    entries.push({
      id: stableId(o.fingerprint, "adversary", name),
      kind: "adversary",
      name,
      body,
      scores: parsed.scores,
      stats: parsed.stats,
      traits: parsed.traits.map((t) => ({
        name: t.name,
        body: [{ type: "paragraph" as const, text: t.text }],
        ...(t.usage ? { usage: t.usage } : {}),
        warnings: [],
      })),
      attacks: attacks.map((a) => itemJson(a, true)),
      activities: activities.map((a) => itemJson(a, false)),
      reactions: parsed.reactions.map((a) => ({
        name: a.name,
        body: [{ type: "paragraph" as const, text: a.text }],
        ...(a.usage ? { usage: a.usage } : {}),
        warnings: [],
      })),
      ...(links.length ? { links } : {}),
      tags: ["adversary", "trials-of-saruman"],
      provenance: {
        book: {
          fingerprint: o.fingerprint,
          title: o.bookTitle,
          edition: o.edition,
        },
        pages: [{ start: s.page }],
        sectionPath: ["Adversaries", name],
      },
      warnings,
    } as unknown as ContentEntry);
  }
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
  isTrackedNoise,
  parseScores,
  parseStatBlock,
  parseItems,
  parseUsage,
  classifyActions,
};
