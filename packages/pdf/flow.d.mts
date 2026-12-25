// Minimal typings for the plain-JS analyzer (P25.0: exported helpers used by
// tests). Only the surface consumed outside the package is declared.
export interface FlowItem {
  str: string;
  x: number;
  y: number;
  w: number;
  size: number;
}
export function spacedLetters(
  items: Array<Pick<FlowItem, "str" | "x" | "w">>,
): boolean;
export function joinItems(
  items: Array<Pick<FlowItem, "str" | "x" | "w">>,
): string;
export interface FlowBlock {
  kind: string;
  text: string;
  size?: number;
  x?: number;
  y?: number;
}
export interface FlowHalfPage {
  page: number;
  half: number;
  bodySize?: number;
  blocks: FlowBlock[];
}
export function readFlow(
  doc: unknown,
  opts?: {
    onlyPages?: number[];
    writeOverlay?: unknown;
    onPage?: (p: number, n: number) => void;
  },
): Promise<{ results: unknown[]; flow: FlowHalfPage[]; repeated: unknown[] }>;
export function stripMarginFurniture(items: FlowItem[]): FlowItem[];
