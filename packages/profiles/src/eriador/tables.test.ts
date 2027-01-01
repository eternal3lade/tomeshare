import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { ContentEntrySchema } from "@tomeshare/schema";
import type { Flow, FlowBlock } from "../flow.js";
import { rollTables } from "./tables.js";

const GOLDEN = "../TomeShare-workspace/P32-eriador/flow.json";
const INVENTORY =
  "../TomeShare-workspace/P32-eriador/inventory/" +
  "eriador-derived-inventory.json";
const flowFile = [process.env.ERIADOR_FLOW, GOLDEN]
  .filter(Boolean)
  .find((p) => existsSync(p as string));
const inventoryFile = existsSync(INVENTORY) ? INVENTORY : undefined;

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

it("emits nothing for a flow without the printed dice tables", () => {
  const flow: Flow = {
    flow: [
      {
        page: 10,
        half: 0,
        width: 600,
        height: 800,
        bodySize: 8.5,
        blocks: [
          b("D12 DISPOSITION", 7, 328, 648, "small"),
          b("1\u20133 Something else entirely.", 8, 328, 630, "small"),
        ],
      },
    ],
  };
  expect(rollTables(flow, OPTS)).toEqual([]);
});

describe("eriador rollable tables against the real fixed flow", () => {
  it.skipIf(!flowFile)(
    "extracts the two printed tables with exact rows",
    async () => {
      const { readFile } = await import("node:fs/promises");
      const flow = JSON.parse(
        await readFile(flowFile as string, "utf8"),
      ) as Flow;
      const entries = rollTables(flow, OPTS);
      for (const entry of entries) ContentEntrySchema.parse(entry);
      expect(entries.map((e) => e.name).sort()).toEqual([
        "Lost in Mount Gram",
        "Wise-women Disposition",
      ]);

      const wise = entries.find((e) => e.name === "Wise-women Disposition")!;
      expect(wise.formula).toBe("1d12");
      expect(wise.results).toHaveLength(5);
      expect(wise.results.map((r) => [r.range?.min, r.range?.max])).toEqual([
        [1, 3],
        [4, 6],
        [7, 9],
        [10, 11],
        [12, 12],
      ]);
      // Verbatim printed row text (first and last rows).
      expect(wise.results[0]!.text).toBe(
        "None of the Wise-women are at the Hill; however, if they " +
          "learn that there are intruders in their sacred place, they " +
          "respond with fury.",
      );
      expect(wise.results[4]!.text).toBe(
        "All six Wise-women are at the Hill, to conduct one of the " +
          "ceremonies where they make offerings to the Sleeper or to " +
          "choose a new Ghost Bird.",
      );

      const gram = entries.find((e) => e.name === "Lost in Mount Gram")!;
      expect(gram.formula).toBe("1d20");
      expect(gram.results).toHaveLength(10);
      expect(gram.results.map((r) => [r.range?.min, r.range?.max])).toEqual([
        [1, 2],
        [3, 4],
        [5, 6],
        [7, 9],
        [10, 10],
        [11, 13],
        [14, 15],
        [16, 17],
        [18, 19],
        [20, 20],
      ]);
      // First and last rows, with the two-column RESULT DESCRIPTION
      // layout rejoined: verbatim description text, wrapped result
      // spliced back into the result name.
      expect(gram.results[0]!.text).toBe(
        "Radgul \u2014 The Company has attracted the attention of " +
          "Radgul, the Orc-chieftain of Mount Gram!",
      );
      expect(gram.results[9]!.text).toBe(
        "A Riddle Solved \u2014 The Player-heroes discover that many " +
          "passages bear hidden Dwarven sigils. If correctly " +
          "interpreted with a DC 15 Intelligence (Riddle) check, they " +
          "let the Company leave Mount Gram from a secret exit.",
      );

      // Inventory check: same dice, same boundaries on every row, and
      // the d12 descriptions match the transcription verbatim.
      if (inventoryFile) {
        const inv = JSON.parse(await readFile(inventoryFile, "utf8")) as {
          tables: TableInventory[];
        };
        const want = (name: string) =>
          inv.tables.find((t) => t.name.includes(name))!;
        const bounds = (rows: { min: number; max: number }[]) =>
          rows.map((r) => [r.min, r.max]);
        expect(bounds(want("WISE-WOMEN").rows)).toEqual(
          wise.results.map((r) => [r.range?.min, r.range?.max]),
        );
        expect(
          wise.results.map((r) => r.text),
          "d12 descriptions must match the inventory verbatim",
        ).toEqual(want("WISE-WOMEN").rows.map((r) => r.description));
        expect(bounds(want("LOST IN MOUNT GRAM").rows)).toEqual(
          gram.results.map((r) => [r.range?.min, r.range?.max]),
        );
      }
    },
  );
});

type TableInventory = {
  name: string;
  dice: string;
  rows: { min: number; max: number; result: string; description: string }[];
};
