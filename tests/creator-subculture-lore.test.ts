import { expect, it } from "vitest";
import { branches } from "../apps/foundry-module/src/creator-subculture.js";
import { branchLore } from "../apps/foundry-module/src/creator-subculture-lore.js";

function race(name: string, value: string) {
  return { synthetic: true, name, system: { description: { value } } };
}
function options(name: string) {
  return branches({ name, entry: "synthetic:culture" });
}

it.each(["Hobbits of the Shire", "Dwarves of Durin’s Folk", "Elves of Lindon"])(
  "keeps every rule between folded headings for %s",
  (name) => {
    const rules = options(name);
    const sections = rules.map(
      (rule) =>
        `${rule.name.toUpperCase()} Story ${rule.id}.</p><p><strong>Ability Score Increase.</strong> +1. ${rule.features.join(". ")}. Bonus. Another sentence.`,
    );
    const doc = race(name, `<p>Common. Subculture. ${sections.join(" ")}</p>`);
    for (const rule of rules) {
      const expectedFeatures = rule.features
        .map(
          (feature, index) =>
            `<p><strong>${feature}.</strong>${index === rule.features.length - 1 ? " Bonus. Another sentence." : ""}</p>`,
        )
        .join("");
      expect(branchLore(doc, rule)).toBe(
        `<p>Story ${rule.id}.</p><p><strong>Ability Score Increase.</strong> +1.</p>${expectedFeatures}`,
      );
    }
  },
);

it.each(["High Elves", "Wood-elves"])(
  "uses the complete standalone %s description without importing markup",
  (name) => {
    const doc = race(
      name,
      '<p onclick="bad()">Story &amp; history.<img src=x onerror="bad()"></p><h2>Cultural Traits</h2><p>First. Second. Last.</p>',
    );
    expect(branchLore(doc, options(name)[0])).toBe(
      "<p>Story &amp; history.</p><p>Cultural Traits</p><p>First. Second. Last.</p>",
    );
  },
);

it("does not substitute parent or foreign text for a missing section", () => {
  const name = "Hobbits of the Shire";
  const doc = race(name, "<p>Fallohide. HARFOOT Other.</p>");
  expect(branchLore(doc, options(name)[0])).toBe("");
  expect(branchLore(doc, options("High Elves")[0])).toBe("");
  expect(branchLore(undefined, options(name)[0])).toBe("");
});
