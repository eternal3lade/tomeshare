/**
 * P12 Rewards native Foundry adapter mapping: maps detected RewardTables
 * to Foundry RollTable document payloads.
 */
import type { RewardTable } from "@tomeshare/profiles";
import { sanitizeHtml } from "./html.js";

export function mapRewardTable(
  table: RewardTable,
  bundleId: string,
  flags: Record<string, unknown> = {},
): { documentType: "RollTable"; data: Record<string, unknown> } {
  const results = table.headers.map((h: string, i: number) => ({
    description: sanitizeHtml(h),
    range: [i + 1, i + 1] as [number, number],
    weight: 1,
    type: "text",
  }));
  void bundleId;
  return {
    documentType: "RollTable",
    data: {
      name: table.title,
      formula: `1d${Math.max(1, table.rows || results.length)}`,
      results,
      flags,
    },
  };
}
