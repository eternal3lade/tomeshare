import { it, expect, vi } from "vitest";
import { libraryKey } from "../packages/core/dist/index.js";
import { extractPdf } from "../apps/foundry-module/src/pdf.js";

const { flow, assembleKeepers } = vi.hoisted(() => ({
  flow: vi.fn(),
  assembleKeepers: vi.fn(),
}));
vi.mock("../packages/pdf/browser.mjs", () => ({ fileFlow: flow }));
vi.mock("../packages/profiles/dist/index.js", () => ({ assembleKeepers }));
const id = "keepers-elven-rings";
const file = new File(["synthetic"], "arbitrary.pdf");
const headings = (...names: string[]) => [
  { blocks: names.map((text) => ({ kind: "heading", size: 33, text })) },
];
const keepers = headings("H ig h E l ves", "Wood-elves", "Elf-lord");

it("rejects unknown selections", async () => {
  flow.mockResolvedValueOnce(keepers);
  await expect(extractPdf(file, undefined, "unknown")).rejects.toThrow(
    /Unsupported book/,
  );
  expect(assembleKeepers).not.toHaveBeenCalled();
});

it("uses the Keepers profile key and preserves assigned IDs", async () => {
  flow.mockResolvedValue(keepers);
  assembleKeepers.mockImplementation(
    (_, { fingerprint, bookTitle, edition }) => [
      {
        id: "1234567890abcdef",
        kind: "feature",
        name: "Synthetic",
        provenance: {
          book: { fingerprint, title: bookTitle, edition },
          pages: [{ start: 1 }],
          sectionPath: ["Test"],
        },
        body: [{ type: "paragraph", text: "Test" }],
      },
    ],
  );
  const bundle = await extractPdf(file, undefined, id);
  const { fingerprint } = bundle.book;
  expect(assembleKeepers).toHaveBeenCalledWith(keepers, {
    fingerprint,
    bookTitle: "Keepers of the Elven Rings",
    edition: "one",
  });
  expect(bundle.bundleId).toBe(libraryKey(fingerprint, id, "one"));
  expect(bundle.entries[0].id).toBe("1234567890abcdef");
});
