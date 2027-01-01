/**
 * Ruins of Eriador (LOTR5e) — adversary stat-block profile (P32).
 *
 * The book prints 64 stat blocks (inventory denominator:
 * P32-eriador/inventory/eriador-derived-inventory.json). Each block is one
 * small-size body block starting with a size+type anchor ("Medium humanoid
 * (Man)", "Large plant", "Medium elemental", "Medium swarm of Tiny beasts")
 * followed by either six paired ability cells behind an "STR DEX CON INT
 * WIS CHA" header (combat blocks; some headers print only STR..WIS with the
 * CHA cell dropped into the facing column) or an inline INT/WIS/CHA triple
 * (the 21 social-only NPC variants: OCCUPATION + DISTINCTIVE FEATURES +
 * S KILLS + SENSES + LANGUAGES, no AC/HP/SPEED/CHALLENGE). Letter-spaced
 * labels print as "S KILLS"/"S AVING THROWS". The string DEFENSIVE TRAITS
 * never appears in this book: defensive traits print as unlabelled
 * "NAME. …" runs between CHALLENGE and ACTIONS — they are inferred
 * positionally. Two blocks (Gwilleth p.20, Celerwen p.80) delegate their
 * numbers to the base book ("Use the same stats as Arin and Beinion found
 * on page 182 of The Lord of the Rings Roleplaying") — they emit biography,
 * occupation, distinctive features and a stats-delegation link; numbers are
 * never invented.
 *
 * Name resolution is a documented cascade over the real flow — printed
 * headings always win (the back-index inverts names and disagrees, e.g.
 * index "Ivoch the Boneless" vs printed heading "Ivoch the Legless"), so
 * the index is never consulted:
 *  P1 same-column heading — nearest sz12–13.5 heading OR subhead above the
 *     anchor in the same column on the same page (14 of the 64 names print
 *     as subheads; heading-only matching loses them). Split-pair headings:
 *     a heading ending with "," is a line wrap whose next heading block
 *     continues the same name ("Hugh Blackbriar,"+"Master of Swantown",
 *     "Amelia Kern,"+"Burglar and Treasure Hunter"); the parts are merged
 *     into one name before matching. Display-type initials ("S"+"wanfleet"
 *     sz16/24) are chapter art and never stat names — they sit outside the
 *     accepted size band and additionally fail the chapter-label test.
 *  P2 same-page backward scan — the anchor continues at the top of the next
 *     column while its heading sits at the bottom of the previous column
 *     (Jan the Frog, Radgul, 16 blocks): walk back through reading order on
 *     the anchor's page and take the nearest unclaimed heading.
 *  P3 previous-page backward scan — the same wrap across a page boundary
 *     (Gurnow p.18→19, Lady Stock, Tom Brass, Arcinyas, Edris, Falmir; 6
 *     blocks): if the page carries no unclaimed heading, walk the previous
 *     page back. Claiming is first-come-first-served in reading order, so
 *     an already-owned heading can never be stolen.
 *  P4 interleaved heading below — Dolomedia p.122 prints its (split-pair)
 *     headings inside the stat material: forward-scan the anchor's column
 *     on the same page.
 * Unnamed blocks that fail every pass are dropped with a warning; the entry
 * is never silently mislabelled.
 *
 * Column-flow artifacts recovered without guessing: the p.117 column glue
 * ("CHA Medium undead 18 (+4) …" — the previous entry's orphaned CHA cell
 * sits in front of Forgotten Dead's own score row: the leading orphan label
 * is stripped and the value never enters Forgotten Dead's scores), the
 * p.34 prose-fused anchor ("…underMedium humanoid (Man)…" — the anchor
 * deliberately has no leading word boundary), biography interleaved inside
 * stat blocks (never lands in scores/stats; becomes the entry biography),
 * and 5-cell headers whose CHA value prints in a side column (Hugh
 * Blackbriar, Thunir) — recovered from the adjacent block, same as the
 * Keepers profile does.
 */
import { stableId } from "@tomeshare/core";
import type { ContentEntry, Warning } from "@tomeshare/schema";
import type { Flow, FlowBlock, FlowPage } from "../flow.js";
import type { AssembleOpts } from "../lotr-core/assemble.js";

const ANCHOR_TYPES =
  "humanoid|beast|monstrosity|undead|plant|construct|swarm|fiend|fey|ooze|dragon|elemental|giant";
/** NO leading word boundary: the p.34 anchor is glued into facing-column
 * prose ("…some underMedium humanoid (Man) water giant…"). */
const SIZE_TYPE = new RegExp(
  `(Tiny|Small|Medium|Large|Huge|Gargantuan)\\s+(?:${ANCHOR_TYPES})[a-z]*(?:\\s+of\\s+[A-Z][a-z]+\\s+[a-z]+)?(?:\\s*\\([^)]*\\))?`,
);
/** Two blocks delegate their numbers to the base book; captured verbatim. */
const DELEGATION =
  /Use the same stats as ([^.]*) found on page (\d+) of ([^.]*[.!])/;
const ABILITY_HEADER = /STR\s+DEX\s+CON(?:\s+INT(?:\s+WIS(?:\s+CHA)?)?)?/;
const SCORE_CELL = /(\d+)\s*\(([+−-]\d+)\)/g;
const VALUE_RUN = /^((?:\s*\d+\s*\([+−-]\d+\))+\s*)/;
const INLINE_SCORES =
  /(?:^|\s)(?:STR|DEX|CON|INT|WIS|CHA)\s+\d+\s*\([+−-]\d+\)(?:\s+(?:STR|DEX|CON|INT|WIS|CHA)\s+\d+\s*\([+−-]\d+\))*/g;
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

function isSeedBlock(b: FlowBlock): boolean {
  const t = b.text;
  if (b.kind === "heading" || b.kind === "subhead" || b.size > 9.5)
    return false;
  const anchored = SIZE_TYPE.test(t);
  const delegated = DELEGATION.test(t);
  if (!anchored && !delegated) return false;
  return (
    ABILITY_HEADER.test(t) ||
    new RegExp(INLINE_SCORES.source).test(t) ||
    /OCCUPATION\s|DISTINCTIVE FEATURES/.test(t) ||
    delegated
  );
}

/** A block printed after the anchor that continues the stat box: field
 * labels, a bare CHA glue cell, or item text. Page furniture (room lists
 * "12. PRISON CELLS", sz9 lore boxes) never qualifies. */
function isStatContinuation(b: FlowBlock): boolean {
  if (b.size >= 8.9) return false;
  const labels = (b.capsRuns ?? []).some((r) =>
    /^(OCCUPATION|DISTINCTIVE FEATURES|ARMOUR CLASS|HIT POINTS|SPEED|S(?: AVING)? THROWS|S ?SK?ILLS|TOOLS|DAMAGE |CONDITION |SENSES|LANGUAGES|CHALLENGE|ACTIONS|REACTIONS)/.test(
      r.text,
    ),
  );
  if (labels) return true;
  const t = b.text;
  if (/^CHA\b/.test(t)) return true;
  if (/^\d+\.\s/.test(t)) return false; // numbered room lists
  // An ALL-CAPS lead-in ("SCIMITAR.", "PARRY.") is item text at stat
  // size. The adventure's own site sections print the same shape at prose
  // size ("THE LIBRARY:" p.66) — those are not stat continuations.
  if (/^\s*[A-Z][A-Z'’\- ]{2,}[.:]/.test(t)) return (b.size ?? 9) <= 8.2;
  return (
    /\b(?:ARMOUR CLASS|HIT POINTS|CHALLENGE|ACTIONS|REACTIONS)\b/.test(t) ||
    /Weapon Attack|to hit/.test(t)
  );
}

type Item = { name: string; text: string; usage?: Usage };
type Parsed = {
  scores: Record<string, number>;
  stats: Record<string, string>;
  traits: Item[];
  actions: Item[];
  reactions: Item[];
  prose: string[];
  delegation: { name: string; page: string; book: string } | null;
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

function parseStatBlock(raw: string): Parsed {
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
  const challenge = /(?:^|\s)CHALLENGE\s+(\d+(?:\/\d+)?(?:\s*\([^)]*\))?)/.exec(
    text,
  );
  if (challenge?.[1]) {
    const raw = challenge[1].replace(/\s+/g, " ").trim();
    out.stats["challenge"] = raw;
    const cr = /^(\d+(?:\/\d+)?)/.exec(raw);
    if (cr) out.stats["challenge_rating"] = cr[1]!;
    const pb = /proficiency bonus\s*\+(\d+)/i.exec(raw);
    if (pb) out.stats["proficiency_bonus"] = pb[1]!;
  }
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
      if (TRAIT_LEAD.test(seg)) out.traits.push(...parseItems(seg));
      else {
        // A positional-trait region fused with the facing column's prose
        // ("…spawned CHALLENGE 1 (…) from the belly of … SPIDER CLIMB. …")
        // still contains parseable items after its prose lead-in; take the
        // items, drop the fused lead (the same lore is printed in full in
        // its own column).
        const items = parseItems(seg);
        if (items.length) out.traits.push(...items);
        else out.prose.push(seg);
      }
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
  gi: number;
  page: number;
  bi: number;
  col: number;
  block: FlowBlock;
  parsed?: Parsed;
  heading: Heading | null;
  extraBlocks: FlowBlock[];
  bioBlocks: FlowBlock[];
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
  const claim = (h: Heading, seedGi: number): boolean => {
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
    h.takenBy = seedGi;
    return true;
  };

  // ---- anchors ----
  const seeds: Seed[] = [];
  for (const p of pages) {
    for (let bi = 0; bi < p.blocks.length; bi++) {
      const b = p.blocks[bi]!;
      if (!isSeedBlock(b)) continue;
      seeds.push({
        gi: giOf.get(b)!,
        page: Number(p.page),
        bi,
        col: b.col,
        block: b,
        heading: null,
        extraBlocks: [],
        bioBlocks: [],
      });
    }
  }
  seeds.sort((a, b) => a.gi - b.gi);
  const seedGi = new Set(seeds.map((s) => s.gi));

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
    for (const h of above) if (claim(h, s.gi)) return h;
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
    for (const h of found) if (claim(h, s.gi)) return h;
    return null;
  };

  // P1 same-column above; P2 same-page backward; P3 previous-page
  // backward; P4 same-column forward (Dolomedia's interleaved heading).
  for (const s of seeds) if (!s.heading) s.heading = headingAbove(s);
  for (const s of seeds) if (!s.heading) s.heading = backScan(s, s.page, s.gi);
  for (const s of seeds)
    if (!s.heading) {
      const prev = byPage.get(s.page - 1);
      if (prev) {
        const lastGi = giOf.get(prev.blocks[prev.blocks.length - 1]!) ?? s.gi;
        s.heading = backScan(s, s.page - 1, lastGi + 1);
      }
    }
  for (const s of seeds) {
    if (s.heading) continue;
    const p = byPage.get(s.page);
    if (!p) continue;
    const below = headings
      .filter(
        (h) =>
          h.page === s.page &&
          h.col === s.col &&
          h.bi > s.bi &&
          !seedGi.has(h.gi),
      )
      .sort((a, b) => a.bi - b.bi);
    for (const h of below)
      if (claim(h, s.gi)) {
        s.heading = h;
        break;
      }
  }

  // ---- continuation & biography gathering ----
  for (const s of seeds) {
    if (!s.heading) continue;
    const p = byPage.get(s.page);
    if (!p) continue;
    for (let bi = s.bi + 1; bi < p.blocks.length; bi++) {
      const b = p.blocks[bi]!;
      const g = giOf.get(b)!;
      if (seedGi.has(g)) break; // next stat block owns its own text
      const h = headings.find((q) => q.gi === g);
      if (h) {
        if (h.takenBy === s.gi) continue; // own (interleaved) heading
        if (h.takenBy !== null) break; // another entry's heading ends us
        continue; // unclaimed section chrome
      }
      if (isStatContinuation(b)) s.extraBlocks.push(b);
    }
    // Cross-page continuation: when the stat text ran to the bottom of its
    // column (nothing but headings/own text remains below it on the page),
    // it continues at the top of the NEXT page (p.44 -> p.45 Black
    // Númenórean Soldiers — anchor right column, continuation top of the
    // left, so the column is NOT required to match). Take leading blocks
    // only while they are stat continuations; any seed or non-stat block
    // ends the run. An adventure sidebar printed below the block (a
    // stand-alone ALL-CAPS body-size section head and its prose, "PEACE
    // FOR DRAMETH" p.98) does not keep the stat text on the page: the
    // Drameth p.98 -> p.99 STRIKE FEAR continuation proves that.
    let exhausted = true;
    let inSidebar = false;
    let lastGi = s.gi;
    for (const b of s.extraBlocks)
      lastGi = Math.max(lastGi, giOf.get(b) ?? s.gi);
    for (const bb of p.blocks) {
      const g = giOf.get(bb)!;
      if (g <= lastGi) continue;
      if (seedGi.has(g) || isStatContinuation(bb)) continue;
      if (
        bb.kind === "body" &&
        (bb.size ?? 0) >= 8.9 &&
        (bb.size ?? 0) < 11 &&
        /^[A-Z][A-Z'’ .,!?\-–—0-9]{3,59}$/.test(bb.text.trim())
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
        if (g === undefined || seedGi.has(g)) break;
        if (!isStatContinuation(b)) break;
        s.extraBlocks.push(b);
      }
    // biography paragraphs printed between the heading and the anchor
    for (const pp of pages)
      for (let bi = 0; bi < pp.blocks.length; bi++) {
        const b = pp.blocks[bi]!;
        const g = giOf.get(b)!;
        if (g <= s.heading.gi || g >= s.gi) continue;
        if (b.kind === "heading" || b.kind === "subhead") continue;
        if (seedGi.has(g)) continue;
        if (isStatContinuation(b)) continue;
        if (b.text.trim().length < 40) continue;
        s.bioBlocks.push(b);
      }
  }

  // ---- parse & emit ----
  const entries: ContentEntry[] = [];
  const dropped: Seed[] = [];
  for (const s of seeds) {
    if (!s.heading) {
      dropped.push(s);
      continue;
    }
    let joined = [s.block, ...s.extraBlocks]
      .map((b) => b.text)
      .join(" ")
      .trim();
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
        if ((bb.size ?? 99) >= 8.9 || seedGi.has(giOf.get(bb)!)) break;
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
    const parsed = (s.parsed ??= parseStatBlock(joined));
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
    const name = s.heading.name;
    const { attacks, activities } = classifyActions(parsed.actions);
    const warnings: Warning[] = [];
    if (!parsed.delegation && Object.keys(parsed.scores).length < 3)
      warnings.push({
        code: "adversary.incomplete_scores",
        message: `Stat block on p.${s.page} x${Math.round(s.block.x)} yielded fewer than three ability scores.`,
        page: s.page,
      });
    const body = [
      ...s.bioBlocks.map((b) => clean(b.text)),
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
            note: `Use the same stats as ${parsed.delegation.name} found on page ${parsed.delegation.page} of ${parsed.delegation.book}`,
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
      tags: ["adversary", "ruins-of-eriador"],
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
