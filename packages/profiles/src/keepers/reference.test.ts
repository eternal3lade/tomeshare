import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { ContentEntrySchema } from "@tomeshare/schema";
import type { Flow, FlowBlock } from "../flow.js";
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

describe("keepers references against the real fixed flow", () => {
  const candidates = [
    process.env.KEEPERS_FLOW,
    // P27.2: current (P26.3) extraction golden — see actors.test.ts.
    "../TomeShare-workspace/P25-keepers/flow5-keepers/flow.json",
  ].filter((p): p is string => Boolean(p));
  const flowPath = candidates.find((p) => existsSync(p));
  it.skipIf(!flowPath)(
    "extracts the full reference inventory from the corrected flow",
    async () => {
      const { readFile } = await import("node:fs/promises");
      const flow = JSON.parse(
        await readFile(flowPath as string, "utf8"),
      ) as Flow;
      const entries = references(flow, {
        fingerprint: "c".repeat(64),
        bookTitle: "Keepers of the Elven Rings",
        edition: "one",
      });
      for (const entry of entries) ContentEntrySchema.parse(entry);
      const names = (kind: string) =>
        entries.filter((e) => e.kind === kind).map((e) => e.name);
      // Every magic-item sidebar, once each, no mention-only duplicates.
      expect([...names("equipment")].sort()).toEqual(
        [
          "Dragon-belt",
          "Horn of Echoes",
          "Methacharn",
          "Mirror of Galadriel",
          "Narya, the Ring of Fire",
          "Nenya, the Ring of Water",
          "Phinidaeg, the Hair-splitter",
          "Vilya, the Ring of Air",
        ].sort(),
      );
      // Patron as a single feature carrying its metadata.
      const patron = entries.find((e) => e.tags.includes("patron"));
      expect(patron).toMatchObject({
        kind: "feature",
        name: "Celeborn and Galadriel",
      });
      expect(patron?.tags).toEqual(
        expect.arrayContaining([
          "fellowship-bonus:1",
          "favoured-calling:Messenger",
          "favoured-calling:Warden",
        ]),
      );
      expect(patron?.body.length).toBeGreaterThan(3);
      // Three realms and twelve landmarks, each linked to its page journals.
      const locations = entries.filter((e) => e.tags.includes("location"));
      expect(
        locations.filter((e) => e.tags.includes("realm")).map((e) => e.name),
      ).toEqual(["Lindon", "Rivendell", "Lothlórien"]);
      const landmarks = locations.filter((e) => e.tags.includes("landmark"));
      expect(landmarks.length).toBe(12);
      expect(landmarks.map((e) => e.name)).toContain("Ost Breniellin");
      expect(landmarks.map((e) => e.name)).toContain("Whitethorn Hay");
      for (const loc of locations) {
        expect(
          loc.links.length,
          `no pages linked for ${loc.name}`,
        ).toBeGreaterThan(0);
      }
      // All three d12 roll tables, complete and sequenced.
      const tables = entries.filter((e) => e.kind === "table");
      expect([...names("table")].sort()).toEqual(
        [
          "Elf-minstrel Songs",
          "Exploring the Markets",
          "Many Meetings in Rivendell",
        ].sort(),
      );
      for (const table of tables) {
        expect(table.formula).toBe("1d12");
        expect(table.results).toHaveLength(12);
        expect(table.results.map((r) => r.range?.min)).toEqual(
          Array.from({ length: 12 }, (_, i) => i + 1),
        );
      }
      // Page journals, with letter-spaced headings rejoined by the fixed flow.
      const pages = entries.filter((e) => e.tags.includes("page"));
      expect(pages.length).toBeGreaterThan(100);
      const pageNames = pages.map((e) => e.name);
      expect(pageNames.some((n) => n.includes("The Third Age"))).toBe(true);
      expect(
        pageNames.some((n) => n.includes("The Nine Houses of Mithlond")),
      ).toBe(true);
      expect(pageNames.some((n) => /T h e T h/.test(n))).toBe(false);
    },
  );
});
