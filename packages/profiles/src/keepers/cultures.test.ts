import { expect, it } from "vitest";
import { cultures } from "./cultures.js";
import type { Flow } from "../flow.js";
it("keeps prerequisite links distinct from culture membership and carries wrapped rules", () => {
  const entries = cultures(
    fixture(
      [136, "High Elves"],
      [138, "Virtues of the High Elves"],
      [138, "ARTIFICER OF EREGION Prerequisite: Hand-craft A rule."],
      [138, "Next rule."],
      [139, "Wood-elves"],
    ),
    opts,
  );
  const v = entries.find((e) => e.name === "Artificer of Eregion");
  expect(v).toMatchObject({
    tags: expect.arrayContaining([
      "virtue",
      "cultural",
      "section:virtues of the high elves",
    ]),
    links: expect.arrayContaining([
      { role: "prerequisite", name: "Hand-craft" },
    ]),
  });
});
const opts = { fingerprint: "a".repeat(64), bookTitle: "Test", edition: "One" };
function fixture(...rows: [number, string][]): Flow {
  return {
    flow: rows.map(([page, text]) => ({
      page,
      half: 0,
      width: 600,
      height: 800,
      bodySize: 8.5,
      blocks: [
        {
          kind:
            text === "High Elves" || text === "Wood-elves" ? "heading" : "body",
          size: text.endsWith("elves") || text === "High Elves" ? 33 : 9,
          x: 10,
          y: 500,
          col: 0,
          text,
        },
      ],
    })),
  };
}
it("builds linked traits and background fields without granting background skills to the culture", () => {
  const entries = cultures(
    fixture(
      [136, "High Elves"],
      [137, "C u l tura l T raits"],
      [
        137,
        "Ability Score Increase. Your Intelligence score increases by 2, and another ability score of your choice increases by 1. Extra Language. You can speak, read, and write Testish, a language. Standard of Living. Modest.",
      ],
      [137, "B ackgrounds"],
      [
        137,
        "TEST PILOT A story. Skill Proficiencies: Fly, Land Tool Proficiencies: A kit Distinctive Features: Keen, Swift",
      ],
    ),
    opts,
  );
  const bg = entries.find((e) => e.name === "Test Pilot");
  expect(bg).toMatchObject({
    skillProficiencies: ["Fly", "Land"],
    toolProficiencies: ["A kit"],
    tags: expect.arrayContaining(["backgrounds"]),
  });
  expect(entries.find((e) => e.name === "High Elves")).toMatchObject({
    skillProficiencies: [],
    relationships: expect.arrayContaining([
      expect.objectContaining({ entryId: bg?.id }),
    ]),
    body: expect.arrayContaining([
      {
        type: "definition",
        term: "Languages",
        text: "You can speak, read, and write Testish, a language.",
      },
      expect.objectContaining({
        term: "Ability Score Increase",
        text: expect.stringContaining(". Then, increase"),
      }),
    ]),
  });
});
function flow2(...rows: [number, string][]): Flow {
  return {
    flow: rows.map(([page, text]) => ({
      page,
      half: 0,
      width: 600,
      height: 800,
      bodySize: 8.5,
      blocks: [
        {
          kind:
            text === "High Elves" || text === "Wood-elves" ? "heading" : "body",
          size: text === "High Elves" || text === "Wood-elves" ? 33 : 9,
          x: 10,
          y: 500,
          col: 0,
          text,
        },
      ],
    })),
  };
}
it("extracts cultural virtues that print no Prerequisite (Keepers p. 138 additions)", () => {
  const entries = cultures(
    flow2(
      [136, "High Elves"],
      [138, "Virtues of the High Elves"],
      [
        138,
        "BEAUTY OF THE STARS Your poise and grace are unearthly. Increase your Charisma score by 1, to a maximum of 20.",
      ],
      [139, "Wood-elves"],
    ),
    opts,
  );
  const v = entries.find((e) => e.name === "Beauty of the Stars");
  expect(v).toMatchObject({
    tags: expect.arrayContaining([
      "virtue",
      "cultural",
      "section:virtues of the high elves",
    ]),
  });
  expect(v?.links).toEqual([]);
  expect(JSON.stringify(v?.body)).toContain("poise and grace");
});
import { existsSync, readFileSync } from "node:fs";
// P27.2: current (P26.3) extraction golden — see actors.test.ts.
const path = "../TomeShare-workspace/P25-keepers/flow4-keepers/flow.json";
it.skipIf(!existsSync(path))(
  "separates the interleaved culture spreads",
  () => {
    const entries = cultures(JSON.parse(readFileSync(path, "utf8")), opts);
    const get = (name: string) => entries.find((e) => e.name === name);
    expect(get("Noble Blood")).toMatchObject({
      kind: "background",
      skillProficiencies: ["Intimidation", "Old Lore"],
    });
    expect(get("Raft-elf")).toMatchObject({
      skillProficiencies: ["Athletics", "Travel"],
    });
    expect(get("Envoy of the Realm")).toMatchObject({
      skillProficiencies: ["Insight", "Riddle"],
    });
    expect(get("Talan Runner")).toMatchObject({
      skillProficiencies: ["Acrobatics", "Explore"],
    });
    expect(
      entries
        .filter((e) => e.tags.includes("virtue"))
        .map((e) => e.name)
        .sort(),
    ).toEqual([
      "Artificer of Eregion",
      "Beauty of the Stars",
      "Folk of the Dusk",
      "Might of the Firstborn",
      "Skill of the Eldar",
    ]);
    expect(entries.flatMap((e) => e.warnings)).toEqual([]);
  },
);
