import { describe, expect, it, vi } from "vitest";
import {
  clearDraft,
  draftScope,
  persistDraft,
  reconcileApplied,
  restoreDraft,
  serializeDraft,
} from "../apps/foundry-module/src/creator-persistence.js";

// Synthetic fixtures only (docs/AGENTS.md rule 2).
const scope = { world: "w1", user: "u1", actor: "Actor.A1" };
const row = (step: string, entry: string, type = step) => ({
  collection: "world.b",
  id: entry.slice(0, 16),
  name: "Synthetic " + type,
  type,
  entry,
  book: "b",
  uuid: `Compendium.world.b.Item.${entry}`,
  synthetic: true,
});
const cultureRow = row("culture", "folk", "race");
const callingRow = row("calling", "job", "class");
const bgRow = row("background", "hunt", "background");
const rows = [cultureRow, callingRow, bgRow];

const state = () => ({
  step: "features",
  selected: {
    culture: cultureRow,
    calling: callingRow,
    background: bgRow,
  },
  scores: { method: "standard", values: [15, 14, 13, 12, 10, 8] },
  scoresApplied: true,
  gearSel: { group0: "1" },
  identity: { name: "N" },
  applied: new Set(["culture"]),
});

describe("autosave payload", () => {
  it("clears deselected keys even when Foundry merges nested flags", async () => {
    const previous = serializeDraft(state(), scope);
    const actor = {
      flags: { tomeshare: { creatorDraft: previous } },
      update: async (patch: Record<string, typeof previous>) => {
        Object.assign(
          previous.selected,
          patch["flags.tomeshare.creatorDraft"].selected,
        );
      },
    };
    await persistDraft(
      actor,
      serializeDraft({ ...state(), selected: { calling: callingRow } }, scope),
    );
    expect(restoreDraft(previous, { scope, rows }).selected).toEqual({
      calling: callingRow,
    });
  });
  it("retains unassigned slots and duplicate rolls across reload", () => {
    const scores = {
      method: "roll",
      values: [12, null, null, null, null, null],
      pool: [12, 12, 13, 10, 9, 8],
    };
    const payload = serializeDraft({ ...state(), scores }, scope);
    expect(restoreDraft(payload, { scope, rows }).scores).toEqual(scores);
  });
  it("round-trips choices and never embeds a sheet snapshot", () => {
    const payload = serializeDraft(state(), scope);
    expect(payload).toMatchObject({
      v: 1,
      scope,
      step: "features",
      selected: { culture: cultureRow.uuid, calling: callingRow.uuid },
      scoresApplied: true,
      gearSel: { group0: "1" },
      identity: { name: "N" },
    });
    const json = JSON.stringify(payload);
    for (const banned of [
      "items",
      "system",
      "_stats",
      "attributes",
      "compendiumSource",
    ])
      expect(json).not.toContain(banned);
    const restored = restoreDraft(structuredClone(payload), { scope, rows });
    expect(restored.selected.culture).toMatchObject({ entry: "folk" });
    expect(restored.selected.calling).toMatchObject({ entry: "job" });
    expect(restored.step).toBe("features");
    expect(restored.scoresApplied).toBe(true);
    expect(restored.gearSel).toEqual({ group0: "1" });
    expect(restored.identity).toEqual({ name: "N" });
  });
});

describe("resume scope and catalogue validation", () => {
  it("refuses drafts saved for another world, user, or actor", () => {
    const payload = serializeDraft(state(), scope);
    for (const patch of [
      { world: "other" },
      { user: "other" },
      { actor: "Actor.Z9" },
    ])
      expect(
        restoreDraft(payload, {
          scope: { ...scope, ...patch },
          rows,
        }),
      ).toBeNull();
  });
  it("refuses unknown versions and malformed payloads", () => {
    expect(restoreDraft({ v: 99, scope }, { scope, rows })).toBeNull();
    for (const bad of [undefined, null, "x", 7, []])
      expect(restoreDraft(bad, { scope, rows })).toBeNull();
  });
  it("drops choices missing from the current catalogue and cascades dependents", () => {
    const payload = serializeDraft(state(), scope);
    payload.selected.background = bgRow.uuid;
    const restored = restoreDraft(payload, { scope, rows: [cultureRow] });
    expect(restored.selected).toEqual({
      culture: expect.objectContaining({ entry: "folk" }),
    });
    expect(restored.dropped).toEqual(
      expect.arrayContaining(["calling", "background"]),
    );
    expect(restored.step).not.toBe("features");
    expect(restored.gearSel).toEqual({});
  });
});

describe("reconciling applied choices after reload", () => {
  const sheetItem = (r: ReturnType<typeof row>, via: string) => {
    const flags =
      via === "entry"
        ? {
            tomeshare: { entryId: r.entry, bundleId: r.book, schemaVersion: 1 },
          }
        : via === "ack"
          ? { dnd5e: { sourceId: r.uuid } }
          : {};
    return {
      type: r.type,
      name: r.name,
      flags,
      _stats: via === "source" ? { compendiumSource: r.uuid } : undefined,
    };
  };
  function actorWith(items: object[]) {
    return { type: "character", items } as never;
  }
  it("detects applied items by entry flag, compendium source, or lost acknowledgement", () => {
    for (const via of ["entry", "source", "ack"] as const) {
      const s = {
        ...state(),
        selected: {
          culture: cultureRow,
          calling: callingRow,
          background: bgRow,
        },
        applied: new Set(),
        scoresApplied: false,
      };
      const applied = reconcileApplied(
        s,
        actorWith([sheetItem(cultureRow, via)]),
      );
      expect([...applied]).toEqual(["culture"]);
      expect(s.applied).toBe(applied);
    }
  });
  it("handles a partial cancellation: culture applied, calling never written", () => {
    const s = { ...state(), applied: new Set() };
    reconcileApplied(s, actorWith([sheetItem(cultureRow, "source")]));
    expect([...s.applied]).toEqual(["culture"]);
    expect(s.committed).toBeFalsy();
    // The cancelled calling must be re-appliable on the next commit.
    expect(s.selected.calling).toBeTruthy();
  });
  it("infers scores-applied after a reload but not inside a live session", () => {
    const s = { ...state(), applied: new Set(), scoresApplied: false };
    reconcileApplied(s, actorWith([sheetItem(cultureRow, "source")]));
    expect(s.scoresApplied).toBe(true);
    // Inside a live session the caller knows whether it wrote scores itself:
    // an item the user added by hand proves nothing about the Creator's own
    // score write, which must still be allowed to happen.
    const t = { ...state(), applied: new Set(), scoresApplied: false };
    reconcileApplied(t, actorWith([sheetItem(cultureRow, "source")]), {
      inferScores: false,
    });
    expect(t.scoresApplied).toBe(false);
    expect([...t.applied]).toEqual(["culture"]);
  });
  it("treats an applied class as scores-applied (no respec) and commits when complete", () => {
    const s = { ...state(), applied: new Set(), scoresApplied: false };
    reconcileApplied(
      s,
      actorWith(
        [cultureRow, callingRow, bgRow].map((r) => sheetItem(r, "source")),
      ),
    );
    expect(s.scoresApplied).toBe(true);
    expect(s.committed).toBe(true);
    expect([...s.applied]).toEqual(
      expect.arrayContaining(["culture", "calling", "background"]),
    );
  });
});

describe("safe save flush and clear", () => {
  it("writes and clears only the draft flag path", async () => {
    const calls: object[] = [];
    const actor = {
      update: vi.fn(async (patch: object) => calls.push(patch)),
    } as never;
    expect(await persistDraft(actor, { v: 1 })).toBe(true);
    expect(await clearDraft(actor)).toBe(true);
    expect(calls).toEqual([
      { "flags.tomeshare.creatorDraft": { v: 1 } },
      { "flags.tomeshare.creatorDraft": null },
    ]);
  });
  it("reports failure instead of throwing when the write is refused", async () => {
    const actor = {
      update: vi.fn(async () => {
        throw Error("no owner");
      }),
    } as never;
    expect(await persistDraft(actor, {})).toBe(false);
    expect(await clearDraft(actor)).toBe(false);
  });
  it("defers the write while a dnd5e advancement dialog is on screen", async () => {
    // A draft flag write during an open advancement manager discards the
    // whole dnd5e advancement ("Sheet changed during advancement"), so the
    // write must wait for the dialog to close.
    const calls: object[] = [];
    const actor = {
      update: vi.fn(async (patch: object) => calls.push(patch)),
    } as never;
    let probes = 0;
    const doc = {
      querySelector: (sel: string) =>
        sel === ".advancement.manager" && ++probes <= 2 ? {} : null,
    };
    const prev = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = doc;
    try {
      expect(await persistDraft(actor, { v: 1 })).toBe(true);
    } finally {
      (globalThis as { document?: unknown }).document = prev;
    }
    expect(probes).toBe(3);
    expect(calls).toEqual([{ "flags.tomeshare.creatorDraft": { v: 1 } }]);
  });
});

describe("draftScope", () => {
  it("binds world, user, and actor identity", () => {
    expect(draftScope({ uuid: "Actor.A1" }, { world: "w", user: "u" })).toEqual(
      {
        world: "w",
        user: "u",
        actor: "Actor.A1",
      },
    );
  });
});
it("persists inline choices without restoring answers for a missing source", () => {
  const answers = { calling: { skill1: ["skills:ath", "skills:ste"] } };
  const draft = serializeDraft(
    { selected: { calling: callingRow }, answers, step: "background" },
    scope,
  );
  expect(restoreDraft(draft, { scope, rows }).answers).toEqual(answers);
  expect(restoreDraft(draft, { scope, rows: [] }).answers).toEqual({
    calling: { skill1: ["skills:ath", "skills:ste"] },
  });
});
