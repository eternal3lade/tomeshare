// P28 membership worker: transport + Table Durable Object contract tests.
// The worker is exercised through its default.fetch with a fake Durable
// Object runtime (plain-class instantiation + node:sqlite-backed fake
// storage) and mocked ./patreon.js / ./receipt.js imports.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";

const mocks = vi.hoisted(() => ({
  authorizeURL: vi.fn(),
  verifyPatreon: vi.fn(),
  signReceipt: vi.fn(),
}));

vi.mock("../apps/membership-worker/patreon.js", () => ({
  authorizeURL: mocks.authorizeURL,
  verifyPatreon: mocks.verifyPatreon,
}));

vi.mock("../apps/membership-worker/receipt.js", () => ({
  signReceipt: mocks.signReceipt,
}));

import worker, { Table } from "../apps/membership-worker/worker.js";

const WORKER_ORIGIN = "https://worker.example.com";
const ALLOWED = "https://app.example , http://localhost:30000";
const T0 = Date.parse("2026-12-26T12:00:00Z");

const HEX64 = /^[0-9a-f]{64}$/;

interface Receipt {
  table: string;
  status: string;
  verifiedAt: number;
  signature: string;
}
const table = "a".repeat(64);
const other = "b".repeat(64);
const badAdmin = "c".repeat(64);

function randomHex64(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------------------------------------------------------------------------
// Fake Durable Object runtime
// ---------------------------------------------------------------------------

interface FakeDoc {
  instance: InstanceType<typeof Table>;
  record: {
    alarmAt: number | null;
    db: DatabaseSync;
  };
}

let docs: Map<string, FakeDoc>;

function makeDoc(id: string, env: Record<string, unknown>): FakeDoc {
  const db = new DatabaseSync(":memory:");
  const record = { alarmAt: null as number | null, db };
  const rows = (sql: string, bindings: unknown[]) =>
    db
      .prepare(sql)
      .all(...(bindings as never[]))
      .map((r) => Object.fromEntries(Object.entries(r as object)));
  const fix = (b: unknown) => (b === undefined ? null : b);
  const storage = {
    sql: {
      exec: (sql: string, ...b: unknown[]) => {
        const result = rows(sql, b.map(fix));
        return { toArray: () => result };
      },
    },
    getAlarm: async () => record.alarmAt,
    setAlarm: (t: Date | number) => {
      record.alarmAt = typeof t === "number" ? t : new Date(t).getTime();
    },
    deleteAlarm: async () => {
      record.alarmAt = null;
    },
  };
  const instance = new (
    Table as never as new (
      ctx: unknown,
      env: unknown,
    ) => InstanceType<typeof Table>
  )({ id, storage }, env);
  return { instance, record };
}

function makeEnv(overrides: Record<string, unknown> = {}) {
  const env: Record<string, unknown> = {
    WORKER_ORIGIN,
    ALLOWED_ORIGINS: ALLOWED,
    PATREON_CLIENT_ID: "cid",
    ...overrides,
  };
  env.TABLE = {
    idFromName: (name: string) => name,
    get: (id: string) => {
      let doc = docs.get(id);
      if (!doc) {
        doc = makeDoc(id, env);
        docs.set(id, doc);
      }
      return { fetch: (req: Request) => doc!.instance.fetch(req) };
    },
  };
  return env as Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Request helpers
// ---------------------------------------------------------------------------

async function api(
  env: Record<string, unknown>,
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
) {
  return worker.fetch(
    new Request(`${WORKER_ORIGIN}${path}`, {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
      headers: { "content-type": "application/json", ...headers },
    }),
    env,
    {},
  );
}

async function callback(
  env: Record<string, unknown>,
  state: string,
  code = "auth-code",
  extra = "",
) {
  return worker.fetch(
    new Request(
      `${WORKER_ORIGIN}/callback?state=${state}&code=${code}${extra}`,
    ),
    env,
    {},
  );
}

async function start(env: Record<string, unknown>, id = table) {
  const res = await api(env, "/start", { table: id });
  expect(res.status).toBe(200);
  const body = (await res.json()) as { url: string; poll: string };
  const state = new URL(body.url).searchParams.get("state")!;
  return { ...body, state };
}

/** start + successful OAuth callback, returns flow secrets. */
async function link(env: Record<string, unknown>, id = table) {
  const flow = await start(env, id);
  const cb = await callback(env, flow.state);
  expect(cb.status).toBe(200);
  return flow;
}

/** Linked table with the admin secret delivered via a one-time poll. */
async function linkedAdmin(env: Record<string, unknown>, id = table) {
  const flow = await link(env, id);
  const poll = await api(env, "/poll", { table: id, poll: flow.poll });
  const body = (await poll.json()) as { admin: string };
  return body.admin;
}

function pollDoc(id = table) {
  return docs.get(id)!;
}

// ---------------------------------------------------------------------------

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(T0));
  docs = new Map();
  vi.clearAllMocks();
  mocks.authorizeURL.mockImplementation(
    (_env: unknown, state: string) =>
      `https://www.patreon.com/oauth2/authorize?state=${encodeURIComponent(state)}`,
  );
  mocks.signReceipt.mockImplementation(async (_env: unknown, r: Receipt) => ({
    table: r.table,
    status: r.status,
    verifiedAt: r.verifiedAt,
    signature: `sig:${r.table}:${r.status}:${r.verifiedAt}`,
  }));
  mocks.verifyPatreon.mockResolvedValue({
    status: "active",
    refresh_token: "rt-1",
  });
});

it("links a first-time GM through the browser client and Worker", async () => {
  const client =
    await import("../apps/foundry-module/src/membership-client.js");
  const env = makeEnv();
  const origin = "https://app.example";
  const paths: string[] = [];
  vi.stubGlobal("game", { user: { isGM: true } });
  vi.stubGlobal("localStorage", undefined);
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    const req = new Request(url, init);
    paths.push(new URL(url).pathname);
    req.headers.set("origin", origin);
    return worker.fetch(req, env, {});
  });
  try {
    await client.setServer(WORKER_ORIGIN);
    expect(client.canManage()).toBe(false);
    const session = await client.start();
    expect(await client.poll(session)).toBeNull();
    const state = new URL(session.url).searchParams.get("state")!;
    expect((await callback(env, state)).status).toBe(200);
    const candidate = await client.poll(session);
    expect(candidate).toMatchObject({
      table: session.table,
      status: "active",
      admin: expect.stringMatching(HEX64),
    });
    expect(client.canManage()).toBe(false);
    const receipt = await client.bind(candidate);
    expect(receipt).toEqual({
      table: session.table,
      status: "active",
      verifiedAt: T0,
    });
    expect(client.canManage()).toBe(true);
    expect(await client.verifyReceipt()).toEqual(receipt);
    expect(paths).toEqual(["/start", "/poll", "/poll", "/check", "/check"]);
    expect(await client.poll(session)).toMatchObject({ status: "expired" });
    await client.unlink();
    expect(client.canManage()).toBe(false);
  } finally {
    client.resetClient();
    vi.unstubAllGlobals();
  }
});

it.each(["https://app.example", "https://evil.example"])(
  "checks JSON preflight and POST for %s",
  async (origin) => {
    const env = makeEnv();
    const preflight = await worker.fetch(
      new Request(`${WORKER_ORIGIN}/start`, {
        method: "OPTIONS",
        headers: {
          origin,
          "access-control-request-method": "POST",
          "access-control-request-headers": "content-type",
        },
      }),
      env,
      {},
    );
    expect(docs.size).toBe(0);
    const post = await api(env, "/start", { table }, { origin });
    const allowed = origin === "https://app.example";
    expect(preflight.status).toBe(allowed ? 204 : 403);
    expect(post.status).toBe(allowed ? 200 : 403);
    for (const response of [preflight, post]) {
      expect(response.headers.get("access-control-allow-origin")).toBe(
        allowed ? origin : null,
      );
    }
    if (!allowed) {
      expect(docs.size).toBe(0);
      return;
    }
    expect(preflight.headers.get("access-control-allow-methods")).toContain(
      "POST",
    );
    expect(preflight.headers.get("access-control-allow-headers")).toBe(
      "content-type",
    );
    const { poll } = (await post.json()) as { poll: string };
    const mismatch = await api(
      env,
      "/poll",
      { table, poll },
      { origin: WORKER_ORIGIN, "x-ts-origin": origin },
    );
    expect(mismatch.status).toBe(401);
  },
);

describe("strict configuration", () => {
  it("503 when WORKER_ORIGIN is missing or invalid", async () => {
    for (const bad of [
      { WORKER_ORIGIN: undefined },
      { WORKER_ORIGIN: "not a url" },
    ]) {
      const res = await api(makeEnv(bad), "/start", { table });
      expect(res.status).toBe(503);
    }
  });

  it("503 when ALLOWED_ORIGINS contains an unparseable entry", async () => {
    const res = await api(
      makeEnv({ ALLOWED_ORIGINS: "https://ok, not a url" }),
      "/start",
      {
        table,
      },
    );
    expect(res.status).toBe(503);
  });

  it("allows same-origin (WORKER_ORIGIN) even with empty ALLOWED_ORIGINS", async () => {
    const res = await api(
      makeEnv({ ALLOWED_ORIGINS: "" }),
      "/start",
      { table },
      { origin: WORKER_ORIGIN },
    );
    expect(res.status).toBe(200);
  });
});

describe("CORS and response hygiene", () => {
  it("403 for a request from a disallowed origin", async () => {
    const res = await api(
      makeEnv(),
      "/start",
      { table },
      { origin: "https://evil.example" },
    );
    expect(res.status).toBe(403);
  });

  it("echoes allowed origins and answers preflight", async () => {
    const env = makeEnv();
    const res = await api(
      env,
      "/start",
      { table },
      { origin: "https://app.example" },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe(
      "https://app.example",
    );
    const preflight = await worker.fetch(
      new Request(`${WORKER_ORIGIN}/start`, {
        method: "OPTIONS",
        headers: { origin: "http://localhost:30000" },
      }),
      env,
      {},
    );
    expect(preflight.status).toBeLessThan(300);
    expect(preflight.headers.get("access-control-allow-methods")).toContain(
      "POST",
    );
    expect(preflight.headers.get("access-control-allow-origin")).toBe(
      "http://localhost:30000",
    );
  });

  it("every response is cache-banned (no-store)", async () => {
    const env = makeEnv();
    const responses = [
      await api(env, "/start", { table }),
      await api(env, "/check", { table, admin: badAdmin }),
      await api(env, "/poll", { table, poll: randomHex64() }),
      await worker.fetch(
        new Request(`${WORKER_ORIGIN}/callback?state=${"d".repeat(128)}`),
        env,
        {},
      ),
      await worker.fetch(new Request(`${WORKER_ORIGIN}/nope`), env, {}),
    ];
    for (const res of responses) {
      expect(String(res.headers.get("cache-control"))).toContain("no-store");
    }
  });
});

describe("input validation and rate limiting", () => {
  it("400 for malformed table ids, missing fields and invalid JSON", async () => {
    const env = makeEnv();
    expect((await api(env, "/start", { table: "ABC" })).status).toBe(400);
    expect((await api(env, "/start", { table: "a".repeat(63) })).status).toBe(
      400,
    );
    expect((await api(env, "/start", {})).status).toBe(400);
    expect((await api(env, "/check", { table })).status).toBe(400);
    expect((await api(env, "/start", "not json")).status).toBe(400);
  });

  it("413 for oversized bodies", async () => {
    const env = makeEnv();
    const res = await api(env, "/start", "x".repeat(20000));
    expect(res.status).toBe(413);
  });

  it("429 when the rate limit binding denies (limit API)", async () => {
    const env = makeEnv({
      RATE_LIMITER: { limit: vi.fn().mockResolvedValue({ success: false }) },
    });
    expect((await api(env, "/start", { table })).status).toBe(429);
  });

  it("429 when the legacy get() rate limit binding denies", async () => {
    const env = makeEnv({
      RATE_LIMITER: { get: vi.fn().mockResolvedValue({ success: false }) },
    });
    expect((await api(env, "/start", { table })).status).toBe(429);
  });

  it("a failing rate limit binding does not block requests", async () => {
    const env = makeEnv({
      RATE_LIMITER: { get: vi.fn().mockRejectedValue(new Error("boom")) },
    });
    expect((await api(env, "/start", { table })).status).toBe(200);
  });
});

describe("start → callback → poll", () => {
  it("/start returns the provider authorize URL and a fresh random poll secret", async () => {
    const env = makeEnv();
    const flow = await start(env);
    expect(flow.poll).toMatch(HEX64);
    expect(mocks.authorizeURL).toHaveBeenCalledWith(
      expect.anything(),
      flow.state,
    );
    // state is 128 lowercase hex, unguessable prefix + the table id suffix
    expect(flow.state).toMatch(/^[0-9a-f]{128}$/);
    expect(flow.state.slice(64)).toBe(table);
  });

  it("second /start never overwrites the pending poll but rotates state", async () => {
    const env = makeEnv();
    const first = await start(env);
    const second = await api(env, "/start", { table });
    expect(second.status).toBe(200);
    const body = (await second.json()) as { url: string; poll: string };
    expect(body.poll).toBe(first.poll);
    const secondState = new URL(body.url).searchParams.get("state")!;
    expect(secondState).not.toBe(first.state);
    // the superseded state can no longer complete the flow
    expect((await callback(env, first.state)).status).toBe(401);
    expect((await callback(env, secondState)).status).toBe(200);
  });

  it("callback exchanges the code, is single-use, and poll delivers {admin, receipt} exactly once", async () => {
    const env = makeEnv();
    const flow = await start(env);

    const pending = await api(env, "/poll", { table, poll: flow.poll });
    expect(pending.status).toBe(200);
    expect(await pending.json()).toEqual({ status: "pending" });

    const cb = await callback(env, flow.state);
    expect(cb.status).toBe(200);
    expect(mocks.verifyPatreon).toHaveBeenCalledWith(expect.anything(), {
      code: "auth-code",
    });
    // single-use: the same state cannot be replayed
    expect((await callback(env, flow.state)).status).toBe(401);

    const poll = await api(env, "/poll", { table, poll: flow.poll });
    expect(poll.status).toBe(200);
    const delivered = (await poll.json()) as {
      admin: string;
      receipt: {
        table: string;
        status: string;
        verifiedAt: number;
        signature: string;
      };
    };
    expect(delivered.admin).toMatch(HEX64);
    expect(delivered.receipt).toMatchObject({
      table,
      status: "active",
      verifiedAt: T0,
      signature: expect.any(String),
    });
    // poll is invalidated after one delivery
    expect((await api(env, "/poll", { table, poll: flow.poll })).status).toBe(
      401,
    );
  });

  it("unknown poll / wrong poll secret is 401", async () => {
    const env = makeEnv();
    expect(
      (await api(env, "/poll", { table, poll: randomHex64() })).status,
    ).toBe(401);
    const flow = await start(env);
    expect(
      (await api(env, "/poll", { table, poll: randomHex64() })).status,
    ).toBe(401);
    void flow;
  });

  it("callback upstream outage is 503 and the state stays redeemable", async () => {
    const env = makeEnv();
    const flow = await start(env);
    mocks.verifyPatreon.mockRejectedValueOnce(new Error("patreon down"));
    expect((await callback(env, flow.state)).status).toBe(503);
    expect((await callback(env, flow.state)).status).toBe(200);
  });

  it("shows only fixed denial labels during the diagnostic window", async () => {
    for (const [ms, reason, visible] of [
      [60000, "NO_MEMBERSHIPS", true],
      [-1, "NO_MEMBERSHIPS", false],
      [60000, "private-value", false],
    ] as const) {
      const env = makeEnv();
      docs.clear();
      env.P28_UNTIL = String(Date.now() + ms);
      const flow = await start(env);
      mocks.verifyPatreon.mockResolvedValueOnce({
        status: "expired",
        reason,
        refresh_token: "private-value",
      });
      const body = await (await callback(env, flow.state)).text();
      expect(body.includes("Diagnostic: NO_MEMBERSHIPS")).toBe(visible);
      expect(body).not.toContain("private-value");
    }
  });
  it("a definitive expired result links nothing and ends the flow", async () => {
    const env = makeEnv();
    const flow = await start(env);
    mocks.verifyPatreon.mockResolvedValueOnce({ status: "expired" });
    expect((await callback(env, flow.state)).status).toBe(200);
    expect((await api(env, "/poll", { table, poll: flow.poll })).status).toBe(
      401,
    );
    // expired tables may be restarted (the renewal path)
    expect((await api(env, "/start", { table })).status).toBe(200);
  });

  it("pending flows expire after 120s", async () => {
    const env = makeEnv();
    const flow = await start(env);
    vi.setSystemTime(new Date(T0 + 121_000));
    const res = await api(env, "/poll", { table, poll: flow.poll });
    expect(res.status).toBe(401);
  });

  it("a linked table cannot be overwritten; expired tables may restart", async () => {
    const env = makeEnv();
    const flow = await link(env);
    const poll = await api(env, "/poll", { table, poll: flow.poll });
    const { admin } = (await poll.json()) as { admin: string };
    expect((await api(env, "/start", { table })).status).toBe(409);
    // admin survives the rejected overwrite
    expect((await api(env, "/check", { table, admin })).status).toBe(200);
  });

  it("a pending flow is bound to its starting origin", async () => {
    const env = makeEnv();
    const res = await api(
      env,
      "/start",
      { table },
      { origin: "https://app.example" },
    );
    const body = (await res.json()) as { url: string; poll: string };
    const foreign = await api(
      env,
      "/poll",
      { table, poll: body.poll },
      { origin: "http://localhost:30000" },
    );
    expect(foreign.status).toBe(401);
    const same = await api(
      env,
      "/poll",
      { table, poll: body.poll },
      { origin: "https://app.example" },
    );
    expect(same.status).toBe(200);
  });
});

describe("check", () => {
  it("unknown table, missing admin and wrong admin are 401", async () => {
    const env = makeEnv();
    expect(
      (await api(env, "/check", { table, admin: randomHex64() })).status,
    ).toBe(401);
    const admin = await linkedAdmin(env);
    expect((await api(env, "/check", { table: other, admin })).status).toBe(
      401,
    );
    expect((await api(env, "/check", { table, admin: badAdmin })).status).toBe(
      401,
    );
  });

  it("revalidates with the refresh token and keeps the original verifiedAt while cached", async () => {
    const env = makeEnv();
    const admin = await linkedAdmin(env);
    expect(mocks.verifyPatreon).toHaveBeenCalledTimes(1); // the OAuth exchange

    const first = (await (
      await api(env, "/check", { table, admin })
    ).json()) as Receipt;
    expect(first.status).toBe("active");
    expect(first.verifiedAt).toBe(T0);

    // still inside the 1h cache window: no upstream call, original verifiedAt
    vi.setSystemTime(new Date(T0 + 3_599_000));
    const second = (await (
      await api(env, "/check", { table, admin })
    ).json()) as Receipt;
    expect(second).toEqual(first);
    expect(mocks.verifyPatreon).toHaveBeenCalledTimes(1);

    // past the cache window: revalidate with the stored refresh token
    mocks.verifyPatreon.mockResolvedValueOnce({
      status: "active",
      refresh_token: "rt-2",
    });
    vi.setSystemTime(new Date(T0 + 3_600_001));
    const third = (await (
      await api(env, "/check", { table, admin })
    ).json()) as Receipt;
    expect(mocks.verifyPatreon).toHaveBeenLastCalledWith(expect.anything(), {
      refresh_token: "rt-1",
    });
    expect(third.status).toBe("active");
    expect(third.verifiedAt).toBe(T0 + 3_600_001);
    expect(third.signature).not.toBe(first.signature);

    // the rotated token is what gets used from now on
    mocks.verifyPatreon.mockResolvedValueOnce({
      status: "active",
      refresh_token: "rt-3",
    });
    vi.setSystemTime(new Date(T0 + 7_200_002));
    await api(env, "/check", { table, admin });
    expect(mocks.verifyPatreon).toHaveBeenLastCalledWith(expect.anything(), {
      refresh_token: "rt-2",
    });
  });

  it("upstream errors are 503 and leave cached state intact", async () => {
    const env = makeEnv();
    const admin = await linkedAdmin(env);
    mocks.verifyPatreon.mockRejectedValueOnce(new Error("patreon down"));
    vi.setSystemTime(new Date(T0 + 3_600_001));
    expect((await api(env, "/check", { table, admin })).status).toBe(503);
    // recovery returns a fresh receipt
    mocks.verifyPatreon.mockResolvedValueOnce({
      status: "active",
      refresh_token: "rt-9",
    });
    const res = await api(env, "/check", { table, admin });
    expect(res.status).toBe(200);
    expect(((await res.json()) as Receipt).verifiedAt).toBe(T0 + 3_600_001);
  });

  it("expired memberships return an expired receipt; no token means no upstream retry", async () => {
    const env = makeEnv();
    const admin = await linkedAdmin(env);
    vi.setSystemTime(new Date(T0 + 3_600_001));
    mocks.verifyPatreon.mockResolvedValueOnce({ status: "expired" });
    const res = await api(env, "/check", { table, admin });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Receipt;
    expect(body.status).toBe("expired");
    expect(mocks.verifyPatreon).toHaveBeenCalledTimes(2);
    // without a refresh token, further checks stay served from the record
    vi.setSystemTime(new Date(T0 + 7_200_002));
    const again = (await (
      await api(env, "/check", { table, admin })
    ).json()) as Receipt;
    expect(again.status).toBe("expired");
    expect(again.verifiedAt).toBe(body.verifiedAt);
    expect(mocks.verifyPatreon).toHaveBeenCalledTimes(2);
  });

  it("an expired result that still returns a token keeps the renewal path alive", async () => {
    const env = makeEnv();
    const admin = await linkedAdmin(env);
    mocks.verifyPatreon.mockResolvedValueOnce({
      status: "expired",
      refresh_token: "rt-x",
    });
    vi.setSystemTime(new Date(T0 + 3_600_001));
    expect((await api(env, "/check", { table, admin })).status).toBe(200);
    mocks.verifyPatreon.mockResolvedValueOnce({
      status: "active",
      refresh_token: "rt-y",
    });
    vi.setSystemTime(new Date(T0 + 7_200_002));
    const res = (await (
      await api(env, "/check", { table, admin })
    ).json()) as Receipt;
    expect(res.status).toBe("active"); // renewed
    expect(mocks.verifyPatreon).toHaveBeenLastCalledWith(expect.anything(), {
      refresh_token: "rt-x",
    });
  });
});

describe("unlink", () => {
  it("clears the stored binding and later checks are 401", async () => {
    const env = makeEnv();
    const admin = await linkedAdmin(env); // ensure linked
    expect((await api(env, "/unlink", { table, admin: badAdmin })).status).toBe(
      401,
    );
    const res = await api(env, "/unlink", { table, admin });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "unlinked" });
    expect((await api(env, "/check", { table, admin })).status).toBe(401);
    // the flow may be re-started from scratch
    expect((await api(env, "/start", { table })).status).toBe(200);
  });

  it("unlinking an unknown table is 401", async () => {
    expect(
      (await api(makeEnv(), "/unlink", { table, admin: randomHex64() })).status,
    ).toBe(401);
  });
});

describe("alarms and lifecycle", () => {
  it("/start schedules an alarm at the pending deadline", async () => {
    const env = makeEnv();
    await start(env);
    expect(pollDoc().record.alarmAt).toBe(T0 + 120_000);
  });

  it("the alarm expires pending flows", async () => {
    const env = makeEnv();
    await start(env);
    vi.setSystemTime(new Date(T0 + 120_001));
    await pollDoc().instance.alarm();
    const row = pollDoc()
      .record.db.prepare("SELECT status FROM binding")
      .get() as { status: string };
    expect(row.status).toBe("expired");
  });

  it("the alarm deletes tables inactive for 30 days", async () => {
    const env = makeEnv();
    const flow = await link(env);
    const poll = await api(env, "/poll", { table, poll: flow.poll });
    const { admin } = (await poll.json()) as { admin: string };
    // checks count as activity and push the cleanup alarm out
    vi.setSystemTime(new Date(T0 + 10 * 86_400_000));
    expect((await api(env, "/check", { table, admin })).status).toBe(200);
    const alarmAt = pollDoc().record.alarmAt!;
    expect(alarmAt).toBeGreaterThan(T0 + 30 * 86_400_000);

    vi.setSystemTime(new Date(alarmAt));
    await pollDoc().instance.alarm();
    expect((await api(env, "/check", { table, admin })).status).toBe(401);
    expect(pollDoc().record.alarmAt).toBeNull();
  });
});

describe("routing", () => {
  it("unknown paths are 404 and wrong methods are 405", async () => {
    const env = makeEnv();
    expect(
      (await worker.fetch(new Request(`${WORKER_ORIGIN}/nope`), env, {}))
        .status,
    ).toBe(404);
    expect(
      (
        await worker.fetch(
          new Request(`${WORKER_ORIGIN}/start`, { method: "GET" }),
          env,
          {},
        )
      ).status,
    ).toBe(405);
  });
});
