import { expect, it, vi } from "vitest";
import {
  reviewHtml,
  enrichReview,
} from "../apps/foundry-module/src/creator-review.js";

it("keeps mechanics and inert formatting without evaluating links", async () => {
  const lookup = vi.fn();
  vi.stubGlobal("fromUuid", lookup);
  try {
    const html = await reviewHtml({
      toObject: () => ({
        name: "<img>",
        system: {
          description: {
            value:
              '<ul onclick="bad()"><li>Gain A &amp; B</li></ul><script>bad()</script>',
          },
          requirements: "<test>",
          advancement: {
            a: {
              type: "AbilityScoreImprovement",
              configuration: {
                fixed: { str: 1 },
                points: 2,
                cap: 1,
                locked: ["wis"],
              },
            },
            b: {
              type: "ItemChoice",
              configuration: {
                pool: [{ uuid: "Item.foreign" }],
                choices: { 3: { count: 1 } },
              },
            },
          },
        },
      }),
    });
    for (const s of [
      "&lt;img&gt;",
      "&lt;test&gt;",
      "<ul><li>Gain A &amp; B",
      "STR +1",
      "2 points",
      "WIS",
      "Level 3",
      "Choose 1",
    ])
      expect(html).toContain(s);
    expect(html).not.toMatch(/onclick|<script|Item.foreign/);
    expect(lookup).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("joins printed rows, names and choices with native advancements in numeric order", async () => {
  const extra = enrichReview([
    {
      id: "c",
      kind: "class",
      progression: [
        { level: 10, cells: { features: "<Crown>", bonus: "+4" } },
        { level: 2, cells: { features: "Rise" } },
      ],
      links: [
        { role: "grants-feature", note: "2", name: "Leap" },
        { role: "has-subclass-option", name: "Dawn" },
      ],
      automation: {
        payload: [
          {
            key: "choices",
            value: [
              { source: "Gear", min: 1, max: 1, options: ["Hook", "Line"] },
            ],
          },
        ],
      },
    },
  ]);
  const creatorReview = JSON.parse(JSON.stringify(extra.get("c:native")));
  const html = await reviewHtml({
    name: "Pilot",
    flags: { tomeshare: { creatorReview } },
    system: {
      hd: { denomination: "d8" },
      advancement: [
        { type: "Subclass", level: 3 },
        {
          type: "ItemGrant",
          level: 2,
          configuration: { items: [{ uuid: "Item.hidden" }] },
        },
      ],
    },
  });
  for (const s of [
    "d8",
    "Rise",
    "Leap",
    "Dawn",
    "Hook",
    "Line",
    "&lt;Crown&gt;",
    "+4",
  ])
    expect(html).toContain(s);
  expect(html.indexOf("Level 2")).toBeLessThan(html.indexOf("Level 10"));
  expect(html).not.toContain("Item.hidden");
});

it("keeps printed background proficiencies, culture benefits and manual work distinct", async () => {
  const extra = enrichReview([
    {
      kind: "background",
      id: "b",
      skillProficiencies: ["Flying"],
      toolProficiencies: ["Spool"],
    },
    {
      kind: "background",
      tags: ["heroic-culture"],
      id: "r",
      features: ["High jump"],
    },
  ]);
  const bg = await reviewHtml({
    flags: { tomeshare: { creatorReview: extra.get("b:background") } },
  });
  expect(bg).toContain("Flying");
  expect(bg).toContain("Spool");
  const html = await reviewHtml({
    flags: {
      tomeshare: {
        creatorReview: extra.get("r:culture"),
        structured: { manual: ["A & B"] },
      },
    },
    system: {
      movement: { speeds: { walk: "25" }, units: "ft" },
      advancement: {
        x: {
          type: "Trait",
          configuration: {
            grants: ["saves:dex"],
            choices: [{ count: 2, pool: ["skills:arc", "skills:his"] }],
          },
        },
        y: { type: "Size", configuration: { sizes: ["sm"] } },
      },
    },
  });
  for (const s of [
    "High jump",
    "25 ft",
    "Small",
    "A &amp; B",
    "DEX",
    "Choose 2",
    "arc",
    "his",
  ])
    expect(html).toContain(s);
  expect(html).not.toContain("Spool");
});
