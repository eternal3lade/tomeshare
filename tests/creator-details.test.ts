import { it, expect, vi } from "vitest";
import {
  enrichReview,
  reviewHtml,
  registerDetails,
} from "../apps/foundry-module/src/creator-review.js";
it("shows local trait definitions even without imported siblings", async () => {
  const reviews = enrichReview([
    {
      kind: "background",
      tags: ["heroic-culture"],
      id: "r",
      body: [
        { type: "definition", term: "Quiet feet", text: "Roll Stealth." },
        {
          type: "definition",
          term: "Private",
          text: "hidden clue",
          gmOnly: true,
        },
      ],
    },
  ]);
  const html = await reviewHtml(item(reviews.get("r:culture")));
  expect(html).toMatch(
    /<summary[^>]*>Quiet feet.*?Roll Stealth.*?<summary[^>]*>Stealth/s,
  );
  expect(html).not.toContain("hidden clue");
});
const provenance = { book: { fingerprint: "a" } };
const feature = {
  id: "f",
  kind: "feature",
  name: "Soft steps",
  provenance,
  body: [{ type: "paragraph", text: "Try Stealth near sentries." }],
};
function item(creatorReview: unknown) {
  return {
    flags: {
      tomeshare: {
        schemaVersion: 1,
        bundleId: "book",
        entryId: "r:culture",
        creatorReview: JSON.parse(JSON.stringify(creatorReview)),
      },
    },
    system: {
      advancement: [
        {
          type: "Trait",
          configuration: { choices: [{ count: 1, pool: ["skills:ste"] }] },
        },
      ],
      description: { value: '<section class="secret">hidden note</section>' },
    },
  };
}
it("opens a culture benefit with a nested skill explanation and a native choice", async () => {
  const reviews = enrichReview([
    feature,
    {
      id: "r",
      kind: "background",
      provenance,
      tags: ["heroic-culture"],
      features: ["f"],
      relationships: [{ type: "feature", entryId: "f", name: feature.name }],
    },
  ]);
  expect(reviews.has("f")).toBe(true);
  const html = await reviewHtml(item(reviews.get("r:culture")));
  expect(html).toMatch(
    /<summary[^>]*>Soft steps.*?See details.*?Try Stealth.*?<summary[^>]*>Stealth.*?hide.*?proficiency bonus.*?<\/details>.*?<\/details>/is,
  );
  expect(html).toContain("Choose 1: Skills: Stealth");
  expect(html).not.toContain("hidden note");
});
it("only snapshots linked player options in the same book", async () => {
  const links = [
    { role: "grants-feature", target: "f", name: feature.name, note: "1" },
  ];
  for (const extra of [
    { provenance: { book: { fingerprint: "b" } } },
    { kind: "journal" },
    { tags: ["gm-only"] },
  ]) {
    const reviews = enrichReview([
      { id: "c", kind: "class", links, provenance },
      { ...feature, ...extra },
    ]);
    expect(JSON.stringify(reviews.get("c:native"))).not.toContain("sentries");
  }
  const reviews = enrichReview([
    { id: "c", kind: "class", links, provenance },
    feature,
  ]);
  expect(await reviewHtml(item(reviews.get("c:native")))).toContain("sentries");
});
it("adds a read-only disclosure on native manager render only to imported steps", () => {
  const on = vi.fn(),
    insertAdjacentHTML = vi.fn();
  vi.stubGlobal("Hooks", { on });
  try {
    registerDetails();
    registerDetails();
    expect(on).toHaveBeenCalledTimes(1);
    const [hook, render] = on.mock.calls[0]!;
    expect(hook).toBe("renderAdvancementManager");
    const root = {
      querySelector: (s: string) =>
        s === ".step + nav" ? { insertAdjacentHTML } : null,
    };
    for (const doc of [{}, item({})])
      render({ step: { flow: { item: doc } } }, root);
    expect(insertAdjacentHTML).toHaveBeenCalledTimes(1);
    expect(insertAdjacentHTML.mock.calls[0]![1]).toContain("Stealth");
  } finally {
    vi.unstubAllGlobals();
  }
});
