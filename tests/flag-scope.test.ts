import { expect, it, vi } from "vitest";

// v14 only accepts flag scopes core/world/system-id/active-package-ids.
// The module's data has always used `tomeshare`; main.js must extend the
// ClientDatabase scope list exactly once so getFlag/setFlag work.
it("extends the client flag scope list with tomeshare, idempotently", async () => {
  const base = ["core", "world", "dnd5e", "tomeshare-import"];
  class ClientDatabase {
    #cache: string[] | undefined;
    getFlagScopes(): string[] {
      return (this.#cache ??= [...base]);
    }
  }
  vi.stubGlobal("ClientDatabase", ClientDatabase);
  vi.stubGlobal("Hooks", { on: vi.fn(), once: vi.fn() });
  vi.stubGlobal("game", { system: { id: "dnd5e" }, packs: new Map() });
  vi.stubGlobal("ui", { notifications: {} });
  try {
    await import("../apps/foundry-module/src/main.js");
    const db = new ClientDatabase();
    const scopes = db.getFlagScopes();
    expect(scopes).toContain("tomeshare");
    expect(scopes.filter((s: string) => s === "tomeshare")).toHaveLength(1);
    expect(db.getFlagScopes()).toEqual(scopes);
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
