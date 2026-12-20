/**
 * @tomeshare/foundry-adapter — schema → native Foundry document payloads.
 * Pure data: no Foundry APIs here; the module app performs all calls.
 */
export const PACKAGE_NAME = "@tomeshare/foundry-adapter";
export const PHASE = "0";

export { escapeHtml, sanitizeHtml } from "./html.js";
export { blocksToHtml } from "./render.js";
export {
  FLAG_KEY,
  MAPPER_VERSION,
  planImport,
  planIndex,
  mapEntry,
  mapEntries,
  formatCitation,
  type DocumentPayload,
  type ExistingDoc,
  type ImportPlan,
  type TomeshareFlags,
} from "./map.js";
export { mapCulture, type CultureOptions } from "./culture.js";
export { mapEquipmentEntry, type EquipmentMapping } from "./equipment.js";
export { mapBackgroundEntry } from "./backgrounds.js";
export { mapRewardTable } from "./rewards.js";
