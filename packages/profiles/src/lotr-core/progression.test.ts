import { it, expect } from "vitest";
import { validateEntry } from "@tomeshare/schema";
import {
  assembleProgression,
  assembleCallings,
  extractCallings,
} from "./callings.js";
import type { FlowPage, FlowBlock } from "../flow.js";
const options = {
  fingerprint: "a".repeat(64),
  bookTitle: "Demo",
  edition: "1",
  callings: ["Scout"],
};
function block(size: number, text: string, y = 600): FlowBlock {
  return {
    size,
    text,
    y,
    x: 0,
    col: 0,
    kind:
      size === 33
        ? "heading"
        : size >= 10
          ? "subhead"
          : size < 9
            ? "small"
            : "body",
  };
}
const page: FlowPage = {
  page: 1,
  width: 400,
  height: 700,
  half: 0,
  bodySize: 8.5,
  blocks: [
    block(8, "1st +2", 500),
    block(8, "3rd +2", 470),
    block(8, "FEATURES SNEAK ATTACK Mist -", 520),
    block(8, "Scout Path 1d6", 470),
    block(33, "Scout"),
    block(12, "calling features"),
    block(9, "HIT POINTS HIT DICE: 1d8 per Scout level"),
    block(
      9,
      "PROFICIENCIES ARMOUR: Light armour SAVING THROWS: Wisdom SKILLS: Choose one from Insight and Nature",
    ),
    block(9, "MIST You vanish."),
    block(
      9,
      "SCOUT PATH At 3rd level, choose the path of Wind or the path of Rain.",
    ),
    block(12, "scout paths"),
    block(10, "wind"),
    block(9, "LIGHT FEET When you choose this path at 3rd level, fly."),
    block(9, "BLUR By 7th level, shimmer."),
    block(9, "rain Your footsteps are soft in wet weather."),
    block(9, "LIGHT FEET Also at 3rd level, swim."),
  ],
};
it("preserves the journal and resolves grants only to their own parent", () => {
  const entries = assembleProgression([page], options);
  expect(entries).toHaveLength(8);
  expect(new Set(entries.map((e) => e.id)).size).toBe(8);
  expect(entries).toEqual(assembleProgression([page], options));
  for (const e of entries) {
    expect(validateEntry(e).ok).toBe(true);
    expect(e.body.length).toBeGreaterThan(0);
  }
  const [cls] = entries;
  if (cls?.kind !== "class") throw Error("missing class");
  expect(cls.body).toEqual(
    assembleCallings(
      extractCallings([page], options.fingerprint, options),
      options,
    )[0]?.body,
  );
  expect(cls.progression.map((p) => p.cells.features)).toEqual([
    "Mist",
    "Scout Path",
  ]);
  expect(cls.automation.payload).toEqual(
    expect.arrayContaining([
      { key: "hitDie", value: "d8" },
      { key: "subclassLevel", value: 3 },
      {
        key: "proficiencies",
        value: { armor: ["Light armour"], saves: ["Wisdom"] },
      },
      {
        key: "choices",
        value: [
          expect.objectContaining({
            source: "Skills",
            min: 1,
            options: ["Insight", "Nature"],
          }),
        ],
      },
    ]),
  );
  const subs = entries.filter((e) => e.kind === "subclass");
  expect(subs.map((s) => s.name)).toEqual(["Wind", "Rain"]);
  expect(cls.subclassOptions).toEqual(subs.map((s) => s.id));
  expect(subs.map((s) => s.classRef)).toEqual([cls.id, cls.id]);
  const grants = [cls, ...subs].flatMap((parent) =>
    parent.links
      .filter((l) => l.role === "grants-feature")
      .map((l) => {
        const f = entries.find((e) => e.id === l.target);
        expect(f).toMatchObject({
          kind: "feature",
          name: l.name,
          featureOf: {
            classRef: cls.id,
            level: Number(l.note),
            ...(parent.kind === "subclass" ? { subclassRef: parent.id } : {}),
          },
        });
        return [parent.name, l.name, l.note];
      }),
  );
  expect(grants).toEqual([
    ["Scout", "Mist", "1"],
    ["Scout", "Scout Path", "3"],
    ["Wind", "Light Feet", "3"],
    ["Wind", "Blur", "7"],
    ["Rain", "Light Feet", "3"],
  ]);
});
it("does not promote unconfirmed heads or guess missing levels", () => {
  const entries = assembleProgression(
    [
      {
        ...page,
        blocks: [
          ...page.blocks.filter((b) => !b.text.startsWith("SCOUT PATH")),
          block(9, "HUSH You hide."),
        ],
      },
    ],
    options,
  );
  expect(entries.filter((e) => e.kind === "subclass")).toHaveLength(0);
  expect(
    entries.filter((e) => e.kind === "feature").map((e) => e.name),
  ).toEqual(["Mist"]);
  expect(entries[0]?.warnings.map((w) => w.code)).toContain(
    "progression.unconfirmed_heads",
  );
});
it("keeps unlevelled features readable without granting them", () => {
  const entries = assembleProgression(
    [
      {
        ...page,
        blocks: [
          block(33, "Scout"),
          block(12, "calling features"),
          block(9, "HUSH You hide. At 8th level you improve."),
        ],
      },
    ],
    options,
  );
  expect(entries).toHaveLength(2);
  expect(entries[1]).toMatchObject({
    kind: "feature",
    body: [{ type: "paragraph", text: "You hide. At 8th level you improve." }],
  });
  expect(entries[0]?.links).toEqual([
    { role: "mentions", name: "Hush", target: entries[1]?.id },
  ]);
});
it("grants known 7th-level names when garbled columns hide the lead-in, warns on unknown ones", () => {
  const entries = assembleProgression(
    [
      {
        ...page,
        blocks: [
          ...page.blocks,
          block(9, "HARRIER You hide."),
          block(9, "MYSTERY You fade."),
        ],
      },
    ],
    options,
  );
  const rain = entries.find((e) => e.kind === "subclass" && e.name === "Rain");
  expect(rain).toBeTruthy();
  const grants = (rain?.links ?? [])
    .filter((l) => l.role === "grants-feature")
    .map((l) => [l.name, l.note]);
  expect(grants).toEqual([
    ["Light Feet", "3"],
    ["Harrier", "7"],
  ]);
  expect(rain?.links).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ role: "mentions", name: "Mystery" }),
    ]),
  );
  expect(rain?.warnings.map((w) => w.code)).toContain(
    "progression.manual_feature",
  );
});
