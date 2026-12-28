import { expect, it, vi, afterEach } from "vitest";
const { readTable, open } = vi.hoisted(() => ({
  readTable: vi.fn(),
  open: vi.fn(),
}));
vi.mock("../apps/foundry-module/src/table-membership.js", () => ({
  readTable,
}));
vi.mock("../apps/foundry-module/src/creator-workspace.js", () => ({
  openCreatorWorkspace: open,
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.resetAllMocks();
});
const week = 7 * 86400000,
  now = 1800000000000;
async function setup() {
  const on = vi.fn(),
    warn = vi.fn(),
    error = vi.fn(),
    button = { style: {}, dataset: {}, addEventListener: vi.fn() },
    user = { id: "player" };
  vi.stubGlobal("Hooks", { on, once: vi.fn() });
  vi.stubGlobal("ui", { notifications: { warn, error } });
  vi.stubGlobal("game", { user, system: { id: "dnd5e" } });
  vi.stubGlobal("document", { createElement: () => button });
  vi.stubGlobal("fetch", vi.fn());
  vi.stubGlobal("TomeShare", undefined);
  await import("../apps/foundry-module/src/with-creator.js");
  const hooks = new Map(on.mock.calls.map(([k, v]) => [k, v]));
  const controls: { onClick: () => Promise<void> }[] = [];
  const sheet = {
    actor: { isOwner: true, type: "character" },
    isEditable: true,
  };
  hooks.get("getHeaderControlsActorSheetV2")(sheet, controls);
  hooks.get("renderActorSheetV2")(sheet, {
    querySelector: () => ({ querySelector: () => null, insertBefore: vi.fn() }),
  });
  expect(readTable).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  expect(warn).not.toHaveBeenCalled();
  return {
    user,
    sheet,
    warn,
    error,
    launch: [
      controls[0].onClick,
      () =>
        button.addEventListener.mock.calls[0][1]({ stopPropagation: vi.fn() }),
      () =>
        Reflect.get(globalThis, "TomeShare").openCreatorWorkspace(sheet.actor),
    ],
  };
}
it.each([
  ["free", false, /membership/i],
  ["expired", false, /expired/i],
  ["unavailable", false, /unavailable/i],
  ["active", true, /active/i],
  ["development", true, /development/i],
  ["offline", true, /offline/i],
  ["unknown", false, /unavailable/i],
] as const)(
  "checks %s at both controls and the public launcher",
  async (status, allowed, message) => {
    const { launch, user, warn, error } = await setup();
    readTable.mockReturnValue({ status, lastVerified: Date.now() });
    expect(Reflect.get(globalThis, "TomeShare").membershipMessage()).toMatch(
      message,
    );
    for (const click of launch) await click();
    expect(readTable).toHaveBeenCalledWith(user);
    expect(open).toHaveBeenCalledTimes(allowed ? launch.length : 0);
    expect(error).not.toHaveBeenCalled();
    if (!allowed)
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(message));
  },
);
it("rechecks membership and sheet permissions after render", async () => {
  const { launch, sheet } = await setup();
  readTable
    .mockReturnValueOnce({ status: "active" })
    .mockReturnValue({ status: "expired" });
  await launch[0]();
  await launch[0]();
  readTable.mockReturnValue({ status: "active" });
  sheet.isEditable = false;
  await launch[0]();
  await launch[1]();
  sheet.actor.isOwner = false;
  await expect(launch[2]()).rejects.toThrow(/ownership/);
  expect(open).toHaveBeenCalledTimes(1);
});
it.each([
  [week - 1, true],
  [week, false],
  [-1, false],
  [NaN, false],
])("offline verification age %s", async (age, allowed) => {
  const { isEntitled } =
    await import("../apps/foundry-module/src/creator-access.js");
  readTable.mockReturnValue({ status: "offline", lastVerified: now - age });
  expect(isEntitled({}, now).allowed).toBe(allowed);
});
