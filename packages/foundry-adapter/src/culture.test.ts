import { it, expect } from "vitest";
import type { ContentEntry } from "@tomeshare/schema";
import { mapCulture } from "./culture.js";
it("uses exact registered keys and never narrows a choice or grants suggestions", () => {
  const e = culture(
    [
      "Practice",
      "You have proficiency in the Nature skill. You have proficiency with the battle axe, and star blade.",
    ],
    [
      "Study",
      "You have proficiency in two of the following skills of your choice: Nature, History, or Sailing.",
    ],
    ["Languages", "You can speak, read and write Common and Mist."],
    [
      "Tools",
      "You have proficiency with the artisan’s tools of your choice: mason’s tools or smith’s tools.",
    ],
  );
  const doc = mapCulture(e, "b")!.data;
  expect(
    Object.values(doc.system.advancement).map((x) => x.configuration),
  ).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ grants: ["skills:nat"] }),
      expect.objectContaining({ grants: ["weapon:mar:battleaxe"] }),
      expect.objectContaining({ grants: ["languages:standard:common"] }),
      expect.objectContaining({
        choices: [{ count: 1, pool: ["tool:art:mason", "tool:art:smith"] }],
      }),
    ]),
  );
  expect(Object.keys(doc.system.advancement)).toHaveLength(4);
  expect(doc.flags.tomeshare.structured.manual).toEqual(
    expect.arrayContaining(["Mist", "Sailing", "star blade"]),
  );
});
it("requires a resolved culture-specific pool and exact skill choices", () => {
  const e = culture(
    ["Starting Virtue", "You gain one cultural virtue of your choice."],
    [
      "Study",
      "You have proficiency in two of the following skills of your choice: Nature, History, or Sailing.",
    ],
  );
  expect(mapCulture(e, "b")!.data.system.advancement).toEqual({});
  const uuid = "Item.1234567890123456";
  const doc = mapCulture(e, "b", {
    resolveTrait: (_, name) => (name === "Sailing" ? "skills:sail" : undefined),
    culturalVirtues: () => [uuid],
  })!;
  expect(Object.values(doc.data.system.advancement)).toMatchObject([
    {
      type: "ItemChoice",
      configuration: {
        allowDrops: false,
        type: "feat",
        choices: { 0: { count: 1 } },
        pool: [{ uuid }],
      },
    },
    {
      type: "Trait",
      configuration: {
        choices: [
          { count: 2, pool: ["skills:nat", "skills:his", "skills:sail"] },
        ],
      },
    },
  ]);
});
function culture(...pairs: string[][]) {
  return {
    id: "1234567890abcdef",
    kind: "background",
    name: "Cloud Folk",
    tags: ["heroic-culture"],
    skillProficiencies: ["Arcana"],
    toolProficiencies: ["Smith's tools"],
    provenance: { book: { title: "Test" }, pages: [{ start: 1 }] },
    body: [
      { type: "heading", text: "Cultural Traits", level: 2 },
      ...pairs.map(([term, text]) => ({ type: "definition", term, text })),
    ],
  } as ContentEntry;
}
it("makes a companion race from base traits only", () => {
  const e = culture(
    ["Size", "Your size is Small."],
    ["Speed", "Your base walking speed is 20 feet."],
    ["Subculture", "Select a lineage."],
    ["Speed", "Your base walking speed is 40 feet."],
  );
  const doc = mapCulture(e, "b")!;
  expect(doc).toMatchObject({
    documentType: "Item",
    data: {
      type: "race",
      system: {
        movement: { speeds: { walk: "20" }, units: "ft" },
        advancement: {
          tsCulture0000000: {
            type: "Size",
            level: 0,
            configuration: { sizes: ["sm"] },
          },
        },
      },
    },
  });
  expect(doc.data.flags.tomeshare.entryId).not.toBe(e.id);
  expect(mapCulture({ ...e, tags: [] }, "b")).toBeNull();
  expect(mapCulture(culture(), "b")!.data.system).not.toHaveProperty(
    "movement",
  );
});

it("never maps virtue feature entries into culture documents (P12)", () => {
  // Reconciliation shows cultural virtues now ship as feature entries with
  // section tags; they must not surface as culture journals/companions.
  const feature = {
    id: "abcdef1234567890",
    kind: "feature",
    name: "Invented Virtue",
    tags: [
      "virtue",
      "cultural",
      "section:virtues of the invented",
      "lotr-core",
    ],
    provenance: { book: { title: "Test" }, pages: [{ start: 1 }] },
    body: [{ type: "paragraph", text: "Invented benefit." }],
  } as unknown as ContentEntry;
  expect(mapCulture(feature, "b")).toBeNull();
});
