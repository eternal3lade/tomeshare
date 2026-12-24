import { existsSync } from "node:fs";
import { expect, it, describe } from "vitest";
import { ContentEntrySchema } from "@tomeshare/schema";
import type { Flow } from "../flow.js";
import { calling } from "./calling.js";
const o = { fingerprint: "a".repeat(64), bookTitle: "Test", edition: "test" };
it("rejects truncated layouts", () =>
  expect(() => calling({ flow: [] }, o)).toThrow(/Elf-lord/));
describe("keepers Elf-lord against the real fixed flow", () => {
  const candidates = [
    process.env.KEEPERS_FLOW,
    // The analyzer-fixed flow (flow.mjs output, verified per
    // P26.2-analyzer-regression.md): the hyphen-corruption fixes make the
    // "ELF-WARRIOR"-style anchors tight again, so this profile parser is
    // pinned against the fixed flow, not the corrupted P25 snapshot.
    "../TomeShare-workspace/P25-keepers/flow2/flow.json",
  ].filter((p): p is string => Boolean(p));
  const flowPath = candidates.find((p) => existsSync(p));
  it.skipIf(!flowPath)(
    "keeps post-10 advancement distinct from calling levels and choices distinct from grants",
    async () => {
      const { readFile } = await import("node:fs/promises");
      const flow = JSON.parse(
        await readFile(flowPath as string, "utf8"),
      ) as Flow;
      const entries = calling(flow, o).map((e) => ContentEntrySchema.parse(e));
      const cls = entries[0];
      if (cls?.kind !== "class") throw Error("missing class");
      // Full inventory: class + Elf-lord class features + capstone + 5 Elven-mastery options.
      const featureNames = entries
        .filter((e) => e.kind === "feature")
        .map((e) => e.name)
        .sort();
      expect(featureNames).toEqual([
        "Body Mastery",
        "Calling Mastery",
        "Craft Mastery",
        "Elf-warrior",
        "Elven-craft",
        "Elven-wise",
        "Elvish Vitality",
        "Foe of the Dark Lord",
        "Light of the Two Trees",
        "Lord of the Eldar",
        "Mind-pictures",
        "Quicker than Sight",
        "Radiance of the Stars",
        "See the Unseen",
        "Senses Mastery",
        "Skill Mastery",
        "Wrath Revealed",
      ]);
      expect(cls.provenance.pages).toEqual([{ start: 143, end: 146 }]);
      expect(cls.progression.map((p) => p.level)).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
      ]);
      expect(
        cls.links.filter((l) => l.role === "grants-feature").map((l) => l.name),
      ).toEqual(["Elven-wise", "Lord of the Eldar"]);
      const fields = Object.fromEntries(
        cls.automation.payload.map((p) => [p.key, p.value]),
      );
      expect(fields.prerequisites).toMatchObject({
        elvenCulture: true,
        minCharacterLevel: 11,
        maxCharacterLevel: 20,
        multiclass: true,
      });
      // Character levels 11-20 use the hero progression, distinct from the 1-10 calling table.
      expect(fields.characterAdvancement).toEqual([
        { level: 11, xp: 85000, proficiencyBonus: 4 },
        { level: 12, xp: 100000, proficiencyBonus: 4 },
        { level: 13, xp: 120000, proficiencyBonus: 5 },
        { level: 14, xp: 140000, proficiencyBonus: 5 },
        { level: 15, xp: 165000, proficiencyBonus: 5 },
        { level: 16, xp: 195000, proficiencyBonus: 5 },
        { level: 17, xp: 225000, proficiencyBonus: 6 },
        { level: 18, xp: 265000, proficiencyBonus: 6 },
        { level: 19, xp: 305000, proficiencyBonus: 6 },
        { level: 20, xp: 355000, proficiencyBonus: 6 },
      ]);
      expect(fields.hitDie).toBe("d8");
      expect(JSON.stringify(cls.body)).toContain("1d8");
      expect(
        fields.choices
          .filter((c: { targets?: string[] }) => c.targets)
          .map((c: { targets?: string[] }) => [c.level, c.targets.length]),
      ).toEqual([
        [1, 10],
        [3, 10],
        [5, 10],
        [7, 10],
        [9, 10],
        [8, 5],
      ]);
      for (const c of fields.choices)
        for (const id of c.targets ?? [])
          expect(entries.some((e) => e.id === id)).toBe(true);
      // Feature bodies carry their own text only — cross-column and cross-page spillover must not leak.
      const body = (name: string) =>
        JSON.stringify(entries.find((e) => e.name === name)?.body);
      expect(body("Mind-pictures")).toContain("telepathically");
      expect(body("Mind-pictures")).toContain("illusion");
      expect(body("Wrath Revealed")).not.toContain("telepathically");
      expect(body("Wrath Revealed")).toContain("bonus action");
      expect(body("Wrath Revealed")).toContain("Undead have disadvantage");
      expect(body("Elf-warrior")).toContain("turn the d20 roll into a 20");
      expect(body("Elven-wise")).toContain("Old Lore");
      expect(body("Elven-wise")).not.toContain("illusion");
      expect(body("Light of the Two Trees")).toContain("necrotic and radiant");
      expect(body("Light of the Two Trees")).not.toContain("HIT DICE");
      expect(body("Lord of the Eldar")).toContain("greatest of the Eldar");
      expect(body("Lord of the Eldar")).toContain("maximum of 24");
      expect(body("Calling Mastery")).toContain("Captain");
      expect(body("Calling Mastery")).toContain("Scholar");
      expect(body("Calling Mastery")).toContain("Warden");
      expect(body("Body Mastery")).toContain("death saving throws");
      expect(body("Senses Mastery")).toContain("blindsight");
      expect(body("Skill Mastery")).toContain("ability check");
    },
  );
});
