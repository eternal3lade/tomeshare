import { expect, it } from "vitest";
import { ContentEntrySchema } from "@tomeshare/schema";
import type { FlowBlock } from "../flow.js";
import { references } from "./reference.js";
function run(...blocks: FlowBlock[]) {
  const entries = references(
    {
      flow: [
        { page: 23, half: 0, width: 600, height: 800, bodySize: 9, blocks },
      ],
    },
    { fingerprint: "a".repeat(64), bookTitle: "Synthetic", edition: "test" },
  );
  for (const entry of entries) ContentEntrySchema.parse(entry);
  return entries;
}
function b(text: string, size = 8, x = 90, y = 500): FlowBlock {
  return { text, size, x, y, col: 0, kind: size >= 24 ? "heading" : "body" };
}
it("isolates a ring sidebar and links the page without indexing mentions", () => {
  const entries = run(
    b("NARYA, THE RING OF FIRE", 9),
    b("Synthetic ability."),
    b("Other text about Narya.", 8.5, 320),
  );
  const items = entries.filter((e) => e.kind === "equipment");
  expect(items).toHaveLength(1);
  expect(items[0]?.body).toEqual([
    { type: "paragraph", text: "Synthetic ability." },
  ]);
  expect(
    entries
      .find((e) => e.tags.includes("page"))
      ?.links.some((l) => l.target === items[0]?.id),
  ).toBe(true);
});
it("offers the shared patron as a single Item feature, not the adjacent equipment", () => {
  const entries = run(
    b("CELEBORN AND GALADRIEL AS PATRONS Example.", 9),
    b("FELLOW SHIP BONUS: +1"),
    b("FAVOURED CALLINGS: Scout"),
    b("THE MIRROR OF GALADRIEL Example.", 9),
  );
  expect(entries.filter((e) => e.tags.includes("patron"))).toMatchObject([
    {
      kind: "feature",
      name: "Celeborn and Galadriel",
      tags: expect.arrayContaining([
        "fellowship-bonus:1",
        "favoured-calling:Scout",
      ]),
    },
  ]);
});
it("rejoins split realm headings and preserves page boundaries", () => {
  const entries = run(b("R", 16, 232), b("ivende ll", 24, 250), b("Example."));
  expect(
    entries.filter((e) => e.tags.includes("location")).map((e) => e.name),
  ).toEqual(["Rivendell"]);
});
it("pairs roll rows by baseline and rejects missing rolls", () => {
  const rows = Array.from({ length: 12 }, (_, i) =>
    b(`${i + 1} Example`, 8, 82, 480 - 20 * i),
  );
  const descriptions = rows.map((r) => b(`Description ${r.y}`, 8, 142, r.y));
  const tables = () =>
    run(
      b("EXPLORING THE MARKETS Example.", 9),
      b("d12 RESULT", 7),
      ...rows,
      ...descriptions,
    ).filter((e) => e.kind === "table");
  expect(tables()[0]?.results[1]).toMatchObject({
    range: { min: 2, max: 2 },
    text: "Example — Description 460",
  });
  rows.pop();
  expect(tables()).toHaveLength(0);
});
