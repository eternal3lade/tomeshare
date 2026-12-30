// P34 regression: organize() must not re-home documents that carry a
// profile-declared folderPath chain (ensureFolderChain files them already).
import { describe, expect, it, vi } from "vitest";
import { organize } from "../apps/foundry-module/src/references.js";

interface Fake {
  name: string;
  id: string;
  [k: string]: unknown;
}

class FakeFolder {
  static created: Fake[] = [];
  static n = 0;
  constructor(data: Record<string, unknown>) {
    Object.assign(this, data);
    this.id = `fold${++FakeFolder.n}`;
    FakeFolder.created.push(this as unknown as Fake);
  }
  static async create(data: Record<string, unknown>) {
    return new FakeFolder(data);
  }
}

function makePack(existing: { name: string; id: string }[] = []) {
  const folders = new Map(
    existing.map((f) => [f.id, { name: f.name, folder: null, ...f }]),
  );
  return { folders, collection: "world.x-journalentry" };
}

interface Doc {
  sort: number;
  name: string;
  folder?: string;
  flags: Record<string, unknown>;
}

const entry = (name: string, extra: Record<string, unknown> = {}): Doc => ({
  sort: 1000,
  name,
  flags: {
    tomeshare: {
      provenance: { sectionPath: ["Chapter 1", name] },
      ...extra,
    },
  },
});

describe("organize folder-path guard", () => {
  it("files sectionPath documents in the flat path folder as before", async () => {
    FakeFolder.created = [];
    const pack = makePack();
    vi.stubGlobal("foundry", { documents: { Folder: FakeFolder } });
    const data = entry("Part 2");
    await organize(pack, {
      type: "JournalEntry",
      collection: pack.collection,
      plan: { create: [{ data }], update: [] },
    });
    const created = FakeFolder.created.filter(
      (f) => f.name === "Chapter 1 / Part 2",
    );
    expect(created).toHaveLength(1);
    expect(data.folder).toBe(created[0].id);
  });

  it("leaves folderPath documents where ensureFolderChain put them", async () => {
    FakeFolder.created = [];
    const pack = makePack([{ name: "Chapter 1", id: "chain1" }]);
    vi.stubGlobal("foundry", { documents: { Folder: FakeFolder } });
    const data = entry("Part 1", { folderPath: ["Chapter 1"] });
    data.folder = "chain1";
    await organize(pack, {
      type: "JournalEntry",
      collection: pack.collection,
      plan: { create: [{ data }], update: [] },
    });
    expect(data.folder).toBe("chain1");
    expect(FakeFolder.created.some((f) => String(f.name).includes(" / "))).toBe(
      false,
    );
  });

  it("skips re-homing by folderPath flag even before a folder id is set", async () => {
    FakeFolder.created = [];
    const pack = makePack();
    vi.stubGlobal("foundry", { documents: { Folder: FakeFolder } });
    const data = entry("Part 1", { folderPath: ["Chapter 1"] });
    await organize(pack, {
      type: "JournalEntry",
      collection: pack.collection,
      plan: { create: [{ data }], update: [] },
    });
    expect(data.folder).toBeUndefined();
    expect(FakeFolder.created.some((f) => String(f.name).includes(" / "))).toBe(
      false,
    );
  });
});
