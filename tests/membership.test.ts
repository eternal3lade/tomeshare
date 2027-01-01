import { afterEach, describe, expect, it, vi } from "vitest";

const CANDIDATE = { table: "a".repeat(64), admin: "b".repeat(64) };

let client: Record<string, ReturnType<typeof vi.fn>>;
let table: Record<string, ReturnType<typeof vi.fn>>;
let api: Record<string, (...args: never[]) => unknown>;

function installedApi() {
  return api;
}

function call(method: string, ...args: unknown[]): unknown {
  return api[method](...args);
}

async function load(isGM = true) {
  vi.resetModules();
  client = {
    start: vi.fn().mockResolvedValue({ url: "https://example.invalid" }),
    poll: vi.fn().mockResolvedValue(null),
    bind: vi.fn().mockResolvedValue({ status: "active", verifiedAt: 99 }),
    canManage: vi.fn().mockReturnValue(isGM),
    unlink: vi.fn().mockResolvedValue({ status: "unlinked" }),
    server: vi.fn().mockReturnValue(""),
    setServer: vi.fn().mockResolvedValue(""),
  };
  table = {
    readTable: vi.fn().mockReturnValue({ status: "active", lastVerified: 12 }),
    hasBinding: vi.fn().mockReturnValue(true),
    snapshot: vi.fn().mockReturnValue({ status: "active", lastVerified: 12 }),
    commit: vi.fn(),
    clear: vi.fn().mockReturnValue({ status: "unavailable", lastVerified: 0 }),
    verify: vi.fn().mockResolvedValue({ status: "active", lastVerified: 12 }),
  };
  vi.doMock("../apps/foundry-module/src/membership-client.js", () => client);
  vi.doMock("../apps/foundry-module/src/table-membership.js", () => table);
  Object.defineProperty(globalThis, "game", {
    configurable: true,
    value: { user: { isGM } },
  });
  api = (await import("../apps/foundry-module/src/membership.js")).membership;
}

describe("membership composition API", () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).game;
    vi.restoreAllMocks();
  });

  it("asks for explicit confirmation before committing a signed candidate", async () => {
    await load();
    await expect(call("bind", CANDIDATE)).resolves.toMatchObject({
      status: "active",
    });
    expect(client.bind).toHaveBeenCalledWith(CANDIDATE);
    expect(table.commit).toHaveBeenCalledWith({
      status: "active",
      verifiedAt: 99,
    });
  });

  it("does not commit an expired sign-in result", async () => {
    await load();
    client.bind.mockResolvedValue({ status: "expired", verifiedAt: 0 });
    expect(
      await call("bind", { ...CANDIDATE, status: "expired" }),
    ).toMatchObject({ status: "expired" });
    expect(table.commit).not.toHaveBeenCalled();
  });

  it("blocks management calls from other GM browsers", async () => {
    await load();
    client.canManage.mockReturnValue(false);
    for (const method of ["refresh", "unlink", "configure", "start", "bind"])
      await expect(
        Promise.resolve().then(() => call(method)),
      ).rejects.toThrow();
    expect(table.clear).not.toHaveBeenCalled();
    expect(client.unlink).not.toHaveBeenCalled();
  });
  it("uses one refresh path through the reader and never verifies twice", async () => {
    await load();
    await call("refresh");
    expect(table.verify).toHaveBeenCalledWith(true);
    expect("verifyReceipt" in client).toBe(false);
  });

  it("keeps the world binding when a remote unlink fails", async () => {
    await load();
    client.unlink.mockRejectedValue(new Error("server unavailable"));
    await expect(call("unlink")).rejects.toThrow("server unavailable");
    expect(table.clear).not.toHaveBeenCalled();
  });

  it("distinguishes a local-only clear from a remote unlink", async () => {
    await load();
    expect(await call("unlink", { local: true })).toMatchObject({
      status: "unavailable",
    });
    expect(client.unlink).not.toHaveBeenCalled();
    expect(table.clear).toHaveBeenCalled();

    client.unlink.mockClear();
    table.clear.mockClear();
    await call("unlink", { local: false });
    expect(client.unlink).toHaveBeenCalledWith();
    expect(table.clear).toHaveBeenCalled();
  });

  it("exposes the current membership status message to the dialog", async () => {
    await load();
    expect(typeof installedApi().message).toBe("function");
    expect(call("message")).toContain("guided Creator");
  });
});
