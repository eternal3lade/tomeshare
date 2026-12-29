import { it, expect, vi } from "vitest";
import { libraryKey } from "../packages/core/dist/index.js";
import { extractPdf } from "../apps/foundry-module/src/pdf.js";

const { flow, assembleKeepers, assembleEriador } = vi.hoisted(() => ({
  flow: vi.fn(),
  assembleKeepers: vi.fn(),
  assembleEriador: vi.fn(),
}));
vi.mock("../packages/pdf/browser.mjs", () => ({ fileFlow: flow }));
vi.mock("../packages/profiles/dist/index.js", () => ({
  assembleKeepers,
  assembleEriador,
}));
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
  expect(assembleEriador).not.toHaveBeenCalled();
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

it("routes the Eriador selection to the Eriador profile key", async () => {
  flow.mockResolvedValue(keepers);
  assembleEriador.mockImplementation(
    (_, { fingerprint, bookTitle, edition }) => [
      {
        id: "fedcba0987654321",
        kind: "feature",
        name: "Synthetic Eriador",
        provenance: {
          book: { fingerprint, title: bookTitle, edition },
          pages: [{ start: 48 }],
          sectionPath: ["Test"],
        },
        body: [{ type: "paragraph", text: "Test" }],
      },
    ],
  );
  const eriadorId = "ruins-eriador";
  const bundle = await extractPdf(file, undefined, eriadorId);
  const { fingerprint } = bundle.book;
  expect(assembleEriador).toHaveBeenCalledWith(keepers, {
    fingerprint,
    bookTitle: "Ruins of Eriador",
    edition: "one",
  });
  expect(bundle.bundleId).toBe(libraryKey(fingerprint, eriadorId, "one"));
  expect(bundle.entries[0].id).toBe("fedcba0987654321");
});
