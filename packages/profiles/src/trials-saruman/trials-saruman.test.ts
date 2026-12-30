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

  it("backcheck: title-case anchors and alias heading lines still emit size/type", () => {
    const actors = sarumanTrialsActors(doc, opts);
    // p.139/p.144 print "Medium Undead" with a title-case type word;
    // p.42 names its box's size line one line above the printed name
    // ("SNOW-TROLL" heading, "Large giant" anchor). The sheets must not
    // silently default these to Medium.
    const ringwraith = actors.find((a) => a.name === "Ringwraith")!;
    expect(ringwraith.stats.creature_type).toMatch(/^Medium Undead$/);
    const kinir = actors.find((a) => a.name.startsWith("Kinir"))!;
    expect(kinir.stats.creature_type).toMatch(/^Medium Undead$/);
    const beast = actors.find((a) => a.name === "The Beast of Dunland")!;
    expect(beast.stats.creature_type).toMatch(/^Large giant$/);
  });

  it("backcheck: splits the paired box fused into Baugrim's (Black Uruk Soldier p.70)", () => {
    // The printed page 70 holds TWO boxes: Baugrim's and the indexed
    // "BLACK URUK SOLDIER" one, fused into one text run by reading order.
    // Both must become actors, with each box's own numbers.
    const actors = sarumanTrialsActors(doc, opts);
    const soldier = actors.find((a) => a.name === "Black Uruk Soldier")!;
    expect(soldier).toBeDefined();
    expect(actors.length).toBe(43);
    expect(soldier.stats.creature_type).toMatch(/^Medium humanoid \(Orc\)$/);
    expect(soldier.scores).toMatchObject({
      str: 15,
      dex: 12,
      con: 15,
      int: 9,
      wis: 10,
      cha: 10,
    });
    expect(soldier.stats.armour_class).toMatch(/^16/);
    expect(soldier.stats.hit_points).toMatch(/^32/);
    expect(soldier.stats.challenge).toMatch(/^1 \(200 XP/);
    // In the fused text the traits region lands inside the actions
    // bucket; assert the item SET (and the primary's items' absence).
    const items = new Set(
      [...soldier.traits, ...soldier.attacks, ...soldier.activities].map((i) =>
        i.name.toUpperCase(),
      ),
    );
    expect([...items].sort()).toEqual([
      "AGGRESSIVE",
      "BROAD-BLADED SWORD",
      "HORRIBLE STRENGTH",
      "SHORT SPEAR",
    ]);
    expect(items.has("MULTIATTACK")).toBe(false);
    expect(items.has("YELL OF TRIUMPH")).toBe(false);
    const baugrim = actors.find((a) => a.name === "Baugrim")!;
    expect(baugrim.stats.challenge_rating).toBe("3");
    expect(baugrim.stats.hit_points).toMatch(/^52/);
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

  it("backcheck: de-interleaved columns leave no spliced field values (rc.58)", () => {
    // p.70 printed Baugrim and his Black Uruks as side-by-side boxes whose
    // baselines share y: without a real column split the line merger splices
    // one box's row into the other ("…Westron damage attack). CHALLENGE 1…",
    // doubled LANGUAGES values, half an attack per row).
    const actors = sarumanTrialsActors(doc, opts);
    for (const n of ["Baugrim", "Black Uruk Soldier"]) {
      const a = actors.find((x) => x.name === n)!;
      for (const f of ["languages", "senses"]) {
        const v = a.stats[f] ?? "";
        const first = v.split(",")[0].trim();
        expect(
          v.split(first).length - 1,
          `${n}.${f} doubled: ${v}`,
        ).toBeLessThanOrEqual(1);
        expect(v, `${n}.${f} spilled into the next row`).not.toMatch(
          /CHALLENGE|HP|HIT POINTS|melee weapon|damage attack/i,
        );
      }
    }
    const baugrim = actors.find((a) => a.name === "Baugrim")!;
    const yell = baugrim.activities.find((a) =>
      a.name.startsWith("YELL OF TRIUMPH"),
    )!;
    const text = yell.body.map((b) => ("text" in b ? b.text : "")).join(" ");
    expect(text).toContain("until the start of Baugrim's next turn");
    expect(baugrim.attacks.length).toBeGreaterThanOrEqual(2);
    for (const at of baugrim.attacks) {
      const d = at.body.map((b) => ("text" in b ? b.text : "")).join(" ");
      expect(d, `attack spliced: ${d}`).not.toMatch(
        /can hear him|gains advantage|intimidation\) checks/i,
      );
    }
  });

  it("routes OCCUPATION / DISTINCTIVE FEATURES to bio fields, not traits", () => {
    // The 5e sheet renders these as free-text traits on the main page; the
    // mapper puts stats.occupation/distinctive_features in the biography.
    const actors = sarumanTrialsActors(doc, opts);
    for (const n of ["Finir the Mastersmith", "Gambold"]) {
      const a = actors.find((x) => x.name.startsWith(n))!;
      expect(
        a.traits.some((t) =>
          /OCCUPATION|DISTINCTIVE/.test(t.name.toUpperCase()),
        ),
        `${n}: bio field emitted as trait`,
      ).toBe(false);
      expect(a.stats.occupation?.length).toBeGreaterThan(0);
      expect(a.stats.distinctive_features?.length).toBeGreaterThan(0);
    }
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
