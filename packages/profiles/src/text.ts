/**
 * Text repair utilities for PDF-extracted prose.
 *
 * Justified PDFs place inter-word spaces as kerning offsets, not literal
 * spaces, so extracted lines lose spaces in unpredictable places
 * ("adventurer's" + "arsenal" → "adventurer'sarsenal", "future.♦ You").
 * These repairs are conservative: they only insert spaces at positions where
 * a space is near-certain, and never delete or rewrite text.
 */

/** Insert spaces at common glue artifacts (sentence and word boundaries). */
export function repairSpacing(text: string): string {
  let t = text;
  // sentence glue: punctuation immediately followed by a letter
  t = t.replace(/([.!?:;])(?=[A-Za-z])/g, "$1 ");
  // word glue: lowercase directly followed by Capitalized ("'sarsenal" style)
  t = t.replace(/(?<=[a-z])(?=[A-Z][a-z])/g, " ");
  // diamond bullets: normalize surrounding spacing ("future.♦You" / "practice; ♦ Cultural")
  t = t.replace(/(?<!^)\s*([♦•●])\s*/g, " $1 ");
  // collapse runs of spaces introduced above
  t = t.replace(/[ \t]{2,}/g, " ");
  return t.trim();
}

/**
 * Re-glue extracted lines of one paragraph.
 * Lines are joined with a space; a line ending in a word-final hyphen is
 * de-hyphenated into the next line (layout.mjs already attempts this, this is
 * a safety net).
 */
export function reglueLines(lines: string[]): string {
  let out = "";
  for (const raw of lines) {
    const l = raw.trim();
    if (!l) continue;
    if (!out) {
      out = l;
      continue;
    }
    if (/[\w'’-]$/.test(out) && /^[a-z]/.test(l)) {
      // possible hyphenation split or unspaced wrap
      if (out.endsWith("-")) out = out.slice(0, -1) + l;
      else out = out + " " + l;
    } else {
      out = out + " " + l;
    }
  }
  return out;
}

/** Split a flowing virtue text into an intro and its "♦" bullet items. */
export function splitBulletItems(text: string): {
  intro: string;
  items: string[];
} {
  const parts = text
    .split(/(?=[♦•●])/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return { intro: "", items: [] };
  const first = parts[0]!;
  if (/^[♦•●]/.test(first)) return { intro: "", items: parts.map(stripBullet) };
  return { intro: first, items: parts.slice(1).map(stripBullet) };
}

function stripBullet(s: string): string {
  return s
    .replace(/^[♦•●]\s*/, "")
    .replace(/\s*[♦•●]\s*$/, "")
    .trim();
}

/**
 * Display name from an extracted ALL-CAPS or Title-Cap segment.
 * "DOUR-HANDED" → "Dour-Handed"; "Iron Will" is returned unchanged.
 */
export function toDisplayName(segment: string): string {
  const trimmed = segment.trim().replace(/\s+/g, " ");
  if (!/^[A-Z][A-Z'’\- ]+$/.test(trimmed)) return trimmed;
  return trimmed
    .toLowerCase()
    .split(/([ -])/)
    .map((part) =>
      /^[a-z]/.test(part) ? part[0]!.toUpperCase() + part.slice(1) : part,
    )
    .join("");
}
