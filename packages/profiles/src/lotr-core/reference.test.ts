import { expect, it } from "vitest";
import { extractReferenceJournals, type FlowPage } from "../index.js";
const opts = {
  fingerprint: "a".repeat(64),
  bookTitle: "Synthetic",
  edition: "one",
};
function page(page: number, text: string, size = 9, half = 0): FlowPage {
  return {
    page,
    half,
    width: 600,
    height: 800,
    bodySize: 9,
    blocks: [
      {
        text,
        kind: size >= 13 ? "heading" : "small",
        size,
        x: 0,
        y: 50,
        col: 0,
      },
    ],
  };
}
it("keeps one GM reference per text page with ordered halves and split chapter headings", () => {
  const flow = [
    page(7, "Fog", 25),
    page(8, "Notes", 9, 1),
    page(8, "Beacon", 24),
    page(9, " "),
    page(7, "Isles", 25, 1),
  ];
  const journals = extractReferenceJournals(flow, opts);
  expect(
    journals.every((j) => j.kind === "journal" && j.tags.includes("gm-only")),
  ).toBe(true);
  const pages = journals.filter((j) => j.tags.includes("page"));
  expect(pages.map((j) => j.provenance.pages)).toEqual([
    [{ start: 7 }],
    [{ start: 8 }],
  ]);
  expect(pages[1]?.provenance.sectionPath.join("/")).toContain("Fog Isles");
  expect(pages[1]?.body).toMatchObject([
    { type: "heading", text: "Beacon" },
    { type: "paragraph", text: "Notes" },
  ]);
  expect(extractReferenceJournals(flow.reverse(), opts)).toEqual(journals);
});
it("links index to chapters and pages, leaving return and next links optional", () => {
  const [index, chapter, first, second, next] = extractReferenceJournals(
    [page(7, "Rain", 25), page(9, "Flood", 33), page(11, "Wind", 25)],
    opts,
  );
  expect(index?.links.map((l) => l.target)).toEqual([chapter?.id, next?.id]);
  expect(
    chapter?.links.filter((l) => l.role === "reference").map((l) => l.target),
  ).toEqual([first?.id, second?.id]);
  expect(first?.links).toContainEqual({
    role: "optional",
    name: second?.name,
    target: second?.id,
  });
  expect(first?.links).toContainEqual({
    role: "optional",
    name: chapter?.name,
    target: chapter?.id,
  });
  expect(extractReferenceJournals([], opts)).toEqual([]);
});
