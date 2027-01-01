import { stableId } from "@tomeshare/core";
import type { ContentEntry } from "@tomeshare/schema";
import type { FlowBlock, FlowPage } from "../flow.js";
import type { AssembleOpts } from "./assemble.js";

type Journal = Extract<ContentEntry, { kind: "journal" }>;
const numberLabel = (n: number) => String(n).padStart(3, "0");

function journal(
  o: AssembleOpts,
  name: string,
  page: number,
  sectionPath: string[],
  tag: string,
): Journal {
  return {
    kind: "journal",
    name,
    id: stableId(o.fingerprint, "journal", name),
    tags: ["reference", "gm-only", tag],
    provenance: {
      book: {
        fingerprint: o.fingerprint,
        title: o.bookTitle,
        edition: o.edition,
      },
      pages: [{ start: page }],
      sectionPath,
    },
    body: [],
    summary: [],
    warnings: [],
    automation: { enabled: false, payload: [] },
    links: [],
  };
}

function link(from: Journal, to: ContentEntry, role: "reference" | "optional") {
  from.links.push({ role, name: to.name, target: to.id });
}

/** One anchor per physical PDF page, even for spreads. Preserve the layout
 * engine's reading order and merged paragraphs, including small print. */
export function extractReferenceJournals(
  flow: readonly FlowPage[],
  o: AssembleOpts,
  canonical: readonly ContentEntry[] = [],
): Journal[] {
  const pages = new Map<number, FlowBlock[]>();
  for (const { page, blocks } of [...flow].sort(
    (a, b) => a.page - b.page || a.half - b.half,
  )) {
    const lines = blocks.filter((b) => b.text.trim());
    if (lines.length) pages.set(page, [...(pages.get(page) ?? []), ...lines]);
  }
  const first = pages.keys().next().value;
  if (first === undefined) return [];
  const index = journal(o, "Reference index", first, ["Reference"], "index");
  const result: Journal[] = [index];
  let hub: Journal | undefined;
  let previous: Journal | undefined;
  let chapter = "000 Front matter";
  for (const [page, blocks] of pages) {
    // The 25pt opener can span two lines. 24pt and 33pt headings are sections.
    const title = blocks
      .filter((b) => b.kind === "heading" && b.size === 25)
      .map((b) => b.text.trim())
      .join(" ");
    if (title) chapter = `${numberLabel(page)} ${title}`;
    if (!hub || title) {
      hub = journal(o, chapter, page, ["Reference", chapter], "chapter");
      result.push(hub);
      link(index, hub, "reference");
      link(hub, index, "optional");
    }
    const heading = blocks.find(
      (b) => b.kind === "heading" || b.kind === "subhead",
    );
    const name =
      `p. ${numberLabel(page)}` +
      (heading ? ` — ${title || heading.text.trim()}` : "");
    const entry = journal(o, name, page, ["Reference", chapter, name], "page");
    entry.body = blocks.map(({ kind, text }) =>
      kind === "heading" || kind === "subhead"
        ? { type: "heading", level: kind === "heading" ? 2 : 3, text }
        : { type: "paragraph", text },
    );
    link(hub, entry, "reference");
    link(entry, hub, "optional");
    if (previous) {
      link(previous, entry, "optional");
      link(entry, previous, "optional");
    }
    previous = entry;
    // Link by source span rather than guessing from mentions in prose.
    for (const record of canonical) {
      if (
        record.provenance.book.fingerprint === o.fingerprint &&
        record.provenance.pages.some(
          ({ start, end }) => page >= start && page <= (end ?? start),
        )
      )
        link(entry, record, "reference");
    }
    result.push(entry);
  }
  return result;
}
