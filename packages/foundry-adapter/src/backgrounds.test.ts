import { describe, expect, it } from "vitest";
import type { ContentEntry } from "@tomeshare/schema";
import { mapBackgroundEntry } from "./backgrounds.js";

const prov = {
  book: { fingerprint: "a".repeat(64), title: "Test" },
  pages: [{ start: 1 }],
  sectionPath: [],
};

type MappedItem = {
  type: string;
  name: string;
  system: {
    description: { value: string };
    advancement: Record<
      string,
      {
        _id: string;
        type: string;
        level: number;
        configuration: {
          mode: string;
          allowReplacements: boolean;
          grants: string[];
          choices: { count: number; pool: string[] }[];
        };
      }
    >;
  };
  flags: { tomeshare: Record<string, string> };
};
function itemData(p: NonNullable<ReturnType<typeof mapBackgroundEntry>>) {
  return p.data as unknown as MappedItem;
}

describe("mapBackgroundEntry (P12)", () => {
  it("maps a background entry to an Item (background) payload", () => {
    const entry: ContentEntry = {
      id: "1234567890abcdef",
      kind: "background",
      name: "Caravan Ward",
      body: [{ type: "paragraph", text: "Guarded merchant roads." }],
      skillProficiencies: ["Athletics"],
      toolProficiencies: ["Land vehicles"],
      provenance: prov,
      tags: ["lotr-core", "backgrounds"],
    };
    const payload = mapBackgroundEntry(
      entry as unknown as ContentEntry,
      "b".repeat(16),
      {
        tomeshare: { entryId: entry.id },
      },
    );
    expect(payload).not.toBeNull();
    expect(payload!.documentType).toBe("Item");
    expect(itemData(payload!).type).toBe("background");
    expect(itemData(payload!).name).toBe("Caravan Ward");
    expect(itemData(payload!).system.description.value).toContain(
      "Guarded merchant roads",
    );
    // Printed proficiencies become one mechanical Trait node (origins24
    // shape); dnd5e has no key for "Land vehicles" so it is not granted.
    expect(itemData(payload!).system.advancement["1"]).toMatchObject({
      _id: expect.stringMatching(/^[A-Za-z0-9]{16}$/),
      type: "Trait",
      level: 0,
      configuration: {
        mode: "default",
        allowReplacements: false,
        grants: ["skills:ath"],
      },
    });
    expect(itemData(payload!).flags.tomeshare.entryId).toBe(
      "1234567890abcdef:background",
    );
  });

  it("does not map culture backgrounds (they keep the culture path)", () => {
    const entry: ContentEntry = {
      id: "1234567890abcdef",
      kind: "background",
      name: "Dwarves of Durin's Folk",
      body: [{ type: "paragraph", text: "A heroic culture." }],
      skillProficiencies: ["Craft"],
      toolProficiencies: [],
      provenance: prov,
      tags: ["lotr-core", "culture"],
    };
    expect(
      mapBackgroundEntry(entry as unknown as ContentEntry, "b".repeat(16), {
        tomeshare: {},
      }),
    ).toBeNull();
  });

  it('translates book skills and renders "X or Y" as bounded choice pools', () => {
    const entry: ContentEntry = {
      id: "abcdef1234567890",
      kind: "background",
      name: "Bitter Exile",
      body: [{ type: "paragraph", text: "Cast out from home." }],
      skillProficiencies: ["Explore", "Old Lore", "Riddle"],
      toolProficiencies: [
        "Cook’s utensils or herbalism kit",
        "Cobbler’s tools, leatherworker’s tools, or weaver’s tools",
        "A musical instrument of your choice",
      ],
      provenance: prov,
      tags: ["lotr-core", "backgrounds"],
    };
    const payload = mapBackgroundEntry(
      entry as unknown as ContentEntry,
      "b".repeat(16),
      { tomeshare: {} },
    );
    const cfg = itemData(payload!).system.advancement["1"].configuration;
    // Explore/Old Lore map to their dnd5e analogues; Riddle has no key and
    // stays prose-only. Choice strings become count-1 pools, never grants.
    expect(cfg.grants).toEqual(["skills:inv", "skills:his"]);
    expect(cfg.choices).toEqual(
      expect.arrayContaining([
        { count: 1, pool: ["tool:art:cook", "tool:art:herb"] },
        {
          count: 1,
          pool: [
            "tool:art:cobbler",
            "tool:art:leatherworker",
            "tool:art:weaver",
          ],
        },
        { count: 1, pool: ["tool:mus:*"] },
      ]),
    );
  });

  it("returns null for non-background entries", () => {
    const entry: ContentEntry = {
      id: "1234567890abcdef",
      kind: "feature",
      name: "Some Feature",
      body: [{ type: "paragraph", text: "Feature text." }],
      provenance: prov,
      tags: ["lotr-core"],
    };
    expect(
      mapBackgroundEntry(entry as unknown as ContentEntry, "b".repeat(16), {
        tomeshare: {},
      }),
    ).toBeNull();
  });
});
