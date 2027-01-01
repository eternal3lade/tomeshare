import { afterEach, expect, it, vi } from "vitest";
import {
  openCheckpoint,
  withWriter,
} from "../apps/foundry-module/src/checkpoint.js";

const binding = {
  world: "demo",
  destination: "pack",
  library: "sample",
  manifestDigest: "abc",
  mapper: "1",
};

function storage() {
  const data = new Map<string, string>();
  return {
    data,
    get length() {
      return data.size;
    },
    key: (index: number) => [...data.keys()][index] ?? null,
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  };
}

it("leaves a failed preflight unbound and rechecks competing handles", () => {
  const store = storage();
  const first = openCheckpoint(binding, store);
  expect(first.get("a")).toBeUndefined();
  expect(store.length).toBe(0);
  const next = openCheckpoint({ ...binding, mapper: "2" }, store);
  next.set("a", { phase: "planned" });
  expect(() => first.set("a", {})).toThrow(/stale/i);
  expect(() => first.finish()).toThrow(/stale/i);
  expect(next.get("a")).toEqual({ phase: "planned" });
});

it("bounds storage traffic across 2000 entries and reloads from durable data", () => {
  const store = storage();
  let total = 0;
  let largest = 0;
  const put = store.setItem;
  store.setItem = (key, value) => {
    total += key.length + value.length;
    largest = Math.max(largest, value.length);
    return put(key, value);
  };
  const checkpoint = openCheckpoint(binding, store);
  const count = 2000;
  const record = (id: number) => ({
    id,
    phase: "written",
    hash: "a".repeat(64),
  });
  for (let i = 0; i < count; i++) checkpoint.set(String(i), record(i));
  checkpoint.set("0", { phase: "linked" });
  expect(total).toBeLessThan(count * 512);
  expect(largest).toBeLessThan(1024);
  const copy = storage();
  for (const [key, value] of store.data) copy.setItem(key, value);
  const resumed = openCheckpoint(binding, copy);
  expect(resumed.get("0")).toEqual({ phase: "linked" });
  for (let i = 1; i < count; i++)
    expect(resumed.get(String(i))).toEqual(record(i));
  resumed.finish();
  expect(copy.length).toBe(0);
});

const rootKey = 'tomeshare:checkpoint:["demo","pack"]';

it("keeps legacy progress until a bounded migration commits", () => {
  const store = storage();
  const legacy = JSON.stringify({
    binding: JSON.stringify([
      binding.library,
      binding.manifestDigest,
      binding.mapper,
    ]),
    records: { a: { phase: "planned" }, b: { phase: "linked" } },
  });
  store.setItem(rootKey, legacy);
  const checkpoint = openCheckpoint(binding, store);
  expect(checkpoint.get("a")).toEqual({ phase: "planned" });
  const put = store.setItem;
  store.setItem = (key, value) => {
    if (key === rootKey) throw new Error("quota");
    return put(key, value);
  };
  expect(() => checkpoint.set("a", { phase: "written" })).toThrow("quota");
  expect([...store.data]).toEqual([[rootKey, legacy]]);
  store.setItem = put;
  checkpoint.set("a", { phase: "written" });
  expect(store.getItem(rootKey)).not.toContain("linked");
  const resumed = openCheckpoint(binding, store);
  expect(resumed.get("a")).toEqual({ phase: "written" });
  expect(resumed.get("b")).toEqual({ phase: "linked" });
  resumed.finish();
  expect(store.length).toBe(0);
});

it("refreshes an old handle after finish and an equal-size restart", () => {
  const store = storage();
  const old = openCheckpoint(binding, store);
  old.set("a", 1);
  openCheckpoint(binding, store).finish();
  openCheckpoint(binding, store).set("b", 2);
  expect(old.get("b")).toBe(2);
  expect(old.get("a")).toBeUndefined();
});

it("rolls back failed publication on first write and append", () => {
  const store = storage();
  const checkpoint = openCheckpoint(binding, store);
  const put = store.setItem;
  for (const id of ["a", "b"]) {
    const before = [...store.data];
    store.setItem = (key, value) => {
      if (key === rootKey) throw new Error("quota");
      return put(key, value);
    };
    expect(() => checkpoint.set(id, {})).toThrow("quota");
    expect([...store.data]).toEqual(before);
    expect(checkpoint.get(id)).toBeUndefined();
    expect(openCheckpoint(binding, store).get(id)).toBeUndefined();
    store.setItem = put;
    checkpoint.set(id, {});
  }
});

it("fails closed if a committed slot is missing", () => {
  const store = storage();
  const checkpoint = openCheckpoint(binding, store);
  checkpoint.set("a", 1);
  for (const key of store.data.keys())
    if (key !== rootKey) store.removeItem(key);
  expect(() => checkpoint.get("a")).toThrow(/invalid/i);
  expect(() => openCheckpoint(binding, store)).toThrow(/invalid/i);
});

it("resumes interrupted cleanup without exposing a partial checkpoint", () => {
  const store = storage();
  const checkpoint = openCheckpoint(binding, store);
  checkpoint.set("a", 1);
  checkpoint.set("b", 2);
  const remove = store.removeItem;
  let calls = 0;
  store.removeItem = (key) => {
    if (++calls === 2) throw new Error("interrupted");
    return remove(key);
  };
  expect(() => checkpoint.finish()).toThrow("interrupted");
  const resumed = openCheckpoint(binding, store);
  expect(resumed.get("b")).toBeUndefined();
  resumed.finish();
  expect(store.length).toBe(0);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("holds the local guard through async work and releases it on failure", async () => {
  vi.stubGlobal("navigator", {});
  const blocked = vi.fn();
  const run = withWriter("demo", async () => {
    await Promise.resolve();
    await expect(withWriter("demo", blocked)).rejects.toThrow(/writer/i);
    expect(await withWriter("other", () => 3)).toBe(3);
    throw new Error("interrupted");
  });
  await expect(run).rejects.toThrow("interrupted");
  expect(blocked).not.toHaveBeenCalled();
  expect(await withWriter("demo", () => 4)).toBe(4);
});

it("requests a nonblocking world lock and never runs on denial", async () => {
  let granted = false;
  const request = vi.fn(
    async (
      _name: string,
      _options: object,
      run: (lock: object | null) => unknown,
    ) => run(granted ? {} : null),
  );
  vi.stubGlobal("navigator", { locks: { request } });
  const work = vi.fn(() => 5);
  await expect(withWriter("demo", work)).rejects.toThrow(/writer/i);
  expect(work).not.toHaveBeenCalled();
  granted = true;
  expect(
    await withWriter("demo", async () => {
      await expect(withWriter("demo", work)).rejects.toThrow(/writer/i);
      return work();
    }),
  ).toBe(5);
  expect(request).toHaveBeenCalledTimes(2);
  expect(request).toHaveBeenCalledWith(
    expect.stringContaining("demo"),
    expect.objectContaining({ ifAvailable: true }),
    expect.any(Function),
  );
});

it("resumes the latest metadata per entry and clears only the finished destination", () => {
  const store = storage();
  vi.stubGlobal("localStorage", store);
  const checkpoint = openCheckpoint(binding);
  expect(checkpoint.get("constructor")).toBeUndefined();
  checkpoint.set("a", { phase: "planned" });
  checkpoint.set("__proto__", { phase: "linked" });
  const record = { phase: "written", ids: ["x"], attempt: 2 };
  checkpoint.set("a", record);
  const resumed = openCheckpoint(binding, store);
  expect(resumed.get("a")).toEqual(record);
  expect(resumed.get("__proto__")).toEqual({ phase: "linked" });
  for (const change of [{ world: "other" }, { destination: "other" }]) {
    const other = openCheckpoint({ ...binding, ...change }, store);
    expect(other.get("a")).toBeUndefined();
    other.set("a", { phase: "planned" });
    other.finish();
  }
  expect(openCheckpoint(binding).get("a")).toEqual(record);
  resumed.finish();
  expect(resumed.get("a")).toBeUndefined();
  expect(openCheckpoint(binding).get("__proto__")).toBeUndefined();
});

it.each(["library", "manifestDigest", "mapper"])(
  "rejects stale %s without losing progress",
  (key) => {
    const store = storage();
    const original = openCheckpoint(binding, store);
    original.set("a", { phase: "written" });
    const changed = { ...binding, [key]: "changed" };
    expect(() => openCheckpoint(changed, store)).toThrow(/stale/i);
    expect(openCheckpoint(binding, store).get("a")).toEqual({
      phase: "written",
    });
    original.finish();
    expect(openCheckpoint(changed, store).get("a")).toBeUndefined();
  },
);

it("keeps fallback memory private to each open", () => {
  vi.stubGlobal("localStorage", undefined);
  const checkpoint = openCheckpoint(binding);
  checkpoint.set("a", { phase: "planned" });
  expect(checkpoint.get("a")).toEqual({ phase: "planned" });
  expect(openCheckpoint(binding).get("a")).toBeUndefined();
  checkpoint.finish();
  expect(checkpoint.get("a")).toBeUndefined();
});

it("does not report progress after a failed durable write", () => {
  const store = storage();
  const checkpoint = openCheckpoint(binding, store);
  checkpoint.set("a", { phase: "planned" });
  vi.spyOn(store, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  expect(() => checkpoint.set("a", { phase: "written" })).toThrow("quota");
  expect(checkpoint.get("a")).toEqual({ phase: "planned" });
});
