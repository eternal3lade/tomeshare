import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { ContentEntrySchema } from "@tomeshare/schema";
import type { Flow, FlowBlock } from "../flow.js";
import { landmarkJournals } from "./reference.js";

const GOLDEN = "../TomeShare-workspace/P32-eriador/flow.json";
const INVENTORY =
  "../TomeShare-workspace/P32-eriador/inventory/" +
  "eriador-derived-inventory.json";
const flowPath = [process.env.ERIADOR_FLOW, GOLDEN].filter((p): p is string =>
  Boolean(p),
);
const flowFile = flowPath.find((p) => existsSync(p));
const inventoryFile = existsSync(INVENTORY) ? INVENTORY : undefined;

const OPTS = {
  fingerprint: "d".repeat(64),
  bookTitle: "Ruins of Eriador",
  edition: "test",
};
const NAMES = [
  "The Old Dwarf-mines",
  "The White Towers",
  "The Tree of Sorrow",
  "The Shrouded Islets",
  "Tindailin",
  "The Queen\u2019s Hall",
  "The Fields of Slaughter",
  "Weathertop",
  "The Hill of the Sleeper",
  "Mount Gram",
  "Fort Arlas",
  "The Ranger-haven",
];

function b(text: string, size = 8, x = 90, y = 500): FlowBlock {
  return { text, size, x, y, col: 0, kind: size >= 24 ? "heading" : "body" };
}

it("refuses a wrong book: heading agreement is the chapter guard", () => {
  const flow: Flow = {
    flow: [
      {
        page: 10,
        half: 0,
        width: 600,
        height: 800,
        bodySize: 8.5,
        blocks: [
          b("LANDMARKS", 25, 100, 700),
          b("The Wrong Landmark", 24, 100, 650),
          b("Some prose."),
          b("Index", 24, 100, 400),
        ],
      },
    ],
  };
  expect(landmarkJournals(flow, OPTS)).toEqual([]);
});

describe("eriador landmarks against the real fixed flow", () => {
  it.skipIf(!flowFile)(
    "extracts twelve landmark journals with rumour prose",
    async () => {
      const { readFile } = await import("node:fs/promises");
      const flow = JSON.parse(
        await readFile(flowFile as string, "utf8"),
      ) as Flow;
      const entries = landmarkJournals(flow, OPTS);
      for (const entry of entries) ContentEntrySchema.parse(entry);
      const landmarks = entries.filter((e) => e.tags.includes("landmark"));
      expect(landmarks.map((e) => e.name)).toEqual(NAMES);
      for (const journal of landmarks) {
        // A body of real prose: paragraphs, with section headings.
        const paras = journal.body.filter((x) => x.type === "paragraph");
        expect(paras.length, `no prose for ${journal.name}`).toBeGreaterThan(2);
      }
      // Inventory check: each landmark starts where the inventory says.
      if (inventoryFile) {
        const inv = JSON.parse(
          await readFile(inventoryFile, "utf8"),
        ) as LandmarkInventory;
        const byName = new Map(inv.landmarks.map((l) => [invName(l.name), l]));
        for (const journal of landmarks) {
          const want = byName.get(journal.name);
          expect(want, `inventory entry for ${journal.name}`).toBeDefined();
          expect(journal.provenance.pages[0]?.start).toBe(want!.pdf_page);
        }
        // RUMOUR prose is present wherever the inventory lists a box.
        for (const journal of landmarks) {
          const want = byName.get(journal.name)!;
          if (!want.rumour_box_pages.length) continue;
          const text = journal.body
            .map((x) => ("text" in x ? x.text : ""))
            .join("\n");
          expect(
            /\brumour\b/i.test(text),
            `no rumour for ${journal.name}`,
          ).toBe(true);
        }
      }
      // The two landmarks whose rumour box merges with the Background
      // heading keep their quoted rumour prose verbatim.
      const contains = (name: string, needle: string) => {
        const text = entries
          .find((e) => e.name === name)!
          .body.map((x) => ("text" in x ? x.text : ""))
          .join("\n");
        expect(text, name).toContain(needle);
      };
      contains(
        "The Old Dwarf-mines",
        "There\u2019s an old Dwarf-mine in the Blue Mountains",
      );
      contains(
        "The Shrouded Islets",
        "A few months ago, a group of D\u00fanedain was seen taking boats out",
      );
    },
  );
});

type LandmarkInventory = {
  landmarks: { name: string; pdf_page: number; rumour_box_pages: number[] }[];
};
/** The inventory names the refuge with its printed subtitle. */
const invName = (name: string) =>
  name.startsWith("Tindailin") ? "Tindailin" : name;
