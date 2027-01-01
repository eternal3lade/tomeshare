import { existsSync, readFileSync } from "node:fs";
import { it, expect, vi } from "vitest";
import { assignIds } from "../packages/core/dist/index.js";
import { extractPdf } from "../apps/foundry-module/src/pdf.js";

// Replay layout outputs with their recorded PDF fingerprints, not a hash of JSON.
const recorded = vi.hoisted(() => ({ fingerprint: "", flow: [] }));
vi.mock("../packages/pdf/browser.mjs", () => ({
  fileFlow: () => recorded.flow,
}));
vi.mock("../apps/foundry-module/src/pdf-hash.js", () => ({
  createHash: () => ({
    update: () => ({ digest: () => recorded.fingerprint }),
  }),
}));
const name = "Elladan and Elrohir";
const adversary = { kind: "adversary", name };
it("keeps a hypothetical same-name Elladan and Elrohir adversary distinct by book", () => {
  const id = (digit: string) => assignIds(digit.repeat(64), [adversary]).ids[0];
  expect(id("a")).toBeTruthy();
  expect(id("b")).toBeTruthy();
  expect(id("a")).not.toBe(id("b"));
});

const path = (dir: string) =>
  `../TomeShare-workspace/P25-keepers/${dir}/flow.json`;
it.runIf(["core-regression", "flow2"].every((dir) => existsSync(path(dir))))(
  "checks actual Core and Keepers names and identities, not the hypothetical collision",
  async () => {
    async function replay(dir: string, profile: string) {
      Object.assign(recorded, JSON.parse(readFileSync(path(dir), "utf8")));
      const bundle = await extractPdf(
        new File([], "replay.pdf"),
        undefined,
        profile,
      );
      return bundle.entries as {
        id: string;
        kind: string;
        name: string;
        tags?: string[];
      }[];
    }
    const core = await replay("core-regression", "core");
    const keepers = await replay("flow2", "keepers-elven-rings");
    const patrons = (entries: typeof core) =>
      entries.filter((e) => e.kind === "feature" && e.tags?.includes("patron"));
    expect(patrons(core)).toHaveLength(6);
    expect(patrons(keepers)).toHaveLength(1);
    const key = (e: (typeof core)[number]) =>
      e.kind + ":" + e.name.trim().toLowerCase();
    const names = new Set(core.map(key));
    const twins = (e: (typeof core)[number]) => /elladan|elrohir/i.test(e.name);
    const shared = keepers.map(key).filter((k) => names.has(k));
    expect(shared.filter((k) => !k.startsWith("journal:"))).toEqual([
      "feature:extra language",
    ]);
    expect(shared.filter((k) => k.startsWith("journal:"))).toHaveLength(12);
    expect(
      [...core, ...keepers]
        .filter((e) => key(e) === "feature:extra language")
        .map((e) => e.id),
    ).toEqual(["9cff440157ad96f7", "97237d392788f47f"]);
    expect(core.filter(twins)).toEqual([]);
    // P26: the printed twin block becomes two separate adversary actors.
    expect(keepers.filter(twins)).toMatchObject([
      { kind: "adversary", name: "Elladan", id: "ef7565421c858c49" },
      { kind: "adversary", name: "Elrohir", id: "ee0649188e7dd090" },
      {
        kind: "journal",
        name: "p. 073 — Elladan and Elrohir",
        id: "3f2ff2caef6f200d",
      },
    ]);
    const all = [...core, ...keepers];
    expect(new Set(all.map((e) => e.id)).size).toBe(all.length);
  },
  30000,
);
