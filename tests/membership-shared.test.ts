import { it, expect, vi, afterEach } from "vitest";
const id = "a".repeat(64),
  admin = "b".repeat(64),
  host = "https://worker.example";
const values = new Map<string, string>();
const writes = vi.fn();
async function boot(gm: boolean, owner: boolean) {
  vi.resetModules();
  const settings = {
    settings: new Map(),
    register(ns: string, k: string, s: unknown) {
      this.settings.set(ns + "." + k, s);
    },
    get: (_: string, k: string) => values.get(k) ?? "",
    set: async (_: string, k: string, v: string) => {
      writes(k, v);
      values.set(k, v);
    },
  };
  vi.stubGlobal("game", {
    user: { isGM: gm },
    world: { id: "test" },
    settings,
  });
  vi.stubGlobal("localStorage", { getItem: () => (owner ? admin : null) });
  return import("../apps/foundry-module/src/table-membership.production.js");
}
afterEach(() => {
  vi.unstubAllGlobals();
  values.clear();
  writes.mockClear();
  vi.useRealTimers();
});
it("shares confirmed access with fresh clients without their own admin credentials", async () => {
  values.set("membershipServer", host);
  values.set("membershipTable", id);
  const fetcher = vi.fn(async () =>
    Response.json({
      table: id,
      status: "active",
      verifiedAt: Date.now(),
      admin,
      signature: "s".repeat(43),
    }),
  );
  vi.stubGlobal("fetch", fetcher);
  const owner = await boot(true, true);
  await owner.verify(true);
  for (const isGM of [false, true]) {
    const peer = await boot(isGM, false);
    await peer.verify();
    expect(peer.readTable({ isGM }).status).toBe("active");
  }
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(writes).toHaveBeenCalledTimes(1);
  expect(JSON.stringify([...values])).not.toContain(admin);
});
it("persists grace across cold starts only after an outage and revokes on expiry or unlink", async () => {
  vi.useFakeTimers();
  const verifiedAt = Date.now();
  values.set("membershipServer", host);
  values.set("membershipTable", id);
  const fetcher = vi.fn(async () =>
    Response.json({ table: id, status: "active", verifiedAt }),
  );
  vi.stubGlobal("fetch", fetcher);
  const owner = await boot(true, true);
  await owner.verify(true);
  const player = await boot(false, false);
  vi.advanceTimersByTime(3600001);
  fetcher.mockRejectedValueOnce(new Error("offline"));
  const restart = await boot(true, true);
  await restart.verify();
  expect(player.snapshot()).toEqual({
    status: "offline",
    lastVerified: verifiedAt,
  });
  vi.setSystemTime(verifiedAt + 604800000 - 1);
  expect(player.snapshot().status).toBe("offline");
  vi.advanceTimersByTime(1);
  expect(player.snapshot().status).toBe("unavailable");
  await restart.commit({ table: id, status: "active", verifiedAt: Date.now() });
  expect(player.snapshot().status).toBe("active");
  fetcher.mockResolvedValueOnce(
    Response.json({ status: "expired", verifiedAt: Date.now(), table: id }),
  );
  await restart.verify(true);
  expect(player.snapshot().status).toBe("expired");
  await restart.commit({ table: id, status: "active", verifiedAt: Date.now() });
  await restart.clear();
  expect(player.snapshot().status).toBe("unavailable");
});
