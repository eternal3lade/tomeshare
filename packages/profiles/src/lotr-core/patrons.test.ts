import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { ContentEntrySchema } from "@tomeshare/schema";
import type { Flow, FlowBlock, FlowPage } from "../flow.js";
import { extractPatronEntries } from "./patrons.js";

const FP = "a".repeat(64);
const OPTS = { fingerprint: FP, bookTitle: "Synthetic", edition: "test" };

function page(pageNo: number, blocks: FlowBlock[]): FlowPage {
  return {
    page: pageNo,
    half: 0,
    width: 612,
    height: 792,
    bodySize: 9,
    blocks,
  };
}
function b(
  text: string,
  size = 9,
  kind: FlowBlock["kind"] = "body",
  x = 74,
  y = 400,
  col = 0,
): FlowBlock {
  return { text, size, x, y, col, kind };
}

/* A fixture mirroring the printed shapes one-for-one (see the module
 * header for the shapes): the p.19 quick-reference table page, a full
 * Balin-style section, a Círdan-style merged-column section, continuations
 * scattered to neighbouring columns, and the landmarks boundary. */
const TABLE = page(19, [
  b("STARTING PATRONS:", 9, "body", 79, 685),
  b("FELLOW SHIP PATRON FAVOURED CALLINGS POINTS", 7, "small", 251, 671),
  b("Balin, son of Fundin Captain, Champion +1", 8, "body", 79, 645),
  b("Bilbo Baggins Scholar, Treasure +2 Hunter", 8, "body", 79, 567),
  b("Círdan the Messenger, Scholar +1 Shipwright", 8, "body", 79, 501),
  b("Gandalf the Grey Captain, Messenger +2", 8, "body", 79, 375),
  b("Gilraen, daughter Champion, Warden 0 of Dírhael", 8, "body", 79, 298),
  b(
    "Lady Goldberry Treasure Hunter, +2 and Tom Bombadil Warden",
    8,
    "body",
    79,
    136,
  ),
]);

const BALIN: FlowPage[] = [
  page(212, [
    b("patrons", 24, "heading", 241, 455),
    b("balin, son of fundin", 12, "subhead", 318, 386, 1),
  ]),
  page(213, [
    b("Balin, Son of Fundin", 13, "subhead", 128, 673),
    b("Medium humanoid (Dwarf)", 9, "body", 131, 657),
    b(
      "OCCUPATION Adventurer, Envoy DISTINCTIVE FEATURES Eager, Honourable LANGUAGES Khuzdul, Westron",
      8,
      "small",
      78,
      643,
    ),
    b("ENCOUNTERING BALIN travels.", 9, "body", 74, 589),
    b(
      "BALIN AS A PATRON Of the Dwarves of Thorin’s Company, he knows",
      9,
      "body",
      74,
      313,
    ),
    b("all he can about Moria.", 8.5, "body", 318, 407, 1),
    b("FELLOWSHIP BONUS ADVANTAGE: BALIN’S COUNSEL", 7, "small", 323, 324, 1),
    b(
      "+1 You can spend a Fellowship point to roll an additional d20.",
      8,
      "small",
      323,
      306,
      1,
    ),
  ]),
];

const CIRDan: FlowPage[] = [
  page(215, [b("círdan the shipwright", 12, "subhead", 317, 674, 1)]),
  page(216, [
    b("Círdan the Shipwright", 13, "subhead", 122, 409),
    b("Medium humanoid (Elf)", 9, "body", 139, 393),
    b(
      "OCCUPATION Emissary, Lore-master DISTINCTIVE FEATURES Lordly, Patient LANGUAGES All",
      8,
      "small",
      78,
      379,
    ),
    b(
      "ENCOUNTERING CÍRDAN dwells. CÍRDAN AS A PATRON he welcomes heroes.",
      9,
      "body",
      74,
      313,
    ),
    b("Imladris seek the counsel of one another.", 8.5, "body", 74, 683),
    b(
      "FELLOWSHIP BONUS ADVANTAGE: THE SHIPWRIGHT’S FORESIGHT",
      7,
      "small",
      79,
      636,
    ),
    b("+1 You can spend a Fellowship point.", 8, "small", 79, 618),
  ]),
];

const BOUNDARY = page(222, [
  b("landmarks", 19.7, "heading", 215, 431, 1),
  b(
    "GILRAEN AS A PATRON should not be collected past the boundary.",
    9,
    "body",
    74,
    300,
  ),
]);

function run(pages: FlowPage[]) {
  const entries = extractPatronEntries(pages, OPTS);
  for (const e of entries) ContentEntrySchema.parse(e);
  return entries.filter((e) => e.tags.includes("patron"));
}

describe("patron extraction", () => {
  it("emits a patron feat with structured favoured-callings/points tail", () => {
    const entries = run([TABLE, ...BALIN, ...CIRDan, BOUNDARY]);
    expect(entries.map((e) => e.name).sort()).toEqual([
      "Balin, Son of Fundin",
      "Círdan the Shipwright",
    ]);
    const balin = entries.find((e) => e.name === "Balin, Son of Fundin")!;
    expect(balin).toMatchObject({
      kind: "feature",
      tags: [
        "patron",
        "fellowship-bonus:1",
        "favoured-calling:Captain",
        "favoured-calling:Champion",
        "lotr-core",
      ],
    });
    expect(balin.provenance.sectionPath).toEqual([
      "patron",
      "Balin, Son of Fundin",
    ]);
    expect(balin.provenance.pages).toEqual([{ start: 212, end: 213 }]);
    const texts = (balin.body as { type: string; text: string }[]).map(
      (p) => p.text,
    );
    expect(texts).toContain("Medium humanoid (Dwarf)");
    expect(texts.some((t) => t.startsWith("OCCUPATION Adventurer"))).toBe(true);
    expect(texts).toContain("ENCOUNTERING BALIN travels.");
    // The sz8.5 tail is rejoined into the AS A PATRON paragraph.
    expect(texts.some((t) => t.startsWith("BALIN AS A PATRON"))).toBe(true);
    expect(texts.find((t) => t.startsWith("BALIN AS A PATRON"))).toContain(
      "he knows all he can about Moria.",
    );
    expect(texts).toContain("FELLOWSHIP BONUS ADVANTAGE: BALIN’S COUNSEL");
    expect(texts).toContain("FAVOURED CALLINGS: Captain, Champion");
    expect(texts).toContain("FELLOWSHIP POINTS: +1");
    expect(balin.warnings).toEqual([]);
  });

  it("splits a merged two-column block at the AS A PATRON marker", () => {
    const entries = run([TABLE, ...BALIN, ...CIRDan, BOUNDARY]);
    const cirdan = entries.find((e) => e.name === "Círdan the Shipwright")!;
    const texts = (cirdan.body as { type: string; text: string }[]).map(
      (p) => p.text,
    );
    expect(texts).toContain("ENCOUNTERING CÍRDAN dwells.");
    expect(texts).toContain(
      "CÍRDAN AS A PATRON he welcomes heroes. Imladris seek the counsel of one another.",
    );
    expect(cirdan.tags).toEqual(
      expect.arrayContaining([
        "favoured-calling:Messenger",
        "favoured-calling:Scholar",
        "fellowship-bonus:1",
      ]),
    );
  });

  it("stops at the landmarks boundary", () => {
    const entries = run([TABLE, ...BALIN, BOUNDARY]);
    expect(entries.map((e) => e.name)).toEqual(["Balin, Son of Fundin"]);
  });

  it("is deterministic under page reordering", () => {
    const a = run([TABLE, ...BALIN, ...CIRDan, BOUNDARY]);
    const b2 = run([...CIRDan, BOUNDARY, TABLE, ...BALIN]);
    expect(b2).toEqual(a);
  });

  it("emits nothing without the patrons chapter opener", () => {
    expect(run([TABLE, ...BALIN.slice(1), ...CIRDan])).toEqual([]);
  });

  it("warns, not crashes, on a section missing its prose", () => {
    const entries = run([
      TABLE,
      page(212, [
        b("patrons", 24, "heading", 241, 455),
        b("bilbo baggins", 12, "subhead", 318, 386, 1),
      ]),
    ]);
    const bilbo = entries.find((e) => e.name === "Bilbo Baggins")!;
    expect(bilbo).toBeDefined();
    expect(bilbo.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "patron-encountering-missing" }),
        expect.objectContaining({ code: "patron-aspatron-missing" }),
      ]),
    );
    // The p.19 row still yields the structured tags/tail.
    expect(bilbo.tags).toEqual(
      expect.arrayContaining([
        "patron",
        "favoured-calling:Scholar",
        "favoured-calling:Treasure Hunter",
        "fellowship-bonus:2",
      ]),
    );
    const texts = (bilbo.body as { type: string; text: string }[]).map(
      (p) => p.text,
    );
    expect(texts).toContain("FAVOURED CALLINGS: Scholar, Treasure Hunter");
    expect(texts).toContain("FELLOWSHIP POINTS: +2");
  });
});

/* The frozen Core golden flow (same fixture the P25/P27 live pipeline
 * uses); skipped where the workspace is absent. */
const GOLDEN_CANDIDATES = [
  "F:/Projects/TomeShare-workspace/inline-fix-flow/flow.json",
];
const golden = GOLDEN_CANDIDATES.find((p) => existsSync(p));

describe.skipIf(!golden)("golden Core flow", () => {
  // Read lazily inside the tests: describe callbacks still run when the
  // suite is skipped, and CI has no workspace fixture.
  const load = () => {
    const flow: Flow & { fingerprint: string } = JSON.parse(
      readFileSync(golden!, "utf8"),
    );
    return extractPatronEntries(flow.flow, {
      fingerprint: flow.fingerprint,
      bookTitle: "The Lord of the Rings Roleplaying Core Rulebook",
      edition: "one",
    });
  };
  it("extracts the full printed roster with clean tags", () => {
    const entries = load();
    expect(entries.map((e) => e.name)).toEqual([
      "Balin, Son of Fundin",
      "Bilbo Baggins",
      "Círdan the Shipwright",
      "Gandalf the Grey",
      "Gilraen the Fair",
      "Tom Bombadil and Goldberry",
    ]);
    for (const e of entries)
      expect((e as { warnings: string[] }).warnings).toEqual([]);
    const tag = (n: string) =>
      entries.find((e) => e.name === n)!.tags as string[];
    expect(tag("Balin, Son of Fundin")).toEqual([
      "patron",
      "fellowship-bonus:1",
      "favoured-calling:Captain",
      "favoured-calling:Champion",
      "lotr-core",
    ]);
    expect(tag("Gilraen the Fair")).toEqual(
      expect.arrayContaining([
        "fellowship-bonus:0",
        "favoured-calling:Champion",
        "favoured-calling:Warden",
      ]),
    );
    expect(tag("Tom Bombadil and Goldberry")).toEqual(
      expect.arrayContaining([
        "fellowship-bonus:2",
        "favoured-calling:Treasure Hunter",
        "favoured-calling:Warden",
      ]),
    );
  });
  it("ends every description with the structured summary lines", () => {
    const entries = load();
    for (const e of entries) {
      const texts = (e.body as { type: string; text: string }[]).map(
        (p) => p.text,
      );
      expect(texts[texts.length - 2]).toMatch(/^FAVOURED CALLINGS: /);
      expect(texts[texts.length - 1]).toMatch(/^FELLOWSHIP POINTS: /);
      expect(texts.some((t) => t.startsWith("OCCUPATION "))).toBe(true);
      expect(texts.some((t) => /^FELLOWSHIP BONUS ADVANTAGE: /.test(t))).toBe(
        true,
      );
    }
  });
});
