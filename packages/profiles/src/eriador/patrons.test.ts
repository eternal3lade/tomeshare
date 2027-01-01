import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { ContentEntrySchema } from "@tomeshare/schema";
import type { Flow, FlowBlock } from "../flow.js";
import { extractPatronEntries } from "./patrons.js";

const GOLDEN = "../TomeShare-workspace/P32-eriador/flow.json";
const flowFile = [process.env.ERIADOR_FLOW, GOLDEN]
  .filter(Boolean)
  .find((p) => existsSync(p as string));

const OPTS = {
  fingerprint: "d".repeat(64),
  bookTitle: "Ruins of Eriador",
  edition: "test",
};

function b(
  text: string,
  size = 8,
  x = 90,
  y = 500,
  kind?: FlowBlock["kind"],
): FlowBlock {
  return {
    text,
    size,
    x,
    y,
    col: 0,
    kind: kind ?? (size >= 24 ? "heading" : "body"),
  };
}

it("emits nothing for a flow without the printed p.48 box", () => {
  const flow: Flow = {
    flow: [
      {
        page: 10,
        half: 0,
        width: 600,
        height: 800,
        bodySize: 8.5,
        blocks: [b("Some Other Feature", 9), b("Unrelated prose.")],
      },
    ],
  };
  expect(extractPatronEntries(flow, OPTS)).toEqual([]);
});

describe("eriador Saruman patron against the real fixed flow", () => {
  it.skipIf(!flowFile)("parses the p.48 patron box exactly", async () => {
    const { readFile } = await import("node:fs/promises");
    const flow = JSON.parse(await readFile(flowFile as string, "utf8")) as Flow;
    const entries = extractPatronEntries(flow, OPTS);
    for (const entry of entries) ContentEntrySchema.parse(entry);
    expect(entries).toHaveLength(1);
    const [patron] = entries as [Extract<typeof entries>[number]];
    expect(patron).toMatchObject({ kind: "feature", name: "Saruman" });

    // Favoured callings: exactly Scholar +0 and Treasure Hunter +0.
    // The printed row ("Saruman Scholar, +0 … Treasure Hunter …")
    // carries a single signed token — the FELLOWSHIP POINTS value —
    // and no other value for the second calling, so both favour the
    // printed +0.
    const callings = patron.tags
      .filter((t: string) => t.startsWith("favoured-calling:"))
      .map((t: string) => t.slice("favoured-calling:".length));
    expect(callings).toEqual(["Scholar", "Treasure Hunter"]);
    const bonus = Number(
      patron.tags
        .find((t: string) => t.startsWith("fellowship-bonus:"))
        ?.slice("fellowship-bonus:".length),
    );
    expect(
      callings.map((c: string) => [c.toLowerCase().replace(/ /g, "-"), bonus]),
    ).toEqual([
      ["scholar", 0],
      ["treasure-hunter", 0],
    ]);
    expect(patron.tags).toContain("patron");
    expect(patron.tags).toContain("fellowship-bonus:0");

    const text = patron.body
      .map((x: { text?: string }) => x.text ?? "")
      .join("\n");
    // The Voice of Wisdom feature, rejoined from the AGENDA column.
    expect(text).toContain("The Voice of Wisdom");
    expect(text).toContain(
      "You can spend a Fellowship point to obtain a magical success " +
        "on a Charisma (Deception), Charisma (Intimidation), or " +
        "Charisma (Persuasion) check.",
    );
    // The AS A PATRON prose as the patron description.
    expect(text).toContain(
      "A Company earning the patronage of the White Wizard gains a " +
        "very powerful ally",
    );
    expect(text).toContain("FAVOURED CALLINGS: Scholar, Treasure Hunter");
    expect(text).toContain("FELLOWSHIP POINTS: +0");
  });
});
