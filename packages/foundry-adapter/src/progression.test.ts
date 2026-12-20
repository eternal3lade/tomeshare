import { expect, it } from "vitest";
import type { ContentEntry } from "@tomeshare/schema";
import { mapProgression } from "./progression.js";
const parent = "aaaaaaaaaaaaaaaa",
  child = "bbbbbbbbbbbbbbbb",
  first = "cccccccccccccccc",
  second = "dddddddddddddddd";
const prefix = "Compendium.world.TOMESHAREPACK.Item.";
function calling(
  fields: Record<string, unknown> = {},
): Extract<ContentEntry, { kind: "class" }> {
  return {
    kind: "class",
    id: parent,
    name: "Test Pilot",
    summary: [],
    body: [{ type: "paragraph", text: "Manual instructions." }],
    tags: [],
    warnings: [],
    links: [],
    progression: [],
    subclassOptions: [],
    provenance: {
      book: { title: "Synthetic", fingerprint: "a".repeat(64) },
      pages: [{ start: 1 }],
      sectionPath: [],
    },
    automation: {
      enabled: true,
      payload: Object.entries({ hitDie: "d8", ...fields }).map(
        ([key, value]) => ({ key, value }),
      ),
    },
  };
}
function nodes(entry: ContentEntry) {
  const system = mapProgression(entry, "b")!.data.system as {
    advancement: Record<string, { type: string; _id: string }>;
  };
  return Object.values(system.advancement);
}
it("creates a level-one companion only with an explicit class hit die", () => {
  const e = calling();
  expect(mapProgression(e, "b")).toMatchObject({
    documentType: "Item",
    data: {
      type: "class",
      flags: { tomeshare: { bundleId: "b", entryId: parent + ":native" } },
      system: {
        identifier: parent,
        levels: 1,
        hd: { denomination: "d8", spent: 0 },
        description: { value: expect.stringContaining("Manual instructions.") },
      },
    },
  });
  expect(nodes(e)).toMatchObject([{ type: "HitPoints" }]);
  expect(mapProgression(calling({ hitDie: null }), "b")).toBeNull();
  // The printed progression table's top level becomes the level cap.
  expect(
    mapProgression(calling({ maxLevel: 10 }), "b")!.data.system,
  ).toHaveProperty("levels", 10);
  expect(
    mapProgression(calling({ maxLevel: 99 }), "b")!.data.system,
  ).toHaveProperty("levels", 1);
  expect(
    mapProgression({ ...e, kind: "feature" } as ContentEntry, "b"),
  ).toBeNull();
});
it("links subclass by identifier without granting its options", () => {
  const e = calling({ subclassLevel: 3 });
  e.subclassOptions = [child];
  e.choices = { min: 1, max: 1, options: [{ name: "Cloud", target: child }] };
  expect(nodes(e)).toMatchObject([
    { type: "HitPoints" },
    { type: "Subclass", level: 3 },
  ]);
  const sub: ContentEntry = {
    ...calling(),
    kind: "subclass",
    classRef: parent,
    id: child,
  };
  expect(mapProgression(sub, "b")?.data).toMatchObject({
    type: "subclass",
    system: { identifier: child, classIdentifier: parent, advancement: {} },
  });
  expect(mapProgression(sub, "b")?.data.system).not.toHaveProperty("levels");
});
it("grants only resolved owner links once at their explicit level", () => {
  const grant = {
    role: "grants-feature",
    target: first,
    name: "Wind",
    note: "4",
  };
  for (const e of [
    calling(),
    { ...calling(), kind: "subclass" as const, classRef: parent, id: child },
  ]) {
    e.links = [
      grant,
      grant,
      { ...grant, target: second, note: undefined },
      { ...grant, role: "mentions", target: second },
      { ...grant, note: "21", target: second },
    ];
    expect(nodes(e).filter((n) => n.type === "ItemGrant")).toMatchObject([
      {
        level: 4,
        configuration: { items: [{ uuid: prefix + first, optional: false }] },
      },
    ]);
    for (const n of nodes(e)) expect(n._id).toMatch(/^[a-zA-Z0-9]{16}$/);
  }
});
it("keeps fixed proficiencies separate from complete pick pools", () => {
  const e = calling({
    proficiencies: {
      armor: ["Light armour", "Shields"],
      weapons: ["Simple weapons"],
      saves: ["Wisdom", "Dexterity"],
      skills: ["Investigation"],
    },
    choices: [
      {
        source: "Skills",
        min: 2,
        max: 2,
        options: ["Athletics", "Insight", "Stealth"],
      },
      { source: "Skills", min: 1, max: 1, options: ["Nature", "Clouding"] },
      {
        source: "Starting Equipment",
        min: 1,
        max: 1,
        options: ["Hat", "Scarf"],
      },
    ],
  });
  expect(nodes(e).filter((n) => n.type === "Trait")).toMatchObject([
    { level: 1, configuration: { grants: ["armor:lgt", "armor:shl"] } },
    { configuration: { grants: ["weapon:sim"] } },
    { configuration: { grants: ["saves:wis", "saves:dex"] } },
    { configuration: { grants: ["skills:inv"] } },
    {
      configuration: {
        choices: [
          { count: 2, pool: ["skills:ath", "skills:ins", "skills:ste"] },
        ],
      },
    },
  ]);
  expect(nodes(e).some((n) => n.type === "ItemChoice")).toBe(false);
});
it("uses a closed ItemChoice only with complete explicit feature targets", () => {
  const choice = {
    source: "Features",
    level: 5,
    min: 1,
    max: 1,
    options: ["Wind", "Rain"],
    targets: [first, second],
  };
  const e = calling({ choices: [choice, { ...choice, targets: [first] }] });
  expect(nodes(e).filter((n) => n.type === "ItemChoice")).toMatchObject([
    {
      configuration: {
        allowDrops: false,
        type: "feat",
        pool: [{ uuid: prefix + first }, { uuid: prefix + second }],
        choices: { 5: { count: 1, replacement: false } },
      },
    },
  ]);
});

import { mapEntries } from "./map.js";
it("retains journal alongside native class", () => {
  expect(mapEntries(calling(), "test").map((x) => x.documentType)).toEqual([
    "JournalEntry",
    "Item",
  ]);
});
