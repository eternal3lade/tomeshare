import { describe, expect, it } from "vitest";
import { ContentEntrySchema } from "@tomeshare/schema";
import { mapEntry } from "./map.js";

function mapped(mode: string, toHit: string, damage: string) {
  const entry = ContentEntrySchema.parse({
    id: "1234567890123456",
    kind: "adversary",
    name: "Synthetic Sentinel",
    scores: { str: 20, dex: 8 },
    stats: { challenge: "12" },
    traits: [],
    body: [],
    provenance: {
      book: { fingerprint: "a".repeat(64) },
      pages: [{ start: 1 }],
      sectionPath: [],
    },
    attacks: [
      {
        name: "Test strike",
        toHit,
        damage,
        body: [
          {
            type: "paragraph",
            text: `${mode} Weapon Attack: ${toHit} to hit. Hit : ${damage}.`,
          },
        ],
      },
    ],
  });
  type Activity = {
    _id: string;
    attack: { type: { value: string }; bonus: string };
    damage: { parts: [{ denomination: number; bonus: string }] };
  };
  const { items } = mapEntry(entry, "b".repeat(16))!.data as {
    items: { system: { activities: Record<string, Activity> } }[];
  };
  return Object.values(items[0]?.system.activities ?? {});
}

describe("native NPC attacks", () => {
  it("uses printed totals, not ability, CR, average or conditional damage", () => {
    const [act] = mapped(
      "Melee",
      "+4",
      "8 (2d6 + 1) slashing damage plus 3 (1d6) fire damage. On a failed save take 2d8 cold damage",
    );
    expect(act).toMatchObject({
      type: "attack",
      attack: {
        flat: true,
        ability: "none",
        bonus: "4",
        type: { value: "melee", classification: "weapon" },
      },
      damage: {
        includeBase: false,
        parts: [
          { number: 2, denomination: 6, bonus: "1", types: ["slashing"] },
          { number: 1, denomination: 6, bonus: "", types: ["fire"] },
        ],
      },
    });
  });
  it("separates ranged, melee and two-handed melee without stacking alternatives", () => {
    const acts = mapped(
      "Melee or Ranged",
      "−2",
      "3 (1d8 − 1) piercing damage, or 4 (1d10 - 1) piercing damage if used with two hands in melee",
    );
    expect(
      acts
        .map((a) => [
          a.attack.type.value,
          a.attack.bonus,
          a.damage.parts[0].denomination,
          a.damage.parts[0].bonus,
        ])
        .sort(),
    ).toEqual([
      ["melee", "-2", 10, "-1"],
      ["melee", "-2", 8, "-1"],
      ["ranged", "-2", 8, "-1"],
    ]);
    expect(new Set(acts.map((a) => a._id)).size).toBe(3);
    for (const act of acts) expect(act._id).toMatch(/^[a-zA-Z0-9]{16}$/);
  });
  it("retains zero and explicit fixed damage", () => {
    expect(mapped("Ranged", "+0", "1 piercing damage")[0]).toMatchObject({
      attack: { bonus: "0" },
      damage: {
        parts: [
          { custom: { enabled: true, formula: "1" }, types: ["piercing"] },
        ],
      },
    });
  });
  it.each([
    ["Melee", "", "1d6 cold damage"],
    ["Melee", "+4", "7 (1d8 + ?) force damage"],
    ["Unknown", "+3", "2d6 fire damage"],
    ["Ranged", "+1", "on a failed save 3d6 fire damage"],
  ])("does not guess %s %s %s", (mode, hit, damage) => {
    // An unparseable attack line may keep the item as a plain action feat
    // (utility activity), but never a guessed attack activity.
    expect(mapped(mode, hit, damage).filter((a) => "attack" in a)).toEqual([]);
  });
});
