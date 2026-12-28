import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const HEX = "a".repeat(64);
const HOUR = 3_600_000;
const WEEK = 7 * 24 * HOUR;
type Snapshot = { status: string; lastVerified: number };
type Result = Snapshot;
let verifyReceipt: ReturnType<typeof vi.fn>;
type ReaderMethod = (...args: unknown[]) => unknown;
let reader: Record<string, ReaderMethod>;

function install(isGM = true): void {
  Object.defineProperty(globalThis, "game", {
    configurable: true,
    value: { user: { isGM } },
  });
  verifyReceipt = vi.fn();
}

async function load(): Promise<void> {
  vi.resetModules();
  vi.doMock("../apps/foundry-module/src/membership-client.js", () => ({
    verifyReceipt,
  }));
  reader =
    (await import("../apps/foundry-module/src/table-membership.production.js")) as unknown as Record<
      string,
      ReaderMethod
    >;
}

function call(method: string, ...args: unknown[]): unknown {
  return reader[method](...args);
}

function readTable(isGM: boolean): Snapshot {
  return call("readTable", { isGM }) as Snapshot;
}

function currentSnapshot(): Snapshot {
  return call("snapshot") as Snapshot;
}

async function verify(force = false): Promise<Result> {
  return call("verify", force) as Promise<Result>;
}

describe("production table membership", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-26T12:00:00Z"));
  });
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).game;
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unmock("../apps/foundry-module/src/table-membership.production.js");
  });

  it("fails closed with no local credential", async () => {
    install();
    await load();
    verifyReceipt.mockResolvedValue({ status: "expired", verifiedAt: 0 });
    expect(await verify()).toMatchObject({ status: "expired" });
    expect(readTable(true)).toMatchObject({
      status: "expired",
    });
  });

  it("verifies a signed receipt and exposes its verifiedAt for offline grace", async () => {
    install();
    await load();
    const verifiedAt = Date.now();
    verifyReceipt.mockResolvedValue({ status: "active", verifiedAt });
    expect(await verify()).toEqual({
      status: "active",
      lastVerified: verifiedAt,
    });
    vi.advanceTimersByTime(HOUR);
    verifyReceipt.mockResolvedValue({ status: "unavailable", verifiedAt: 0 });
    expect(await verify()).toEqual({
      status: "offline",
      lastVerified: verifiedAt,
    });
    expect(readTable(false)).toMatchObject({
      status: "offline",
      lastVerified: verifiedAt,
    });
    vi.advanceTimersByTime(WEEK - HOUR);
    expect(readTable(true)).toMatchObject({
      status: "offline",
      lastVerified: verifiedAt,
    });
  });

  it("caches active receipts for one hour and serializes refreshes", async () => {
    install();
    await load();
    verifyReceipt.mockResolvedValue({
      status: "active",
      verifiedAt: Date.now(),
    });
    await verify();
    expect(verifyReceipt).toHaveBeenCalledTimes(1);
    await verify();
    expect(verifyReceipt).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(HOUR);
    verifyReceipt.mockResolvedValue({ status: "expired", verifiedAt: 0 });
    const [first, second] = await Promise.all([verify(), verify()]);
    expect(first).toEqual(second);
    expect(verifyReceipt).toHaveBeenCalledTimes(2);
    expect(first).toMatchObject({ status: "expired", lastVerified: 0 });
  });

  it("does not verify or mutate state on a player client", async () => {
    install(false);
    await load();
    call("__test", { status: "active", lastVerified: Date.now() });
    await verify();
    expect(verifyReceipt).not.toHaveBeenCalled();
    expect(readTable(false)).toMatchObject({
      status: "active",
    });
  });

  it("accepts only a complete receipt on explicit bind", async () => {
    install();
    await load();
    call("commit", { table: HEX, status: "active", verifiedAt: Date.now() });
    expect(currentSnapshot()).toMatchObject({ status: "active" });
    call("commit", { table: HEX, status: "bogus", verifiedAt: Date.now() });
    expect(currentSnapshot().status).not.toBe("bogus");
  });
});
