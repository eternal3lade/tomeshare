import { expect, test } from "vitest";
import { readFlow } from "../packages/pdf/flow.mjs";
import { deriveProfile } from "../apps/foundry-module/src/pdf-profile.js";
import { createHash } from "../apps/foundry-module/src/pdf-hash.js";
import { createHash as nodeHash } from "node:crypto";

test("browser hashes PDF bytes and Unicode identity inputs like the CLI", () => {
  for (const data of ["sample\u0000Ƶ", new Uint8Array([255, 128, 0])]) {
    expect(createHash("sha256").update(data).digest("hex")).toEqual(
      nodeHash("sha256").update(data).digest("hex"),
    );
  }
});

test("structural selectors read synthetic names, split headings and craft tokens", () => {
  const flow = Array.from({ length: 240 }, (_, i) => ({
    page: i + 1,
    blocks: [{ kind: "heading", size: 33, text: `Example ${i}` }],
  }));
  flow[32]!.blocks.push({ kind: "heading", size: 33, text: "O’Test" });
  flow[2]!.blocks[0]!.text = "a b c d e System";
  flow[2]!.blocks[40] = {
    kind: "body",
    size: 9,
    text: " ".repeat(35) + "Example, extra",
  };
  flow[65]!.blocks = Array.from("ABCDEFGH", (c) => ({
    kind: "body",
    size: 9,
    text: `${c}-TEST other`,
  }));
  const profile = deriveProfile(flow);
  expect(profile.cultures[1]).toBe("Example 32 O'Test");
  expect(profile.crafts[0]).toBe("A-Test");
  expect(profile.bookTitle).toMatch(/^Example System /);
  expect(profile.callings).toHaveLength(6);
});

test("synthetic spread preserves order, progress and page cleanup", async () => {
  let released = false;
  const progress: number[] = [];
  const doc = {
    numPages: 1,
    getPage: async () => ({
      view: [0, 0, 1200, 800],
      getTextContent: async () => ({
        items: [40, 660].map((x, i) => ({
          str: `Sample ${i}`,
          transform: [10, 0, 0, 10, x, 450],
          width: 45,
        })),
      }),
      cleanup() {
        released = true;
      },
    }),
  };
  const { flow } = await readFlow(doc, {
    onPage: (n: number) => progress.push(n),
  });
  expect(
    flow.map((p: { blocks: { text: string }[] }) => p.blocks[0].text),
  ).toEqual(["Sample 0", "Sample 1"]);
  expect(progress).toEqual([1]);
  expect(released).toBe(true);
  expect(() => deriveProfile(flow)).toThrow(/unsupported/i);
});
