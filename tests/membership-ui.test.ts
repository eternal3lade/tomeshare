import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { showMembership } from "../apps/foundry-module/src/membership-ui.js";

type Handler = (event?: unknown) => void | Promise<void>;

// Mirrors foundry.appv1.api.Dialog: data is the config object itself, render
// invokes data.render with the rendered root, close invokes data.close.
class FakeDialog {
  static created: FakeDialog[] = [];
  actions = new Map<string, Handler>();
  renders = 0;
  closed = false;
  constructor(
    readonly options: {
      title?: string;
      content?: string;
      buttons?: Record<string, { label: string; callback?: Handler }>;
      render?: (root: unknown) => void;
      close?: () => void;
    },
  ) {
    FakeDialog.created.push(this);
  }
  get data() {
    return this.options;
  }
  get content() {
    return this.options.content ?? "";
  }
  render(_force?: boolean) {
    this.renders += 1;
    if (this.options.render) {
      const html = this.content;
      const nodes = [...html.matchAll(/data-ts-action="([a-z]+)"/g)]
        .map((m) => m[1] as string)
        .map((action) => ({
          getAttribute: (_name: string) => action,
          addEventListener: (_event: string, cb: Handler) => {
            this.actions.set(action, cb);
          },
        }));
      this.options.render({ querySelectorAll: () => nodes });
    }
    return this;
  }
  close() {
    this.closed = true;
    this.options.close?.();
    return Promise.resolve(true);
  }
  click(action: string) {
    const handler = this.actions.get(action);
    if (!handler) throw new Error(`no action wired: ${action}`);
    return Promise.resolve(handler());
  }
  press(button: string) {
    const b = this.options.buttons?.[button];
    if (!b) throw new Error(`no button: ${button}`);
    if (b.callback) return Promise.resolve(b.callback());
    return Promise.resolve();
  }
}

function createApi(overrides: Record<string, unknown> = {}) {
  return {
    message: vi.fn(() => "Not signed in."),
    linked: vi.fn(() => false),
    canManage: vi.fn(() => true),
    start: vi.fn(async () => ({
      url: "https://www.patreon.com/oauth2/authorize?response_type=code&state=x1",
      table: "world-1",
      poll: "session-a",
    })),
    poll: vi.fn(async (_session) => null),
    bind: vi.fn(async () => ({ ok: true })),
    discard: vi.fn(async () => undefined),
    refresh: vi.fn(async () => undefined),
    unlink: vi.fn(async () => undefined),
    ...overrides,
  };
}

const CANDIDATE = { opaque: "candidate-7" };

function main(): FakeDialog {
  return FakeDialog.created[0];
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeDialog.created = [];
  vi.stubGlobal("Dialog", FakeDialog);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("read-only view", () => {
  it("shows players the status without any management actions", async () => {
    vi.stubGlobal("game", { user: { isGM: false } });
    const api = createApi({
      message: () => "Tom & Sons <Guild> access is active.",
    });
    showMembership(api);
    const dlg = main();
    expect(dlg.options.title).toMatch(/membership/i);
    expect(dlg.content).toContain(
      "Tom &amp; Sons &lt;Guild&gt; access is active.",
    );
    expect([...dlg.actions.keys()]).toEqual([]);
    expect(api.start).not.toHaveBeenCalled();
    // Privacy is stated, no promotional content.
    expect(dlg.content.toLowerCase()).toContain("no ads");
    expect(dlg.content.toLowerCase()).toContain("opt-in");
  });

  it("lets a GM lacking the admin credential only unlink, with an explicit warning", async () => {
    vi.stubGlobal("game", { user: { isGM: true } });
    const api = createApi({ linked: () => true, canManage: () => false });
    showMembership(api);
    const dlg = main();
    expect(dlg.actions.has("signin")).toBe(false);
    expect(dlg.actions.has("refresh")).toBe(false);
    expect(dlg.content).toMatch(/original browser/i);
    expect(dlg.actions.has("unlink")).toBe(true);
    await dlg.click("unlink");
    const confirm = FakeDialog.created[1];
    expect(confirm.options.title).toMatch(/unlink/i);
    expect(confirm.content).toMatch(/original browser/i);
    expect(api.unlink).not.toHaveBeenCalled();
    await confirm.press("unlink");
    expect(api.unlink).toHaveBeenCalledTimes(1);
  });
});

describe("GM sign-in flow (explicit opt-in)", () => {
  function openGM(api: ReturnType<typeof createApi>) {
    vi.stubGlobal("game", { user: { isGM: true } });
    showMembership(api, { pollIntervalMs: 250, pollTimeoutMs: 5000 });
    return main();
  }

  it("allows first sign-in without management rights and updates controls on approval", async () => {
    let linked = false;
    const api = createApi({
      linked: () => linked,
      canManage: () => linked,
      server: () => "https://worker.example.com",
      configure: vi.fn(),
      poll: async () => CANDIDATE,
      bind: async () => {
        linked = true;
      },
    });
    const dlg = openGM(api);
    expect(dlg.actions.has("signin")).toBe(true);
    expect(dlg.actions.has("refresh")).toBe(false);
    expect(dlg.actions.has("unlink")).toBe(false);
    expect(dlg.content).not.toMatch(/original browser/i);
    expect(api.start).not.toHaveBeenCalled();
    await dlg.click("signin");
    expect(dlg.content).toContain('data-ts-action="cancel"');
    await vi.advanceTimersByTimeAsync(250);
    await FakeDialog.created[1].press("approve");
    expect(dlg.content).toContain('data-ts-action="refresh"');
    expect(dlg.content).not.toContain('data-ts-action="configure"');
  });

  it("starts with no sign-in attempt until the GM clicks", async () => {
    const api = createApi();
    const dlg = openGM(api);
    expect(dlg.actions.has("signin")).toBe(true);
    expect(dlg.actions.has("refresh")).toBe(true);
    expect(dlg.actions.has("unlink")).toBe(true);
    expect(api.start).not.toHaveBeenCalled();
    expect(api.refresh).not.toHaveBeenCalled();
    expect(dlg.content).toMatch(/Not signed in\./);
  });

  it("renders a clickable escaped Patreon link with noopener and starts bounded polling", async () => {
    const api = createApi();
    const dlg = openGM(api);
    await dlg.click("signin");
    expect(api.start).toHaveBeenCalledTimes(1);
    expect(dlg.content).toContain(
      '<a href="https://www.patreon.com/oauth2/authorize?response_type=code&amp;state=x1" target="_blank" rel="noopener noreferrer">',
    );
    expect(dlg.content).toMatch(/blocked/i);
    expect(api.poll).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(250);
    expect(api.poll).toHaveBeenCalledTimes(1);
    expect(api.poll.mock.calls[0]?.[0]).toMatchObject({ poll: "session-a" });
  });

  it("never renders an untrusted sign-in URL as a link", async () => {
    const api = createApi({
      start: async () => ({
        url: "javascript:alert(1)",
        table: "t",
        poll: "s",
      }),
    });
    const dlg = openGM(api);
    await dlg.click("signin");
    expect(dlg.content).not.toContain('<a href="javascript');
    expect(dlg.content).not.toContain("javascript:alert");
  });

  it("asks for explicit approval before binding a candidate and discards on decline", async () => {
    const api = createApi({ poll: async () => CANDIDATE });
    const dlg = openGM(api);
    await dlg.click("signin");
    await vi.advanceTimersByTimeAsync(250);
    const confirm = FakeDialog.created[1];
    expect(confirm.options.title).toMatch(/bind|link/i);
    expect(api.bind).not.toHaveBeenCalled();
    await confirm.press("approve");
    expect(api.bind).toHaveBeenCalledWith(CANDIDATE);
    expect(api.discard).not.toHaveBeenCalled();
    // The main dialog still works and no longer claims to be waiting.
    expect(dlg.content).not.toMatch(/waiting/i);

    const declined = createApi({ poll: async () => CANDIDATE });
    FakeDialog.created = [];
    const dlg2 = openGM(declined);
    await dlg2.click("signin");
    await vi.advanceTimersByTimeAsync(250);
    await FakeDialog.created[1].press("decline");
    expect(declined.discard).toHaveBeenCalledWith(CANDIDATE);
    expect(declined.bind).not.toHaveBeenCalled();
  });

  it("bounds polling at 120 seconds by default and offers a retry", async () => {
    vi.stubGlobal("game", { user: { isGM: true } });
    const api = createApi();
    showMembership(api); // default 2000ms interval, 120000ms timeout
    const dlg = main();
    await dlg.click("signin");
    await vi.advanceTimersByTimeAsync(119_000);
    const before = api.poll.mock.calls.length;
    expect(before).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(1_500);
    const after = api.poll.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(api.poll.mock.calls.length).toBe(after);
    expect(dlg.content).toMatch(/try again/i);
    expect(dlg.actions.has("signin")).toBe(true);
    expect(api.start).toHaveBeenCalledTimes(1);
  });

  it("stops polling on cancel", async () => {
    const api = createApi();
    const dlg = openGM(api);
    await dlg.click("signin");
    await vi.advanceTimersByTimeAsync(500);
    const before = api.poll.mock.calls.length;
    expect(before).toBeGreaterThan(0);
    await dlg.click("cancel");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(api.poll.mock.calls.length).toBe(before);
    expect(dlg.actions.has("signin")).toBe(true);
  });

  it("stops polling when the dialog is closed", async () => {
    const api = createApi();
    const dlg = openGM(api);
    await dlg.click("signin");
    await vi.advanceTimersByTimeAsync(500);
    const before = api.poll.mock.calls.length;
    dlg.close();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(api.poll.mock.calls.length).toBe(before);
    // In-flight work after close must not repaint or throw.
    expect(dlg.closed).toBe(true);
  });
});

describe("safety", () => {
  it("surfaces only generic messages when the API fails", async () => {
    vi.stubGlobal("game", { user: { isGM: true } });
    const api = createApi({
      refresh: async () => {
        throw new Error("token world-secret-123 expired");
      },
    });
    showMembership(api, { pollIntervalMs: 250, pollTimeoutMs: 5000 });
    const dlg = main();
    await dlg.click("refresh");
    expect(dlg.content).toMatch(/try again/i);
    expect(dlg.content).not.toContain("world-secret-123");
    expect(dlg.content).not.toContain("expired");
  });

  it("reports a generic failure when sign-in itself fails", async () => {
    vi.stubGlobal("game", { user: { isGM: true } });
    const api = createApi({
      start: async () => {
        throw new Error("patreon 503 upstream patreon.internal:8080");
      },
    });
    showMembership(api, { pollIntervalMs: 250, pollTimeoutMs: 5000 });
    const dlg = main();
    await dlg.click("signin");
    expect(dlg.content).toMatch(/try again/i);
    expect(dlg.content).not.toMatch(/patreon 503|upstream/i);
    expect(dlg.actions.has("signin")).toBe(true);
  });
});
