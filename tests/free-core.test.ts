import { expect, it, vi } from "vitest";

it("boots import and gameplay without loading the optional wizard", async () => {
  const on = vi.fn();
  vi.stubGlobal("Hooks", { on, once: vi.fn() });
  vi.stubGlobal("fetch", vi.fn());
  vi.doMock("../apps/foundry-module/src/creator.js", () => {
    throw new Error("wizard is not installed");
  });
  try {
    const core = await import("../apps/foundry-module/src/main.js");
    expect(core.runImport).toBeTypeOf("function");
    const events = on.mock.calls.map(([event]) => event);
    expect(events).toEqual(
      expect.arrayContaining([
        "renderSettings",
        "updateActor",
        "renderCharacterActorSheet",
        "renderActorSheetV2",
        "dnd5e.postBuildAttackRollConfig",
        "dnd5e.postBuildDamageRollConfig",
      ]),
    );
    expect(events).not.toContain("getHeaderControlsActorSheetV2");
    expect(fetch).not.toHaveBeenCalled();
    const membership = globalThis.TomeShare?.membership;
    expect(membership?.message()).toContain("guided Creator");
    expect(membership?.linked()).toBe(false);
    expect(membership?.canManage()).toBe(false);
  } finally {
    vi.doUnmock("../apps/foundry-module/src/creator.js");
    vi.unstubAllGlobals();
    vi.resetModules();
  }
});

it("unlocked development composition opens the wizard from both controls", async () => {
  const on = vi.fn();
  const wait = vi.fn().mockResolvedValue(null);
  const error = vi.fn();
  const button = { addEventListener: vi.fn(), style: {}, dataset: {} };
  vi.stubGlobal("Hooks", { on, once: vi.fn() });
  vi.stubGlobal("game", { system: { id: "dnd5e" }, packs: new Map() });
  vi.stubGlobal("foundry", { applications: { api: { DialogV2: { wait } } } });
  vi.stubGlobal("ui", { notifications: { error } });
  vi.stubGlobal("document", { createElement: () => button });
  const openWorkspace = vi.fn(async () => {});
  vi.doMock("../apps/foundry-module/src/creator-workspace.js", () => ({
    openCreatorWorkspace: openWorkspace,
  }));
  try {
    await import("../apps/foundry-module/src/with-creator.js");
    const sheet = {
      actor: { type: "character", name: "Test", isOwner: true, items: [] },
    };
    const controls: { onClick: () => Promise<void> }[] = [];
    const hooks = new Map(
      on.mock.calls.map(([event, callback]) => [event, callback]),
    );
    hooks.get("getHeaderControlsActorSheetV2")(sheet, controls);
    expect(controls).toHaveLength(1);
    await controls[0].onClick();
    expect(error).not.toHaveBeenCalled();
    expect(openWorkspace).toHaveBeenCalledTimes(1);
    const header = { querySelector: () => null, insertBefore: vi.fn() };
    hooks.get("renderCharacterActorSheet")(sheet, {
      querySelector: () => header,
    });
    expect(header.insertBefore).toHaveBeenCalledWith(button, null);
    button.addEventListener.mock.calls[0][1]({ stopPropagation: vi.fn() });
    await vi.waitFor(() => expect(openWorkspace).toHaveBeenCalledTimes(2));
    expect(error).not.toHaveBeenCalled();
  } finally {
    vi.doUnmock("../apps/foundry-module/src/creator-workspace.js");
    vi.unstubAllGlobals();
    vi.resetModules();
  }
});
