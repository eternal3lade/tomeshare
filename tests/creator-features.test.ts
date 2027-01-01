import { expect, it } from "vitest";
import { enrichFeatures } from "../apps/foundry-module/src/enrich-features.js";
import { featureRows } from "../apps/foundry-module/src/creator-features.js";

it("never narrows a closed starting pool to the visible subset", async () => {
  const { rows, calling, culture } = setup();
  expect(await featureRows(rows.slice(1), { calling, culture })).toEqual(
    rows.slice(2, 4),
  );
});
it("does not offer a closed choice with a blocked or patron-only entry", async () => {
  const { rows, calling } = setup();
  for (const excluded of [{ blocked: "Missing book" }, { patron: true }])
    expect(
      await featureRows([{ ...rows[0], ...excluded }, ...rows.slice(1)], {
        calling,
      }),
    ).toEqual([]);
});
function setup() {
  const entries = [
    {
      kind: "class",
      id: "s",
      name: "Scholar",
      progression: [
        { level: 1, cells: { "craft-slots": "1", features: "Crafts" } },
      ],
    },
    {
      kind: "background",
      id: "c",
      name: "Hill Folk",
      tags: ["heroic-culture"],
      body: [{ type: "definition", term: "Starting Virtue", text: "private" }],
    },
    ...["a", "b", "v", "w", "x"].map((id) => ({
      id,
      name: id,
      kind: "feature",
      tags:
        id === "x"
          ? ["virtue", "common"]
          : id < "v"
            ? ["craft", "feature"]
            : ["virtue", "cultural", "section:virtues of the hill folk"],
    })),
  ];
  const flags = enrichFeatures(entries);
  const actor = { items: new Map<string, object>() };
  function doc(type: string, id: string) {
    return {
      actor,
      type,
      system: { advancement: {} },
      flags: {
        tomeshare: {
          schemaVersion: 1,
          bundleId: "bk",
          entryId: type === "race" ? id + ":culture" : id,
          creatorFeatures: flags.get(id),
        },
      },
    };
  }
  const calling = doc("class", "s"),
    culture = doc("race", "c");
  const rows = ["a", "b", "v", "w", "x"].map((entry) => ({
    type: "feat",
    entry,
    name: entry,
    uuid: "Item." + entry,
    book: "bk",
  }));
  return { actor, calling, culture, rows, doc };
}

it("uses only selected sources and preserves catalog rows and order", async () => {
  const { calling, culture, rows } = setup();
  expect(await featureRows(rows, {})).toEqual([]);
  expect(await featureRows(rows, { background: culture })).toEqual([]);
  expect(await featureRows(rows, { calling })).toEqual(rows.slice(0, 2));
  expect(await featureRows(rows, { culture })).toEqual(rows.slice(2, 4));
  expect(JSON.stringify(culture.flags)).not.toContain("private");
  const extra = [
    { ...rows[0], book: "other" },
    { ...rows[1], type: "class" },
  ];
  const result = await featureRows([...extra, ...rows, ...rows], {
    calling,
    culture,
  });
  expect(result).toEqual(rows.slice(0, 4));
  expect(result[0]).toBe(rows[0]);
});

it("consumes each whole pool independently even when a picked row disappears", async () => {
  const { actor, calling, culture, rows, doc } = setup();
  actor.items.set("1", doc("feat", "a"));
  expect(await featureRows(rows.slice(1), { calling, culture })).toEqual(
    rows.slice(2, 4),
  );
  actor.items.set("2", {
    type: "feat",
    _stats: { compendiumSource: "Item.w" },
  });
  expect(await featureRows(rows, { calling, culture })).toEqual([]);
});

it("reserves native choices and grants, not future levels", async () => {
  const { calling, culture, rows } = setup();
  culture.system.advancement = new Map([
    [
      "id",
      {
        type: "ItemChoice",
        configuration: {
          choices: { 0: { count: 1 } },
          pool: [{ uuid: "Item.v" }],
        },
      },
    ],
  ]);
  const grant = {
    type: "ItemGrant",
    level: 2,
    configuration: { items: [{ uuid: "Item.b" }] },
  };
  calling.system.advancement = { grant };
  expect(await featureRows(rows, { calling, culture })).toEqual(
    rows.slice(0, 2),
  );
  grant.level = 1;
  expect(await featureRows(rows, { calling, culture })).toEqual([]);
});

it("fails closed for unconfigured or wrong sources", async () => {
  const { calling, culture, rows, doc } = setup();
  expect(
    await featureRows(rows, {
      calling: doc("class", "unknown"),
      culture: calling,
    }),
  ).toEqual([]);
  expect(await featureRows(rows, { calling: culture })).toEqual([]);
  expect(
    enrichFeatures([
      {
        kind: "class",
        id: "later",
        name: "Scholar",
        progression: [
          { level: 2, cells: { "craft-slots": "1", features: "Crafts" } },
        ],
      },
    ]),
  ).toEqual(new Map());
});
