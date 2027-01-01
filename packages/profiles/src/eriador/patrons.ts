/**
 * P32 "Ruins of Eriador" patron profile — Saruman (p.48 box).
 *
 * Unlike the Core Rulebook's appendix patrons, this book prints its single
 * patron as a boxed start-of-adventure table: the heading `SARUMAN AS A
 * PATRON` is a BODY size-9 block (not a heading kind), the row header
 * `FAVOURED FELLOWSHIP / PATRON CALLINGS POINTS ADDITIONAL ADVANTAGE`
 * prints as two sz7 lines, and the single row arrives as one sz8 block
 * whose columns were merged by the analyzer and interleaved column-wise
 * with the AGENDA feature box on the right:
 *
 *   Saruman | Scholar, | +0 | The Voice of Wisdom.
 *   — | Treasure Hunter | — | tion), or Charisma (Persuasion) check.
 *
 * The FAVOURED CALLINGS value is parsed points-token-first, exactly as
 * lotr-core/patrons.ts does for wrapped rows like "Scholar, Treasure +2
 * Hunter": strip the lone signed token, then match the printed Callings.
 * The row carries no per-Calling values — the only printed value is the
 * `+0` FELLOWSHIP POINTS token that sits inside the callings cell — so
 * both favoured callings carry that printed value. The AGENDA box text is
 * rejoined by column: the sz8 block holds the AGENDA column plus the
 * "Study the arts of the Enemy" sidebar merged line-by-line; the feature
 * text's wrapped tail ("tion), or Charisma (Persuasion) check.") survives
 * inside the table row block after the advantage marker. The `AS A PATRON`
 * prose block (x≈74 y≈589) is the patron description, kept verbatim.
 *
 * Emitted as one `feature` ContentEntry tagged `patron`, the same shape
 * lotr-core/patrons.ts emits (kind/name/tags/body paragraphs).
 */
import { stableId } from "@tomeshare/core";
import type { ContentEntry } from "@tomeshare/schema";
import type { Flow, FlowBlock, FlowPage } from "../flow.js";
import type { AssembleOpts } from "../lotr-core/assemble.js";

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** The six printed Callings, ordered so multi-word terms win first. */
const CALLING_RE =
  /treasure hunter|captain|champion|messenger|scholar|warden/gi;
const titleCase = (s: string) =>
  s
    .toLowerCase()
    .split(" ")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");

/** A lone signed/unsigned number standing alone in the row text. */
const POINTS_RE = /(?:^|\s)(\+\d+|\d{1,2})(?=\s|$)/;
const POINTS_RE_G = /(?:^|\s)(\+\d+|\d{1,2})(?=\s|$)/g;

const BOX_HEAD = "SARUMAN AS A PATRON";
const TABLE_HEAD =
  "FAVOURED FELLOWSHIP PATRON CALLINGS POINTS ADDITIONAL ADVANTAGE";
const ADVANTAGE = "The Voice of Wisdom";
/** The right-hand sidebar merged into the AGENDA feature column. */
const SIDEBAR = ["Study the arts", "of the Enemy, research Ring-lore."];

function rowOf(blocks: FlowBlock[]) {
  return blocks.find(
    (b) =>
      b.kind === "body" &&
      b.size === 8 &&
      clean(b.text).startsWith("Saruman ") &&
      clean(b.text).includes(ADVANTAGE),
  );
}

/** The AGENDA feature text, rejoined from the sz8 column block (minus the
 * merged sidebar) plus the wrapped tail carried in the table row block. */
function agendaText(blocks: FlowBlock[], row: FlowBlock): string | undefined {
  const head = blocks.find((b) => clean(b.text).startsWith("AGENDA"));
  const body = blocks.find(
    (b) =>
      b.kind === "body" &&
      b.size === 8 &&
      clean(b.text).startsWith("You can spend a Fellowship point"),
  );
  if (!head || !body) return undefined;
  let text = clean(body.text);
  for (const frag of SIDEBAR) {
    const at = text.indexOf(frag);
    if (at < 0) return undefined;
    text = (text.slice(0, at) + text.slice(at + frag.length)).replace(
      /\s+/g,
      " ",
    );
  }
  // The row block carries the advantage cell's wrapped tail after the
  // marker; strip the merged callings column from the tail.
  const after = clean(row.text).split(ADVANTAGE + ".")[1];
  if (!after) return undefined;
  const tail = after.replace(/treasure hunter/i, "").trim();
  // The column break hyphenated "Intimida-tion" across the two blocks.
  if (/-\s*$/.test(text)) text = text.replace(/-\s*$/, "");
  return clean(text + tail);
}

export function extractPatronEntries(
  flow: Flow | readonly FlowPage[],
  o: AssembleOpts,
): ContentEntry[] {
  const pages = "flow" in flow ? flow.flow : (flow as readonly FlowPage[]);
  for (const { page, blocks } of pages) {
    // Guard: the printed p.48 box anchors (heading block + table header).
    const box = blocks.find(
      (b) => b.kind === "body" && b.size === 9 && clean(b.text) === BOX_HEAD,
    );
    if (!box) continue;
    if (!blocks.some((b) => clean(b.text) === TABLE_HEAD)) continue;
    const row = rowOf(blocks);
    if (!row) continue;
    const raw = clean(row.text);
    const points = raw.match(POINTS_RE)?.[1];
    if (points === undefined) continue;
    // Points token first: strip it so a wrapped callings column rejoins.
    const joined = raw.replace(POINTS_RE_G, "");
    const callings: string[] = [];
    for (const m of joined.matchAll(CALLING_RE)) callings.push(titleCase(m[0]));
    const unique = [...new Set(callings)];
    if (!unique.includes("Scholar") || !unique.includes("Treasure Hunter"))
      continue;

    // The AS A PATRON prose (x≈74 y≈589) — the patron description.
    const prose = blocks.find(
      (b) =>
        b.kind === "body" &&
        b.size === 9 &&
        clean(b.text).startsWith(BOX_HEAD + " ") &&
        b.x < 110,
    );
    if (!prose) continue;
    const agenda = agendaText(blocks, row);
    if (!agenda) continue;

    const body = [
      { type: "paragraph" as const, text: clean(prose.text) },
      { type: "paragraph" as const, text: `${ADVANTAGE} (AGENDA): ${agenda}` },
      {
        type: "paragraph" as const,
        text: `FAVOURED CALLINGS: ${unique.join(", ")}`,
      },
      { type: "paragraph" as const, text: `FELLOWSHIP POINTS: ${points}` },
    ];
    const name = "Saruman";
    const tags = [
      "patron",
      `fellowship-bonus:${points.replace("+", "")}`,
      ...unique.map((c) => `favoured-calling:${c}`),
      "eriador",
    ];
    return [
      {
        id: stableId(o.fingerprint, "feature", name),
        kind: "feature" as const,
        name,
        summary: [],
        body,
        tags,
        provenance: {
          book: {
            fingerprint: o.fingerprint,
            title: o.bookTitle,
            edition: o.edition,
          },
          pages: [{ start: page }],
          sectionPath: ["patron", name],
        },
        warnings: [],
      } as unknown as ContentEntry,
    ];
  }
  return [];
}
