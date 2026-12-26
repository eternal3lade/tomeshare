import { describe, expect, it } from "vitest";
import type { RewardTable } from "@tomeshare/profiles";
import { mapRewardTable } from "./rewards.js";

describe("mapRewardTable (P12)", () => {
  it("maps a RewardTable to a RollTable document payload", () => {
    const table: RewardTable = {
      title: "INVENTED TREASURE TABLE",
      page: 42,
      pages: [42],
      headers: ["Column A", "Column B"],
      rows: 10,
      format: "numeric_range",
    };
    const payload = mapRewardTable(table, "b".repeat(16), {
      tomeshare: { table: true },
    });
    expect(payload.documentType).toBe("RollTable");
    expect(payload.data.name).toBe("INVENTED TREASURE TABLE");
    expect(payload.data.formula).toBe("1d10");
    expect(payload.data.results).toHaveLength(2);
  });
});
