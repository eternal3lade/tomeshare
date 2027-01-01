/**
 * @tomeshare/profiles — Book-specific extraction profiles.
 * Pure data-in/data-out: input is the flow contract (src/flow.ts), output is
 * intermediate-schema content. No PDF.js, no Foundry.
 */
export { assembleKeepers } from "./keepers/assemble.js";
export { assembleEriador } from "./eriador/assemble.js";
export { assembleSarumanTrials } from "./trials-saruman/assemble.js";
export { actors as sarumanTrialsActors } from "./trials-saruman/actors.js";
export { rollTables as sarumanTrialsTables } from "./trials-saruman/tables.js";
export { journals as sarumanTrialsJournals } from "./trials-saruman/journals.js";
export const PACKAGE_NAME = "@tomeshare/profiles";
export const PHASE = "0";
export { extractReferenceJournals } from "./lotr-core/reference.js";
export { extractPatronEntries } from "./lotr-core/patrons.js";
export { extractReferenceTables } from "./lotr-core/reference-tables.js";

export type { FlowBlock, FlowBlockKind, FlowPage, Flow } from "./flow.js";
export {
  reglueLines,
  repairSpacing,
  splitBulletItems,
  toDisplayName,
} from "./text.js";
export {
  alphaFold,
  auditCoverage,
  blockKey,
  classifyLayout,
  detectTextDefects,
  normalizeText,
  type BlockRef,
  type ClaimedEntry,
  type ClaimSource,
  type CoverageOptions,
  type CoverageReport,
  type DefectCode,
  type LayoutClass,
  type UnclaimCluster,
} from "./coverage.js";
export {
  extractCommonVirtues,
  LOTR_VIRTUE_SECTIONS,
  LOTR_VIRTUE_INLINE_REGIONS,
  type ExtractedVirtue,
  type ExtractResult,
  type VirtueInlineRegion,
} from "./lotr-core/common-virtues.js";
export {
  assembleAdversaries,
  assembleHeroicCultures,
  assembleVirtues,
  syntheticTables,
  type AssembleOpts,
} from "./lotr-core/assemble.js";
export {
  extractHeroicCultures,
  type CultureExtractResult,
  type ExtractedCulture,
  type CultureOpts,
} from "./lotr-core/heroic-cultures.js";
export {
  extractAdversaries,
  type AdversaryExtractResult,
  type AdversaryOpts,
  type ExtractedAdversary,
} from "./lotr-core/adversaries.js";
export {
  extractCallings,
  extractMultipleCallings,
  assembleCallings,
  assembleProgression,
  type CallingsResult,
  type ExtractCallingsOpts,
  type MultipleCallingsResult,
} from "./lotr-core/callings.js";
export {
  extractCrafts,
  assembleCrafts,
  type CraftsResult,
  type ExtractCraftsOpts,
} from "./lotr-core/crafts.js";
export { detectRewardTables, type RewardTable } from "./lotr-core/rewards.js";
export {
  backgroundEntries,
  extractBackgrounds,
  extractBackgroundsFromFlow,
  parseBackgroundLabels,
  type BackgroundEntriesOptions,
  type BackgroundSuggestion,
  type FlowBackground,
} from "./lotr-core/backgrounds.js";
export {
  scanEquipmentTables,
  type DetectedTable,
  type EquipmentCategory,
  type EquipmentScan,
  type EquipmentUnit,
  type TableCategory,
} from "./equipment/rules.js";
export {
  equipmentUnitsToEntries,
  unitToEntry,
  type UnitToEntryOptions,
} from "./equipment/entries.js";
