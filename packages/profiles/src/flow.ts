/**
 * Flow contract — the reading-order document produced by the local layout
 * analyzer (`packages/pdf/layout.mjs --flow`). This is the boundary between
 * PDF-specific extraction and book profiles: profiles never see PDF.js.
 *
 * Coordinates are PDF user-space points; y increases upward. `size` is the max
 * font size on the line, `bodySize` the dominant body size of the half-page.
 * A block of kind "body"/"small" is one text line (paragraph re-assembly is
 * the profile's job; the analyzer's merge is best-effort and may leave lines
 * separate).
 */
export type FlowBlockKind = "heading" | "subhead" | "body" | "small";

/**
 * An isolated ALL-CAPS text run preserved from the item layer (P20). Entry
 * names such as run-in virtue headings survive only as separate ALL-CAPS text
 * items and disappear into `text` once lines are merged into blocks; runs are
 * recorded verbatim (any all-caps run, including emphasis words) so semantic
 * gating — size >= bodySize + 0.4, section context — is profile work.
 */
export type FlowCapsRun = { text: string; size: number; x: number; y: number };

export type FlowBlock = {
  kind: FlowBlockKind;
  /** Column index within the half-page (reading order). */
  col: number;
  /** Baseline y of the block's first line (up = larger). */
  y: number;
  /** Left edge x (relative to the half-page). */
  x: number;
  size: number;
  text: string;
  /** ALL-CAPS item runs inside a body/small block, in reading order. */
  capsRuns?: FlowCapsRun[];
};

export type FlowPage = {
  page: number;
  half: number;
  width: number;
  height: number;
  bodySize: number;
  blocks: FlowBlock[];
  /**
   * P34 additive: extractor-produced image payloads for this physical page
   * (embedded maps rendered by the sidecar extractor). Attached to the first
   * half-page entry only; absent when the flow was produced without images.
   */
  images?: FlowImage[];
};

/** A self-contained rendered image (data URI) carried beside the text flow. */
export type FlowImage = {
  page: number;
  name: string;
  mime: string;
  bytes: number;
  dataUrl: string;
};

export type Flow = { flow: FlowPage[] };
