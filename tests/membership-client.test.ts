import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type MockClient = {
  canManage: () => boolean;
  server: () => string;
  setServer: (v: string) => Promise<string>;
  start: () => Promise<{ url: string; table: string; poll: string }>;
  poll: (session: {
    table: string;
    poll: string;
  }) => Promise<Record<string, unknown> | null>;
  bind: (
    candidate: Record<string, unknown>,
  ) => Promise<Record<string, unknown>>;
  verifyReceipt: () => Promise<Record<string, unknown>>;
  unlink: (options?: { local?: boolean }) => Promise<Record<string, unknown>>;
};
type MockResponse = { status: number; json: () => Promise<unknown> };
const KEY = "tomeshare-membership-admin";
let client: MockClient;
let storageMap: Map<string, string>;
let settings: Map<string, string>;
let fetchMock: { url: string; options: Record<string, unknown> }[];

function token() {
  return "a".repeat(64);
}

function jsonResponse(status: number, body: unknown): MockResponse {
  return { status, json: async () => body };
}

function makeFetch() {
  return vi.fn(async (url: unknown, options: Record<string, unknown>) => {
    fetchMock.push({ url: String(url), options });
    return jsonResponse(200, {
      status: "active",
      table: token(),
      verifiedAt: Date.now(),
    });
  });
}

function define(key: string, value: unknown): void {
  Object.defineProperty(globalThis, key, { configurable: true, value });
}

function install() {
  storageMap = new Map<string, string>();
  settings = new Map<string, string>([
    ["membershipServer", "https://membership.invalid"],
    ["membershipTable", token()],
  ]);
  define("localStorage", {
    getItem: (k: string) => storageMap.get(k) ?? null,
    setItem: (k: string, v: string) => storageMap.set(k, v),
    removeItem: (k: string) => storageMap.delete(k),
  });
  define("game", {
    user: { isGM: true },
    settings: {
      register: vi.fn(),
      get: (_m: string, k: string) => settings.get(k) ?? "",
      set: vi.fn(async (_m: string, k: string, v: string) => {
        settings.set(k, v);
      }),
    },
  });
  fetchMock = [];
  define("fetch", makeFetch());
}

function receipt(overrides: Record<string, unknown> = {}) {
  return {
    table: token(),
    status: "active",
    verifiedAt: Date.now(),
    ...overrides,
  };
}

function respond(status: number, body: unknown) {
  define(
    "fetch",
    vi.fn(async (url: unknown, options: Record<string, unknown>) => {
      fetchMock.push({ url: String(url), options });
      return jsonResponse(status, body);
    }),
  );
}

describe("membership browser client", () => {
  beforeEach(async () => {
    vi.resetModules();
    install();
    client = await import("../apps/foundry-module/src/membership-client.js");
  });
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).localStorage;
    delete (globalThis as Record<string, unknown>).game;
    delete (globalThis as Record<string, unknown>).fetch;
    vi.restoreAllMocks();
  });

  it("starts a bounded sign-in session with a random table ID and the Worker poll token", async () => {
    settings.set("membershipTable", "");
    const state = "c".repeat(128);
    respond(200, {
      poll: token(),
      url: "https://patreon.invalid/oauth/authorize?state=" + state,
    });
    const started = await client.start();
    expect(started.table).toMatch(/^[0-9a-f]{64}$/);
    expect(started.poll).toBe(token());
    expect(started.url).toContain("state=" + state);
    expect(settings.get("membershipTable")).toBe(started.table);
    expect(fetchMock[0].options.headers).toEqual({
      "content-type": "application/json",
    });
  });

  it.each([undefined, "bad", "A".repeat(64), [token()]])(
    "rejects invalid Worker poll token %#",
    async (poll) => {
      respond(200, { url: "https://patreon.invalid/?state=x", poll });
      await expect(client.start()).rejects.toThrow("unavailable");
    },
  );

  it("registers hidden membership settings before reading them", async () => {
    Object.defineProperty(globalThis, "game", {
      configurable: true,
      value: {
        user: { isGM: true },
        settings: {
          register: vi.fn(),
          settings: { has: vi.fn(() => false) },
          get: vi.fn(() => ""),
          set: vi.fn(async () => {}),
        },
      },
    });
    expect(client.server()).toBe("");
    const mockSettings = globalThis.game.settings;
    expect(mockSettings.register).toHaveBeenCalledWith(
      "tomeshare-import",
      "membershipServer",
      expect.objectContaining({ scope: "world", config: false }),
    );
  });

  it("never puts the local token in world settings and rejects unsafe URLs", async () => {
    await expect(
      client.setServer("https://example.invalid/path"),
    ).rejects.toThrow("configured");
    settings.set("membershipServer", "http://localhost:8787");
    expect(client.server()).toBe("http://localhost:8787");
    settings.set("membershipServer", "http://example.invalid");
    expect(client.server()).toBe("");
  });

  it("reports unmanaged and a local binding as expired without contacting the Worker", async () => {
    expect(client.canManage()).toBe(false);
    expect(await client.verifyReceipt()).toMatchObject({ status: "expired" });
    expect(fetchMock).toHaveLength(0);
  });

  it("returns a candidate only after an authenticated /poll and does not persist it", async () => {
    const admin = "b".repeat(64);
    settings.set("membershipServer", "http://localhost:8787");
    respond(200, {
      poll: token(),
      url: "https://patreon.invalid/oauth/authorize?state=" + "d".repeat(128),
    });
    const started = await client.start();
    define(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce({
          status: 200,
          json: async () => ({ status: "pending" }),
        })
        .mockResolvedValueOnce({
          status: 200,
          json: async () => ({ admin, receipt: receipt() }),
        }),
    );
    expect(await client.poll(started)).toBeNull();
    expect(await client.poll(started)).toMatchObject({ admin });
    expect(storageMap.has(KEY)).toBe(false);
  });

  it("confirms a candidate via /check before storing its admin token", async () => {
    const admin = "b".repeat(64);
    settings.set("membershipServer", "http://localhost:8787");
    respond(200, receipt());
    expect(
      await client.bind({ admin, table: token(), status: "active" }),
    ).toMatchObject({ status: "active" });
    expect(storageMap.get(KEY)).toBe(admin);
    expect(fetchMock[0].url).toBe("http://localhost:8787/check");
    expect(String(fetchMock[0].options.body)).toEqual(
      JSON.stringify({
        table: token(),
        admin,
      }),
    );
  });

  it("preserves verifiedAt and treats a confirmed invalid admin as expired", async () => {
    settings.set("membershipServer", "http://localhost:8787");
    storageMap.set(KEY, token());
    respond(200, receipt({ verifiedAt: 123 }));
    expect(await client.verifyReceipt()).toMatchObject({
      status: "active",
      verifiedAt: 123,
    });
    respond(401, { error: "unauthorized" });
    expect(await client.verifyReceipt()).toMatchObject({ status: "expired" });
    expect(storageMap.has(KEY)).toBe(false);
  });

  it("classifies transport and upstream failures without exposing network details", async () => {
    settings.set("membershipServer", "http://localhost:8787");
    storageMap.set(KEY, token());
    define(
      "fetch",
      vi.fn(async () => {
        throw new Error("https://membership.invalid/check timed out");
      }),
    );
    expect(await client.verifyReceipt()).toMatchObject({
      status: "unavailable",
      verifiedAt: 0,
    });
    respond(503, { error: "upstream_unavailable" });
    expect(await client.verifyReceipt()).toMatchObject({
      status: "unavailable",
    });
  });

  it("clears local and remote bindings only after the worker confirms unlink", async () => {
    settings.set("membershipServer", "http://localhost:8787");
    storageMap.set(KEY, token());
    respond(503, { error: "upstream_unavailable" });
    await expect(client.unlink()).rejects.toThrow("unavailable");
    expect(storageMap.get(KEY)).toBeDefined();
    respond(200, { status: "unlinked" });
    expect(await client.unlink()).toEqual({ status: "unlinked" });
    expect(storageMap.has(KEY)).toBe(false);
  });
});
