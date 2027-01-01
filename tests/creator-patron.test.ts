import { expect, it } from "vitest";
import {
  identityHtml,
  identityPatch,
} from "../apps/foundry-module/src/creator-identity.js";

it("renders no Patron control in Identity; the Patron step owns that choice", () => {
  const patrons = [
    { name: "A & B", uuid: "Compendium.world.test.Item.one", patron: true },
  ];
  expect(identityHtml({}, {}, patrons)).not.toContain('data-identity="patron"');
  expect(identityHtml({}, {}, patrons)).not.toContain("Patron");
});

it("saves a stable source link without granting items", () => {
  const patrons = [
    { name: "A & B", uuid: "Compendium.world.test.Item.one", patron: true },
  ];
  const draft = { patron: patrons[0]!.uuid };
  expect(identityPatch({}, draft, patrons)).toEqual({
    "flags.tomeshare.patron": draft.patron,
  });
  const saved = { flags: { tomeshare: draft } };
  expect(identityPatch(saved, draft, patrons)).toEqual({});
  expect(identityPatch(saved, { patron: "" }, patrons)).toEqual({
    "flags.tomeshare.patron": null,
  });
  expect(() => identityPatch({}, draft, [])).toThrow(/patron/i);
});
