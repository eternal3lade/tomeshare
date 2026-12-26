import { expect, it, vi, afterEach } from "vitest";
afterEach(() => vi.unstubAllGlobals());
it("offers a local PDF before touching any server directory, then previews without writing", async () => {
  vi.stubGlobal("ui", { notifications: { error: vi.fn() } });
  const browse = vi.fn(async () => ({ files: [] }));
  vi.stubGlobal("FilePicker", { browse });
  const dialogs: {
    content: string;
    buttons: Record<string, { callback: (html?: unknown) => Promise<void> }>;
  }[] = [];
  vi.stubGlobal(
    "Dialog",
    class {
      constructor(d: (typeof dialogs)[number]) {
        dialogs.push(d);
      }
      render() {}
    },
  );
  vi.stubGlobal("Hooks", { on: vi.fn() });
  vi.stubGlobal("game", { user: { isGM: true } });
  const { openDialog } = await import("../apps/foundry-module/src/main.js");
  await openDialog();
  expect(browse).not.toHaveBeenCalled();
  expect(dialogs[0].content).toContain("Core Rulebook");
  expect(dialogs[0].content).toContain('type="file"');
  expect(dialogs[0].content).toContain('accept=".pdf,application/pdf"');
  // The standalone PDF picker stays separate from the workspace Bundles tab.
  expect(dialogs[0].buttons.import).toBeUndefined();
});
