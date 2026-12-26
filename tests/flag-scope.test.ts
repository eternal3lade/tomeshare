import { expect, it, vi } from "vitest";

// v14 only accepts flag scopes core/world/system-id/active-package-ids.
// The module's data has always used `tomeshare`; main.js must extend the
// client backend's scope list exactly once so getFlag/setFlag work —
// either via a global ClientDatabase (legacy) or the active backend class
// reachable as game.data.constructor / foundry.data.ClientDatabaseBackend.
const base = ["core", "world", "dnd5e", "tomeshare-import"];
const bootStubs = () => {
  vi.stubGlobal("Hooks", { on: vi.fn(), once: vi.fn() });
  vi.stubGlobal("ui", { notifications: {} });
};

it("extends a global ClientDatabase scope list, idempotently", async () => {
  class ClientDatabase {
    #cache: string[] | undefined;
    getFlagScopes(): string[] {
      return (this.#cache ??= [...base]);
    }
  }
  vi.stubGlobal("ClientDatabase", ClientDatabase);
  bootStubs();
  try {
    await import("../apps/foundry-module/src/main.js");
    const db = new ClientDatabase();
    expect(db.getFlagScopes()).toContain("tomeshare");
    // re-entry (hot reload) must not stack wrappers or duplicate entries
    vi.resetModules();
    await import("../apps/foundry-module/src/main.js");
    const again = new ClientDatabase().getFlagScopes();
    expect(again.filter((s: string) => s === "tomeshare")).toHaveLength(1);
  } finally {
    vi.unstubAllGlobals();
    vi.resetModules();
  }
});

it("wraps the v14 backend at the class that owns the method", async () => {
  class ClientDatabaseBackend {
    #cache: string[] | undefined;
    getFlagScopes(): string[] {
      return (this.#cache ??= [...base]);
    }
  }
  class ActiveBackend extends ClientDatabaseBackend {}
  // v14 exposes no global ClientDatabase — only the namespace + instance.
  vi.stubGlobal("foundry", { data: { ClientDatabaseBackend } });
  vi.stubGlobal("game", {
    system: { id: "dnd5e" },
    packs: new Map(),
    data: new ActiveBackend(),
  });
  bootStubs();
  try {
    await import("../apps/foundry-module/src/main.js");
    expect(
      ClientDatabaseBackend.prototype.hasOwnProperty("getFlagScopes"),
    ).toBe(true);
    expect(ActiveBackend.prototype.hasOwnProperty("getFlagScopes")).toBe(false);
    const db = new ClientDatabaseBackend();
    const scopes = db.getFlagScopes();
    expect(scopes).toContain("tomeshare");
    expect(scopes.filter((s: string) => s === "tomeshare")).toHaveLength(1);
    expect(db.getFlagScopes()).toEqual(scopes);
    expect(new ActiveBackend().getFlagScopes()).toContain("tomeshare");
  } finally {
    vi.unstubAllGlobals();
    vi.resetModules();
  }
});
