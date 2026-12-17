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
};

export type FlowPage = {
  page: number;
  half: number;
  width: number;
  height: number;
  bodySize: number;
  blocks: FlowBlock[];
};

export type Flow = { flow: FlowPage[] };
