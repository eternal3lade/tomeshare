// P27.3: a text layer embedded twice (Core back cover, PDF p.240) used to
// double every line of the blurb inside a single flow block. readFlow must
// drop byte-identical duplicate items (same string, same position) while
// keeping the same string when it is genuinely printed twice at different
// positions. Synthetic stub pages keep this test PDF-free.
import { describe, expect, it } from "vitest";
import { readFlow } from "../flow.mjs";

interface StubItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
}
function item(
  str: string,
  x: number,
  y: number,
  w: number,
  size: number,
): StubItem {
  return { str, transform: [0, 0, 0, size, x, y], width: w, height: size };
}

function stubDoc(pages: StubItem[][]) {
  return {
    numPages: pages.length,
    async getPage(n: number) {
      return {
        view: [0, 0, 510, 758],
        cleanup() {},
        async getTextContent() {
          return { items: pages[n - 1] };
        },
      };
    },
  };
}

function filler(k: number) {
  return (
    "the passage continued in ordinary text of the usual body size carried by every page" +
    k
  );
}

async function flowBlocks(pages: StubItem[][]) {
  const { flow } = await readFlow(stubDoc(pages));
  return flow.flatMap((p) => p.blocks);
}

describe("readFlow duplicate text-layer dedupe (P27.3)", () => {
  it("drops items repeated at identical position and size", async () => {
    const page = [
      item(filler(0), 60, 690, 380, 9),
      item(filler(1), 60, 676, 380, 9),
      item("Return to Middle-earth with", 60, 620, 160, 9),
      item("Return to Middle-earth with", 60, 620, 160, 9),
      item("a brand new adaptation of the works of", 60, 606, 240, 9),
      item("a brand new adaptation of the works of", 60, 606, 240, 9),
      item(filler(2), 60, 560, 380, 9),
      item(filler(3), 60, 546, 380, 9),
    ];
    const text = (await flowBlocks([page])).map((b) => b.text).join("\n");
    expect(text.match(/Return to Middle-earth with/g)).toHaveLength(1);
    expect(text.match(/a brand new adaptation of the works of/g)).toHaveLength(
      1,
    );
    // surrounding body text is untouched
    for (const k of [0, 1, 2, 3]) expect(text).toContain(filler(k));
  });

  it("keeps the same string printed twice at different positions", async () => {
    const page = [
      item(filler(0), 60, 690, 380, 9),
      item(filler(1), 60, 676, 380, 9),
      item("WE HAVE NO WORRIES", 60, 620, 160, 11),
      item("WE HAVE NO WORRIES", 60, 580, 160, 11),
      item(filler(2), 60, 540, 380, 9),
      item(filler(3), 60, 526, 380, 9),
    ];
    const text = (await flowBlocks([page])).map((b) => b.text).join("\n");
    expect(text.match(/WE HAVE NO WORRIES/g)).toHaveLength(2);
  });
});
