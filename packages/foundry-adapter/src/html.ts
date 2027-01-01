/**
 * HTML safety for imported text.
 *
 * Schema text leaves are HTML strings from a restricted subset. The adapter is
 * the sanitization boundary: it escapes EVERYTHING, then re-enables only the
 * allowlisted tags (attributes are dropped, except colspan/rowspan on table
 * cells). This makes the output safe by construction without a DOM library —
 * the input is bounded, schema-validated text.
 */

const ALLOWED_TAGS = new Set([
  "b",
  "i",
  "em",
  "strong",
  "p",
  "br",
  "ul",
  "ol",
  "li",
  "h2",
  "h3",
  "h4",
  "table",
  "tbody",
  "thead",
  "tr",
  "td",
  "th",
  "blockquote",
]);
const CELL_TAGS = new Set(["td", "th"]);

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Sanitize an HTML fragment to the allowed subset (all attributes dropped except cell spans). */
export function sanitizeHtml(html: string): string {
  let out = escapeHtml(html);
  out = out.replace(
    /&lt;(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s[^&]*?)?)\/?&gt;/g,
    (_m, close: string, tag: string, attrs: string) => {
      const lower = tag.toLowerCase();
      if (!ALLOWED_TAGS.has(lower)) return _m; // stays escaped = inert text
      let attrOut = "";
      if (CELL_TAGS.has(lower)) {
        for (const m of attrs.matchAll(
          /\b(colspan|rowspan)\s*=\s*["']?(\d+)["']?/gi,
        )) {
          attrOut += ` ${m[1]!.toLowerCase()}="${m[2]}"`;
        }
      }
      return `<${close}${lower}${attrOut}>`;
    },
  );
  return out;
}
