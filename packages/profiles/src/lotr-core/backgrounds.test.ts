import { describe, expect, it } from "vitest";
import { validateEntry } from "@tomeshare/schema";
import type { FlowPage } from "../flow.js";
import {
  backgroundEntries,
  extractBackgrounds,
  extractBackgroundsFromFlow,
} from "./backgrounds.js";

describe("extractBackgrounds (P12)", () => {
  it("extracts background suggestions with proficiencies and features", () => {
    const text =
      "CARAVAN WARD. You spent years guarding merchants along dangerous roads. Skill Proficiencies: Athletics, Perception. Tool Proficiency: Land vehicles. Distinctive Features: Weather-beaten cloak.";
    const res = extractBackgrounds(text);
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({
      name: "Caravan Ward",
      text: "You spent years guarding merchants along dangerous roads.",
      skillProficiencies: "Athletics, Perception",
      toolProficiency: "Land vehicles",
      distinctiveFeatures: "Weather-beaten cloak",
    });
  });
});

const fp = "a".repeat(64);
const blk = (kind: string, size: number, text: string, y: number) =>
  ({
    kind,
    col: 0,
    x: 10,
    y,
    size,
    text,
  }) as never;
const bgPage = (page: number, blocks: never[]): FlowPage =>
  ({ page, width: 400, height: 700, bodySize: 8.5, blocks }) as never;

describe("extractBackgroundsFromFlow (P12)", () => {
  const flow: FlowPage[] = [
    bgPage(31, [
      blk("subhead", 12, "backgrounds", 302),
      blk(
        "body",
        8.5,
        "Players choosing a background receive a brief history.",
        287,
      ),
      blk(
        "body",
        9,
        "GATE TENDER. You grew up watching the great gate. Skill Proficiencies: Insight, Perception. Tool Proficiency: Smith's tools. Distinctive Features: Watchful.",
        280,
      ),
      blk(
        "body",
        9,
        "CUSTOMISING A SIDEBAR Players may want to tweak things.",
        200,
      ),
      blk(
        "body",
        9,
        "AND FORGE KEEPER You served a long forge-fire. Skill Proficiencies: Athletics Tool Proficiency: Smith's tools Distinctive Features: Proud",
        150,
      ),
    ]),
    bgPage(32, [
      blk("subhead", 12, "backgrounds", 302),
      blk(
        "body",
        9,
        "The story continues here for the previous background.",
        280,
      ),
    ]),
    bgPage(60, [
      blk("subhead", 12, "adversaries", 302),
      blk(
        "body",
        9,
        "MISLEADING OUTSIDE Someone Else. Skill Proficiencies: Stealth.",
        200,
      ),
    ]),
  ];
  it("finds printed backgrounds only, with page provenance", () => {
    const res = extractBackgroundsFromFlow(flow);
    expect(res.map((b) => b.name)).toEqual(["Gate Tender", "And Forge Keeper"]);
    expect(res.every((b) => b.page === 31)).toBe(true);
    expect(res[0].skillProficiencies).toBe("Insight, Perception");
  });
  it("follows the section across columns and an unheaded page, stopping at headings and gaps", () => {
    const label = "Skill Proficiencies: Insight, Survival.";
    const res = extractBackgroundsFromFlow([
      bgPage(6, [
        blk("body", 9, `EARLY TRAIT Example. ${label}`, 500),
        blk("subhead", 12, "backgrounds", 400),
        blk("body", 9, "HILL-SCOUT You watched", 300),
      ]),
      bgPage(7, [
        blk("body", 9, `the ridge. ${label}`, 600),
        blk(
          "body",
          9,
          "Tool Proficiency: Flute. Distinctive Features: Alert.",
          500,
        ),
        blk("body", 9, `A NEW FACE A traveller arrived. ${label}`, 400),
      ]),
      bgPage(9, [blk("body", 9, `OTHER ONE Example. ${label}`, 600)]),
      bgPage(10, [blk("subhead", 12, "backgrounds", 400)]),
      bgPage(11, [
        blk("heading", 30, "Chapter", 600),
        blk("body", 9, `OTHER TWO Example. ${label}`, 400),
      ]),
    ]);
    expect(res.map((b) => b.name)).toEqual(["Hill-Scout", "A New Face"]);
    expect(res[0]).toMatchObject({
      page: 6,
      text: "You watched the ridge.",
      toolProficiency: "Flute",
      distinctiveFeatures: "Alert",
    });
  });
  it("builds schema-valid structured background entries", () => {
    const entries = backgroundEntries(flow, fp, { bookTitle: "Demo" });
    expect(entries).toHaveLength(2);
    for (const e of entries) expect(validateEntry(e).ok).toBe(true);
    const a = entries[0] as never as Record<string, never>;
    expect(a.skillProficiencies).toEqual(["Insight", "Perception"]);
    expect(a.toolProficiencies).toEqual(["Smith's tools"]);
    expect(JSON.stringify(a.body)).not.toContain("Skill Proficiencies");
    expect(JSON.stringify(a.body)).toContain("Watchful");
    expect(new Set(entries.map((e) => e.id)).size).toBe(2);
  });
});
