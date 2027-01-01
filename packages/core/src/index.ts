/**
 * @tomeshare/core — Extraction engine. Foundry-independent.
 * Stable identity + orchestration. Phase 0: stable IDs (DL-005).
 */
export const PACKAGE_NAME = "@tomeshare/core";
export const PHASE = "0";

export { bundleId, normalizeName, stableId } from "./id.js";
export { assignIds, keyedId, keyedIdFromBase } from "./identity.js";
export type { CollisionError, IdentityInput } from "./identity.js";
export { chunkId, libraryKey, planChunks, selectChunks } from "./manifest.js";
export { parseInventory, reconcile } from "./inventory.js";
export type {
  FidelityTarget,
  FamilyReport,
  Inventory,
  InventoryUnit,
  ProducedRun,
  ProducedUnit,
  ReconcileDetail,
  ReconcileError,
  ReconcileResult,
  UnitDisposition,
} from "./inventory.js";
