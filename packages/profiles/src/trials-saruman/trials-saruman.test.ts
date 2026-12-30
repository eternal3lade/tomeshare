import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { validateEntry } from "@tomeshare/schema";
import {
  assembleSarumanTrials,
  sarumanTrialsActors,
  sarumanTrialsJournals,
} from "../index.js";

const GOLDEN = "../TomeShare-workspace/P34-saruman/flow-maps.json";
const flowFile = [process.env.SARUMAN_FLOW, GOLDEN]
  .filter(Boolean)
  .find((p) => existsSync(p as string));
const golden = flowFile
  ? (JSON.parse(readFileSync(flowFile, "utf8")) as {
      fingerprint: string;
      flow: unknown;
    })
  : undefined;

const OPTS = (fingerprint: string) => ({
  fingerprint,
  bookTitle: "Trials of Saruman",
  edition: "test",
});

describe.skipIf(!golden)("Trials of Saruman golden flow", () => {
  const doc = golden!.flow as never;
  const opts = OPTS(golden!.fingerprint);

  it("assembles the full printed roster, schema-valid with unique ids", () => {
    const entries = assembleSarumanTrials(doc, opts);
    const actors = entries.filter((e) => e.kind === "adversary");
    const tables = entries.filter((e) => e.kind === "table");
    const journals = entries.filter((e) => e.kind === "journal");
    expect(actors.length).toBeGreaterThanOrEqual(36);
    expect(tables.length).toBe(10);
    expect(journals.length).toBe(37);
    const ids = entries.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const e of entries) expect(validateEntry(e).ok).toBe(true);
  });

  it("carries full stat detail on the headline adversaries", () => {
    const actors = sarumanTrialsActors(doc, opts);
    // Automation is adapter-derived (map.ts roll payloads from traits/
    // attacks); the profile must ship the raw structure to build it.
    const saruman = actors.find((a) => a.name.startsWith("Saruman"))!;
    expect(Object.keys(saruman.scores).length).toBe(6);
    expect(saruman.traits.length).toBeGreaterThan(3);
    const ringwraith = actors.find((a) => a.name === "Ringwraith")!;
    expect(Object.keys(ringwraith.stats).length).toBeGreaterThan(6);
    expect(ringwraith.attacks.length).toBeGreaterThan(0);
    const shelob = actors.find((a) => a.name === "Shelob")!;
    expect(shelob.traits.length).toBeGreaterThan(0);
    // Printed LOREMASTER index: every listed adversary is present.
    for (const n of ["Baugrim", "Watcher in the Water", "Húrin Snowhair"])
      expect(actors.some((a) => a.name.includes(n))).toBe(true);
  });

  it("builds the chapter-folder / part-entry / section-page hierarchy", () => {
    const journals = sarumanTrialsJournals(doc, opts);
    const counsel = journals.find(
      (j) => j.name === "Part 1: Raiders from Dunland",
    )!;
    expect(counsel.folderPath).toEqual(["Chapter 1 — The Beast of Dunland"]);
    expect(counsel.splitPages).toBe(true);
    const pageTitles = counsel.body
      .filter((b) => b.type === "heading" && b.level === 2)
      .map((b) => (b as { text: string }).text);
    expect(pageTitles).toContain("Running the Adventure");
    expect(pageTitles).toContain("Counsel at Isengard");
    const intro = journals.find((j) => j.name === "Introduction")!;
    const introPages = intro.body
      .filter((b) => b.type === "heading" && b.level === 2)
      .map((b) => (b as { text: string }).text);
    expect(introPages).toContain("Meeting Saruman the Wise");
    // The Index must not bleed into the Aftermath entry.
    const aftermath = journals.find((j) => j.name === "Aftermath")!;
    const ah = aftermath.body
      .filter((b) => b.type === "heading")
      .map((b) => (b as { text: string }).text);
    expect(ah.some((t) => /Legolas Greenleaf|Gandalf the Grey/.test(t))).toBe(
      false,
    );
  });

  it("embeds the extracted map images as data-URI image blocks", () => {
    const journals = sarumanTrialsJournals(doc, opts);
    const imgs = journals.flatMap((j) =>
      j.body.filter((b) => b.type === "image"),
    ) as { dataUrl?: string }[];
    expect(imgs.length).toBeGreaterThanOrEqual(5);
    for (const im of imgs)
      expect(im.dataUrl?.startsWith("data:image/jpeg;base64,")).toBe(true);
    const crypt = journals.find(
      (j) => j.name === "Part 5: The Crypt of the Smiths",
    )!;
    expect(crypt.body.some((b) => b.type === "image")).toBe(true);
  });
});

describe("Trials of Saruman guards", () => {
  it("throws when the printed anchors are absent (wrong book)", () => {
    expect(() =>
      sarumanTrialsJournals(
        {
          flow: [
            {
              page: 1,
              half: 0,
              width: 600,
              height: 800,
              bodySize: 8.5,
              blocks: [],
            },
          ],
        },
        OPTS("f".repeat(64)),
      ),
    ).toThrow(/anchor missing/);
  });
});
