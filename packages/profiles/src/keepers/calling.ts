import { stableId } from "@tomeshare/core";
import type { ContentEntry } from "@tomeshare/schema";
import type { Flow } from "../flow.js";
import type { AssembleOpts } from "../lotr-core/assemble.js";

/**
 * Keepers of the Elven Rings — "Elf-lord" calling profile (PDF 143–146).
 *
 * Two analyzer layouts must parse:
 *
 * - LEGACY (pre-P34): the FL edition's baseline-sharing columns were merged
 *   line-by-line into single blocks. Nothing there may be addressed by block
 *   index or word offset; columns are separated with split() using the exact
 *   phrases that start (or end) each column segment.
 * - CURRENT (P34 de-interleaving, rc.58+): the columns arrive as separate,
 *   clean blocks; only the p.145 Mind-pictures/Wrath interleaving and the
 *   p.146 VIRTUE/Calling-Mastery fusions survived, and those parse through
 *   the shared split() machinery in both modes.
 *
 * The layout is detected once per extraction (the merged p.143 rules block is
 * the only place "lord calling described" can appear), then each mode builds
 * the same named prose streams; entry assembly is shared and identical.
 * Advancement rows are matched by their literal "N +B <cell>" shape wherever
 * they sit.
 */

function check(ok: unknown, why?: string): asserts ok {
  if (!ok)
    throw Error(
      `Unexpected Keepers Elf-lord layout (PDF 143–146): ${why ?? "unknown"}`,
    );
}
function clean(text: string) {
  return text
    .replace(/ - /g, "")
    .replace(/- +/g, "-")
    .replace(/ +([.)])/g, "$1")
    .trim();
}
const toks = (text: string) => text.split(/\s+/).filter(Boolean);
/** Token index of the phrase's only occurrence in t. */
function only(t: string[], phrase: string): number {
  const p = toks(phrase);
  const hits: number[] = [];
  for (let i = 0; i + p.length <= t.length; i++) {
    let ok = true;
    for (let j = 0; j < p.length; j++)
      if (t[i + j] !== p[j]) {
        ok = false;
        break;
      }
    if (ok) hits.push(i);
  }
  check(
    hits.length === 1,
    `only ${JSON.stringify(phrase)}: ${hits.length} hits`,
  );
  return hits[0]!;
}
/** Token index of the phrase's first occurrence at or after `from`. */
function after(t: string[], phrase: string, from: number): number {
  const p = toks(phrase);
  for (let i = Math.max(0, from); i + p.length <= t.length; i++) {
    let ok = true;
    for (let j = 0; j < p.length; j++)
      if (t[i + j] !== p[j]) {
        ok = false;
        break;
      }
    if (ok) return i;
  }
  throw Error(
    `Unexpected Keepers Elf-lord layout (PDF 143–146): after ${JSON.stringify(phrase)} from ${from}`,
  );
}
type Mark = { to: string; s: string; e?: string };
/** Re-label a column-merged block's tokens into named streams. Marks apply
 * in order (later wins inside its span); a mark without `e` runs to the next
 * mark's start or the block end. Start phrases must be unique in the block. */
function split(
  text: string,
  def: string,
  marks: Mark[],
): Record<string, string> {
  const t = toks(text);
  const lab = t.map(() => def);
  for (const m of marks) {
    const a = only(t, m.s);
    let b = t.length;
    if (m.e) {
      const e = after(t, m.e, a + (m.e === m.s ? 0 : 1));
      b = e + toks(m.e).length;
    }
    check(b > a, `split marker ${JSON.stringify(m.s)} end before start`);
    for (let i = a; i < b; i++) lab[i] = m.to;
  }
  const out: Record<string, string> = {};
  t.forEach((w, i) => {
    const k = lab[i]!;
    out[k] = out[k] !== undefined ? out[k] + " " + w : w;
  });
  return out;
}
/** Raw words of `text` between two phrases (inclusive); phrase order checked. */
function between(text: string, s: string, e: string) {
  const t = toks(text);
  const a = only(t, s);
  const b = after(t, e, a + 1);
  check(b >= a, `between ${JSON.stringify(s)} → ${JSON.stringify(e)}`);
  return t.slice(a, b + toks(e).length).join(" ");
}
const pageBlocks = (flow: Flow, n: number) => {
  const b = flow.flow.find((p) => p.page === n)?.blocks;
  check(b && b.length > 0, `no blocks for page ${n}`);
  return b;
};
const textOf = (blocks: { text: string }[]) =>
  blocks.map((b) => b.text).join(" ");
const findBlock = (blocks: { text: string }[], lead: string) => {
  const hits = blocks.filter((b) => b.text.includes(lead));
  if (hits.length !== 1)
    throw Error(
      `Keepers calling anchor not unique (${hits.length} hits) for ${JSON.stringify(lead)}`,
    );
  return hits[0]!;
};

/** Prose streams both layouts must produce; entry assembly below is shared. */
type Prose = {
  culture: string;
  eligibility: string;
  introParagraph: string;
  hitPoints: string;
  chooser: string;
  elvenWise: string;
  mindFrom144: string; // Mind-pictures text through the end of page 144
  elfWarrior: string;
  elvenCraft: string;
  elvishVitality: string;
  foeOfTheDarkLord: string;
  lightOfTheTwoTrees: string;
};

const revealItself =
  "Also at 1st level, your Eldarin heritage begins to reveal itself.";

// ---------------- LEGACY (pre-P34 merged-column) prose ----------------

function legacyProse(
  p143: { text: string }[],
  p144: { text: string; kind?: string; size?: number }[],
): Prose {
  const rules = findBlock(p143, "Players creating an Elf-lord");
  const rl = split(rules.text, "R", [
    { to: "L", s: "lord calling described" },
    { to: "R", s: "Players creating" },
    { to: "L", s: "had more than" },
    { to: "R", s: "for their character," },
    { to: "L", s: "level 10, they may" },
    { to: "R", s: "Elf-lords are High" },
    { to: "L", s: "callings, up to a maximum" },
    { to: "R", s: "other cultures are not" },
    { to: "L", s: "No additional rewards" },
    { to: "R", s: "steps as for normal" },
  ]);
  const culture = clean(
    between(
      rl.R!,
      "Players creating an Elf-lord must first choose",
      "of The Lord of the Rings Roleplaying.",
    ),
  );
  check(culture.includes("Elven culture"), "culture text mismatch");
  const eligibility = clean(
    between(rl.R!, "Creating an Elf-lord uses", "higher than 1.") +
      " " +
      between(rl.L!, "If they already", "gained after level 10."),
  );
  check(eligibility.includes("more than one calling"), "eligibility mismatch");
  // Interleaved prose on p. 144, separated by each column segment's start.
  const first = findBlock(p144, "Also at 1st level");
  const pre = split(first.text, "body", [
    { to: "row", s: "1 +4", e: "Elf-lord feature" },
  ]);
  const chooser = clean(
    between(
      pre.body!,
      "Choose one of the following options.",
      "Elf-lord features",
    ) +
      " " +
      findBlock(p144, "at 3rd, 5th, 7th").text,
  );
  const introBook = findBlock(p144, "time foes of the Dark Lord");
  const ib = split(
    introBook.text.replace("per-ELVISH VITALITY", "per- ELVISH VITALITY"),
    "intro",
    [
      {
        to: "craft",
        s: "In addition, you can expend",
        e: "expended craft slot.",
      },
      { to: "x", s: "ELVISH VITALITY", e: "VITALITY" },
      { to: "vitality", s: "When you are reduced" },
      { to: "intro", s: "outfields. Immensely" },
      { to: "vitality", s: "right, you can drop" },
      { to: "intro", s: "abilities appear" },
      { to: "vitality", s: "number of Hit Points equal" },
      { to: "intro", s: "and legendary Elf-warriors" },
      { to: "vitality", s: "Once you use this feature," },
      { to: "intro", s: "fought as equals" },
      { to: "vitality", s: "finish a long rest." },
      { to: "intro", s: "Dragons, Balrogs" },
    ],
  );
  // Fused column fragments in this block ("per-"+"ELVISH", "out-"+"fields.").
  ib.intro = ib.intro!.replace("many outfields.", "many fields.");
  ib.vitality = ib.vitality!.replace(
    "not killed right,",
    "not killed outright,",
  );
  const introParagraph = clean(ib.intro + " " + revealItself);
  const warrior1 = split(
    findBlock(p144, "If you make an attack roll").text,
    "warrior",
    [{ to: "row", s: "5 +5", e: "Elf-lord feature" }],
  );
  const warrior2 = split(
    findBlock(p144, "rest, unless you expend one of your uses").text,
    "warrior",
    [{ to: "row", s: "7 +6", e: "Elf-lord feature" }],
  );
  const craft1 = split(findBlock(p144, "You gain a craft slot").text, "craft", [
    { to: "row", s: "9 +6", e: "feature, Virtue" },
  ]);
  const foe2 = split(
    findBlock(p144, "are immune to being charmed").text,
    "foe",
    [
      {
        to: "x",
        s: "resistAs an Elf-lord, you gain the following",
        e: "calling features:",
      },
    ],
  );
  // The fused "resistAs" token is consumed by the x span; put "resist" back.
  foe2.foe = foe2.foe!.replace("you gain ance", "you gain resistance");
  const hit = findBlock(p144, "HIT DICE: 1d8");
  const hp = split(hit.text, "hp", [
    { to: "x", s: "LIGHT OF THE TWO TREES", e: "THE TWO TREES" },
    { to: "light", s: "You gain proficiency in two", e: "radiant damage." },
    { to: "hp", s: "HIT POINTS:", e: "modifier per" },
  ]);
  const wise = findBlock(p144, "ELVEN-WISE");
  const ws = split(wise.text, "wise", [
    { to: "x", s: "ELVEN-WISE", e: "ELVEN-WISE" },
    { to: "mp", s: "You can speak telepathically", e: "aware of" },
    {
      to: "mp",
      s: "within 60 feet of yourself. The contacted",
      e: "creature doesn’t",
    },
    { to: "mp", s: "Per-need to share a language", e: "understand this" },
    { to: "mp", s: "communication.", e: "communication." },
    { to: "mp", s: "In addition, as an action", e: "illuone" },
    { to: "mp", s: "sion in the mind", e: "(other than an" },
    { to: "mp", s: "Elf or a Wizard)", e: "of yourself." },
    { to: "mp", s: "The target makes", e: "(DC 8 + your" },
  ]);
  // Cross-column hyphen fuses: the tight line-join glued a left-column
  // fragment to the right column's first word ("illu-"+"one", "Per-"+"need",
  // "or"+"formance." after "Per-" was consumed). Un-fuse both sides.
  ws.mp = ws.mp!.replace("Per-need to share", "need to share");
  ws.mp = ws.mp!.replace("illuone sion", "illusion");
  ws.wise = ws.wise!.replace(" or formance.", " or Performance.");
  ws.wise = ws.wise!.replace(
    "any of them (or you gain it later)",
    "any one of them (or you gain it later)",
  );
  return {
    culture,
    eligibility,
    introParagraph,
    hitPoints: clean(hp.hp!),
    chooser,
    elvenWise: clean(ws.wise),
    mindFrom144: ws.mp!,
    elfWarrior: clean(warrior1.warrior! + " " + warrior2.warrior!),
    elvenCraft: clean(craft1.craft! + " " + ib.craft!),
    elvishVitality: clean(ib.vitality),
    foeOfTheDarkLord: clean(
      findBlock(p144, "You have advantage on Intelligence saving throws")
        .text + " " + foe2.foe,
    ),
    lightOfTheTwoTrees: clean(hp.light!),
  };
}

// ---------------- CURRENT (P34 de-interleaved columns) prose ----------------

function cleanProse(
  p143: { text: string }[],
  p144: { text: string }[],
): Prose {
  // Each column paragraph arrives as its own block; the prose is selected by
  // the same content anchors, and the between() spans now run inside blocks
  // printed in a single column.
  const cultureHead = findBlock(p143, "Players creating an Elf-lord");
  const beyondTenth = findBlock(
    p143,
    "Each time an Elf-lord gains a level beyond 10th",
  );
  const culture = clean(
    between(
      cultureHead.text,
      "Players creating an Elf-lord must first choose",
      "not unheard of.",
    ) +
      " " +
      between(
        beyondTenth.text,
        "Either way, use the rules",
        "The Lord of the Rings Roleplaying.",
      ),
  );
  check(culture.includes("Elven culture"), "culture text mismatch");
  const steps = findBlock(p143, "Creating an Elf-lord uses");
  const higherStart = findBlock(p143, "If the Loremaster agrees");
  // "Either way, use the rules…" belongs to the culture paragraph above.
  const advance = between(
    beyondTenth.text,
    "If they already",
    "gained after level 10.",
  ).replace(
    "level 10 in each. Either way, use the rules in the More Than One Calling section on page 67 of The Lord of the Rings Roleplaying. No additional",
    "level 10 in each. No additional",
  );
  const eligibility = clean(
    between(
      textOf([steps, higherStart]),
      "Creating an Elf-lord uses",
      "higher than 1.",
    ) +
      " " +
      advance,
  );
  check(eligibility.includes("more than one calling"), "eligibility mismatch");
  const introParagraph = clean(
    findBlock(p144, "time foes of the Dark Lord").text + " " + revealItself,
  );
  const chooser = clean(
    between(
      findBlock(p144, "Also at 1st level").text,
      "Choose one of the following options.",
      "at 3rd, 5th, 7th, and 9th level.",
    ),
  );
  const hit = findBlock(p144, "HIT DICE: 1d8");
  const wise = findBlock(p144, "ELVEN-WISE");
  check(
    wise.text.startsWith("ELVEN-WISE"),
    "run-in heading expected on ELVEN-WISE block",
  );
  return {
    culture,
    eligibility,
    introParagraph,
    hitPoints: clean(hit.text),
    chooser,
    elvenWise: clean(wise.text.replace(/^ELVEN-WISE\s+/, "")),
    mindFrom144: findBlock(p144, "You can speak telepathically").text,
    elfWarrior: clean(findBlock(p144, "If you make an attack roll").text),
    elvenCraft: clean(findBlock(p144, "You gain a craft slot").text),
    elvishVitality: clean(
      findBlock(p144, "When you are reduced to 0 Hit Points").text,
    ),
    foeOfTheDarkLord: clean(
      findBlock(
        p144,
        "You have advantage on Intelligence saving throws",
      ).text,
    ),
    lightOfTheTwoTrees: clean(
      findBlock(p144, "You gain proficiency in two saving throws").text,
    ),
  };
}

export function calling(flow: Flow, o: AssembleOpts): ContentEntry[] {
  const p143 = pageBlocks(flow, 143),
    p144 = pageBlocks(flow, 144),
    p145 = pageBlocks(flow, 145),
    p146 = pageBlocks(flow, 146);
  const title = p144.find(
    (b) => b.kind === "heading" && b.text.trim() === "Elf-lord",
  );
  check(title, "no Elf-lord heading block");
  const name = title.text.trim();
  for (const h of [
    "ELF-WARRIOR",
    "ELVEN-CRAFT",
    "ELVISH VITALITY",
    "FOE OF THE DARK LORD",
    "HIT DICE: 1d8",
    "LIGHT OF THE TWO TREES",
    "MIND-PICTURES",
    "ELVEN-WISE",
    "QUICKER THAN SIGHT",
    "RADIANCE OF THE STARS",
    "SEE THE UNSEEN",
    "WRATH REVEALED",
    "VIRTUE",
    "ELVEN-MASTERY",
    "BODY MASTERY",
    "CALLING MASTERY",
    "CRAFT MASTERY",
    "SENSES MASTERY",
    "SKILL MASTERY",
    "LORD OF THE ELDAR",
  ])
    check(textOf([...p144, ...p145, ...p146]).includes(h), `heading ${h}`);
  // Only the pre-P34 (line-merged columns) layout carries the culture rules
  // and the post-10 advance text in ONE block; the current layout prints
  // them as separate column paragraphs. ("lord calling described" alone can
  // also occur as a substring of "Elflord calling described", which both
  // layouts print.)
  const merged = p143.some(
    (b) =>
      b.text.includes("Players creating an Elf-lord") &&
      b.text.includes("calling described"),
  );
  const prose = merged ? legacyProse(p143, p144) : cleanProse(p143, p144);
  // Character-level advancement (11→20 XP + proficiency bonus): the table is
  // split between narrow "small" blocks and interleaved prose lines; the
  // literal row shape is the only stable anchor, and it is checked strict.
  const characterAdvancement = Array.from(
    textOf(p143).matchAll(/\b(1[1-9]|20) ([\d,]+) \+(\d)/g),
    (m) => ({
      level: Number(m[1]),
      xp: Number(m[2]!.replace(/,/g, "")),
      proficiencyBonus: Number(m[3]),
    }),
  ).sort((x, y) => x.level - y.level);
  check(
    characterAdvancement.length === 10 &&
      characterAdvancement.every((r, i) => r.level === 11 + i),
  );
  const minCharacterLevel = characterAdvancement[0]!.level,
    maxCharacterLevel = characterAdvancement[9]!.level;
  // Calling progression (levels 1–10): rows interleave with feature prose.
  // [- ]+ so both the tight join ("Elf-lord") and legacy split ("Elf- lord") match.
  const cell = String.raw`(?:Elven[- ]+wise|Elven[- ]+mastery|Elf[- ]+lord features?|Craft or Virtue|Virtue|Lord of the Eldar)`;
  const rowRe = new RegExp(
    String.raw`\b(\d{1,2}) (\+\d) (${cell}(?:, (?:Elf[- ]+lord features?|Virtue|Craft or Virtue))?)`,
    "g",
  );
  const progression = Array.from(
    p144.flatMap((b) => [...b.text.matchAll(rowRe)]),
    (m) => ({ level: Number(m[1]), bonus: m[2]!, features: clean(m[3]!) }),
  ).sort((x, y) => x.level - y.level);
  check(
    progression.length === 10 &&
      progression.every(
        (r, i) =>
          r.level === i + 1 &&
          r.bonus === `+${characterAdvancement[i]!.proficiencyBonus}` &&
          r.features.length,
      ),
    `calling progression mismatch (${progression.length} rows: ${progression
      .map((r) => `${r.level}${r.bonus} ${r.features}`)
      .join(" | ")})`,
  );
  const rows = progression.map((r) => ({
    level: r.level,
    cells: { "proficiency-bonus": r.bonus, features: r.features },
  }));
  const hitPoints = prose.hitPoints;
  const die = hitPoints.match(/HIT DICE: 1d(\d+)/);
  check(die?.[1] === "8", "hit dice not 1d8");
  const elvenWise = prose.elvenWise;
  check(elvenWise.includes("Old Lore"), "elvenWise missing Old Lore");
  const skillList = elvenWise.match(/skills of your choice: (.+?)\.\s/)?.[1];
  check(skillList, "skill list regex failed");
  const skills = skillList!.replace(/\.$/, "").split(/, (?:or )?/);
  check(skills.length === 3, `skills parsed: ${skills.length}`);
  // Mind-pictures continues across p. 144→145, interleaved with Wrath Revealed.
  // This interleaving survived P34 de-interleaving on both layouts.
  const wr = split(
    findBlock(p145, "As a bonus action")
      .text.replace("tempera-you", "tempera- you")
      .replace("your pro-Undead", "your pro- Undead"),
    "w",
    [
      { to: "mp", s: "choice of your Intelligence" },
      { to: "w", s: "Undead have disadvantage" },
      { to: "mp", s: "ficiency bonus). On a failed save," },
      { to: "w", s: "creature can repeat" },
      { to: "mp", s: "object, creature, or other" },
      { to: "w", s: "its turns, ending" },
      { to: "mp", s: "a 10-foot cube" },
      { to: "w", s: "Once you use this feature," },
      { to: "mp", s: "up to 1 minute. The mind-picture" },
      { to: "w", s: "you finish a long rest, unless" },
      { to: "mp", s: "ture, and other stimuli." },
      { to: "w", s: "of Elven- skill (no action" },
    ],
  );
  wr.mp = wr.mp!.replace("tempera- ture", "temperature");
  wr.mp = wr.mp!.replace("pro- ficiency", "proficiency");
  const mindPictures = clean(
    prose.mindFrom144 +
      " " +
      wr.mp! +
      " " +
      findBlock(p145, "The target can take an action").text,
  );
  const wrathRevealed = clean(wr.w!);
  // VIRTUE spans p. 146 columns: "Chapter 4 of" and the closing ")." of its
  // citations were captured inside the Calling Mastery continuation block.
  // P26.3: flow margin-furniture stripping drops the running header's
  // standalone "of" on p.146; the split anchors below expect it. Restore
  // it before parsing (no-op on pre-P26.3 flows, which still carry it).
  const restoreHeader = (t: string) =>
    t.replace(
      "a creature Chapter 4 regains",
      "a creature Chapter 4 of regains",
    );
  const v0 = findBlock(p146, "At 2nd level, and again at 4th");
  const vt = toks(v0.text);
  check(vt.shift() === "VIRTUE", "virtue block does not start with VIRTUE");
  const v6 = split(
    restoreHeader(findBlock(p146, "If you choose Scholar").text),
    "x",
    [
      { to: "cm", s: "♦ If you choose Scholar," },
      { to: "ch4", s: "Chapter 4 of" },
      { to: "cm", s: "regains when you use Hands" },
      { to: "choose", s: "lords can always choose" },
      { to: "cm", s: "to 1d12. In addition," },
      { to: "close", s: ")." },
      { to: "cm", s: "♦ If you choose Warden," },
    ],
  );
  const i = only(vt, "Elftheir");
  vt.splice(i, 1, "Elf-", "lords", "can", "always", "choose", "their");
  const see = after(vt, "(see", 1);
  vt.splice(see + 1, 0, ...toks(v6.ch4!));
  vt.push(v6.close!);
  const virtue = clean(vt.join(" "));
  check(
    virtue.includes("Chapter 4 of The Lord") && virtue.endsWith(")."),
    "virtue span anchors failed",
  );
  const masteryParagraph = clean(
    between(
      findBlock(p146, "pinnacle of competence").text,
      "At 8th level, you attain",
      "features of your choice.",
    ),
  );
  const callingMastery = clean(
    findBlock(p146, "Choose a calling in which you have 10 levels").text +
      " " +
      v6.cm!,
  );
  const elvenMastery = findBlock(p146, "pinnacle of competence");
  check(elvenMastery.text.startsWith("ELVEN-MASTERY"), "mastery heading drift");
  const capstone = findBlock(p146, "At 10th level, you are accounted");
  check(
    capstone.text.startsWith("LORD OF THE ELDAR"),
    "capstone heading drift",
  );
  const book = {
    fingerprint: o.fingerprint,
    title: o.bookTitle,
    edition: o.edition,
  };
  const classRef = stableId(o.fingerprint, "class", name);
  const path = ["Callings", name];
  const paragraphs = (...texts: string[]) =>
    texts.map((text) => ({ type: "paragraph" as const, text }));
  const feature = (
    label: string,
    text: string,
    start: number,
    level?: number,
    end = start,
  ): ContentEntry => {
    check(label && text, `feature text missing for ${String(label)}`);
    return {
      kind: "feature",
      id: stableId(o.fingerprint, "feature", `${classRef} ${label}`),
      name: label,
      featureOf: { classRef, ...(level ? { level } : {}) },
      body: paragraphs(clean(text)),
      tags: ["feature", name],
      summary: [],
      warnings: [],
      links: [],
      automation: { enabled: false, payload: [] },
      provenance: {
        book,
        pages: start === end ? [{ start }] : [{ start, end }],
        sectionPath: [...path, label],
      },
    };
  };
  const fixed = [
    feature("Elven-wise", elvenWise, 144, 1),
    feature(
      "Lord of the Eldar",
      between(
        capstone.text,
        "At 10th level, you are accounted",
        "maximum of 24.",
      ),
      146,
      10,
    ),
  ];
  const options = [
    feature("Elf-warrior", prose.elfWarrior, 144),
    feature("Elven-craft", prose.elvenCraft, 144),
    feature("Elvish Vitality", prose.elvishVitality, 144),
    feature("Foe of the Dark Lord", prose.foeOfTheDarkLord, 144),
    feature("Light of the Two Trees", prose.lightOfTheTwoTrees, 144),
    feature("Mind-pictures", mindPictures, 144, undefined, 145),
    feature(
      "Quicker than Sight",
      findBlock(p145, "Sneak Attack feature").text,
      145,
    ),
    feature(
      "Radiance of the Stars",
      findBlock(p145, "radiance of the stars").text,
      145,
    ),
    feature(
      "See the Unseen",
      findBlock(p145, "truesight out to a range of 120 feet").text,
      145,
    ),
    feature("Wrath Revealed", wrathRevealed, 145),
  ];
  const masteries = [
    feature(
      "Body Mastery",
      findBlock(p146, "advantage on death saving throws").text,
      146,
    ),
    feature("Calling Mastery", callingMastery, 146),
    feature(
      "Craft Mastery",
      findBlock(p146, "You can always use it without expending a craft slot")
        .text,
      146,
    ),
    feature(
      "Senses Mastery",
      findBlock(p146, "blindsight out to a range of 30 feet").text,
      146,
    ),
    feature(
      "Skill Mastery",
      findBlock(p146, "Choose one of your skill or tool proficiencies").text,
      146,
    ),
  ];
  const all = [...options, ...masteries, ...fixed];
  const pick = (level: number, pool: ContentEntry[], group: string) => ({
    source: "Features",
    kind: "pick",
    level,
    group,
    min: 1,
    max: 1,
    repeatable: false,
    options: pool.map((e) => e.name),
    targets: pool.map((e) => e.id),
    page: pool[0]!.provenance.pages[0]!.start,
  });
  const choices = [
    {
      source: "Skills",
      kind: "pick",
      level: 1,
      min: 1,
      max: 1,
      options: skills,
      page: 144,
    },
    ...rows
      .filter((r) => r.cells.features.includes("Elf-lord feature"))
      .map((r) => pick(r.level, options, "Elf-lord feature")),
    pick(8, masteries, "Elven-mastery"),
    ...rows
      .filter((r) => r.cells.features.includes("Virtue"))
      .map(({ level }) => ({
        source: level === 4 ? "Craft or Virtue" : "Virtue",
        level,
        kind: "reference",
        reference: virtue,
        min: 1,
        max: 1,
        options: level === 4 ? ["Craft", "Virtue"] : [],
        page: 146,
        additionalCulture: "High Elves",
        repeatable: false,
      })),
  ];
  const cls: ContentEntry = {
    kind: "class",
    name,
    id: classRef,
    progression: rows,
    subclassOptions: [],
    summary: [],
    warnings: [],
    tags: ["calling", "class", "keepers-elven-rings"],
    provenance: { book, pages: [{ start: 143, end: 146 }], sectionPath: path },
    body: paragraphs(
      prose.culture,
      prose.eligibility,
      prose.introParagraph,
      hitPoints,
      prose.chooser,
      virtue,
      masteryParagraph,
    ),
    links: [
      ...fixed.map((e) => ({
        role: "grants-feature",
        name: e.name,
        target: e.id,
        note: String(e.kind === "feature" && e.featureOf?.level),
      })),
      ...all.map((e) => ({ role: "mentions", name: e.name, target: e.id })),
    ],
    automation: {
      enabled: true,
      payload: [
        { key: "hitDie", value: `d${die![1]}` },
        { key: "maxLevel", value: 10 },
        {
          key: "prerequisites",
          value: {
            elvenCulture: true,
            minCharacterLevel,
            maxCharacterLevel,
            multiclass: true,
            page: 143,
          },
        },
        { key: "characterAdvancement", value: characterAdvancement },
        { key: "proficiencies", value: { skills: ["Old Lore"] } },
        { key: "choices", value: choices },
      ],
    },
  };
  return [cls, ...fixed, ...options, ...masteries];
}
