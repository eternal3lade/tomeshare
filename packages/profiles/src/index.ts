/**
 * @tomeshare/profiles — Book-specific extraction profiles.
 * Pure data-in/data-out: input is the flow contract (src/flow.ts), output is
 * intermediate-schema content. No PDF.js, no Foundry.
 */
export const PACKAGE_NAME = "@tomeshare/profiles";
export const PHASE = "0";

export type { FlowBlock, FlowBlockKind, FlowPage, Flow } from "./flow.js";
export {
  reglueLines,
  repairSpacing,
  splitBulletItems,
  toDisplayName,
} from "./text.js";
export {
  extractCommonVirtues,
  type ExtractedVirtue,
  type ExtractResult,
} from "./lotr-core/common-virtues.js";
