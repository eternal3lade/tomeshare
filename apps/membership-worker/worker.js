// P28 membership worker: HTTP transport + per-table Durable Object.
// The Table class is intentionally a plain class (no cloudflare:workers
// import): the Workers runtime instantiates it with (state, env); tests
// instantiate it with a fake ctx. All state is per-table, public-id keyed,
// and holds no world or user metadata. Fail closed: missing config, stale
// or unknown secrets, and unknown tables never grant access.
import { authorizeURL, verifyPatreon } from "./patreon.js";
import { signReceipt } from "./receipt.js";

const HEX64 = /^[0-9a-f]{64}$/;
const PENDING_TTL_MS = 120_000; // pending OAuth flows expire after 120s
const REVALIDATE_MS = 3_600_000; // /check revalidates upstream at most hourly
const INACTIVE_MS = 30 * 24 * 60 * 60 * 1000; // tables inactive 30d are deleted
const MAX_BODY_BYTES = 4_096; // all request bodies are tiny JSON
const NOOP = () => {};

const TOO_LARGE = Symbol("too_large");
const INVALID_BODY = Symbol("invalid_body");

function randomHex64() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function json(status, value, extraHeaders = {}) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store, no-cache, must-revalidate",
      ...extraHeaders,
    },
  });
}

function text(status, value) {
  return new Response(value, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store, no-cache, must-revalidate",
    },
  });
}

/**
 * Strict origin policy: WORKER_ORIGIN is required and always allowed;
 * ALLOWED_ORIGINS is a comma-separated list of exact https/http origins.
 * Returns the allow-list, or null when the configuration is invalid.
 */
function allowedOrigins(env) {
  let base;
  try {
    base = new URL(env.WORKER_ORIGIN);
  } catch {
    return null;
  }
  if (base.protocol !== "https:" && base.protocol !== "http:") return null;
  const list = [base.origin];
  for (const entry of String(env.ALLOWED_ORIGINS ?? "").split(",")) {
    const raw = entry.trim();
    if (raw === "") continue;
    let parsed;
    try {
      parsed = new URL(raw);
    } catch {
      return null;
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:")
      return null;
    list.push(parsed.origin);
  }
  return [...new Set(list)];
}

function corsFor(origin, allowList) {
  const headers = { vary: "origin" };
  if (origin && allowList.includes(origin)) {
    headers["access-control-allow-origin"] = origin;
  }
  return headers;
}

async function readJsonBody(request) {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) return TOO_LARGE;
  const reader = request.body?.getReader();
  if (!reader) return INVALID_BODY;
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel().catch(NOOP);
      return TOO_LARGE;
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let parsed;
  try {
    parsed = JSON.parse(new TextDecoder().decode(merged));
  } catch {
    return INVALID_BODY;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return INVALID_BODY;
  }
  return parsed;
}

// --------------------------------------------------------------------------
// Durable Object: one instance (and one SQLite row) per table.
// --------------------------------------------------------------------------

export class Table {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this._tail = Promise.resolve();
    this._schema = null;
  }

  // Serialize every operation on this instance so awaits never interleave
  // read-modify-write sequences on the binding row.
  _serialize(op) {
    const run = () => op();
    const result = this._tail.then(run, run);
    this._tail = result.then(NOOP, NOOP);
    return result;
  }

  async fetch(request) {
    return this._serialize(() => this._handle(request));
  }

  async alarm() {
    return this._serialize(() => this._alarm());
  }

  async _handle(request) {
    try {
      await this._ensureSchema();
      const action = new URL(request.url).pathname.replace(/^\//, "");
      const body = await request.json().catch(() => null);
      if (body === null || typeof body !== "object") {
        return json(400, { error: "invalid_body" });
      }
      const origin = request.headers.get("x-ts-origin");
      const meta = { origin: origin || null };
      switch (action) {
        case "start":
          return this._start(body, meta);
        case "callback":
          return this._callback(body);
        case "poll":
          return this._poll(body, meta);
        case "check":
          return this._check(body);
        case "unlink":
          return this._unlink(body);
        default:
          return json(404, { error: "not_found" });
      }
    } catch {
      // Never log tokens or secrets; the error surface is only a status code.
      return json(500, { error: "internal_error" });
    }
  }

  async _ensureSchema() {
    if (!this._schema) {
      this._schema = (async () => {
        this.ctx.storage.sql.exec(`
          CREATE TABLE IF NOT EXISTS binding (
            table_id TEXT PRIMARY KEY,
            status TEXT NOT NULL,
            poll TEXT,
            admin TEXT,
            refresh_token TEXT,
            state TEXT,
            receipt_json TEXT,
            verified_at INTEGER,
            origin TEXT,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
          )
        `);
      })();
    }
    await this._schema;
  }

  // --- storage helpers ---

  async _read(key) {
    const sql = this.ctx.storage.sql;
    const cursor =
      key === null
        ? sql.exec("SELECT * FROM binding LIMIT 1")
        : sql.exec("SELECT * FROM binding WHERE table_id = ? LIMIT 1", key);
    return cursor.toArray()[0] ?? null;
  }

  _exec(sql, ...bindings) {
    return this.ctx.storage.sql.exec(sql, ...bindings);
  }

  async _touch(tableId) {
    await this._exec(
      "UPDATE binding SET updated_at = ? WHERE table_id = ?",
      Date.now(),
      tableId,
    );
  }

  async _expirePending(tableId) {
    await this._exec(
      "UPDATE binding SET status = 'expired', state = NULL, updated_at = ? WHERE table_id = ?",
      Date.now(),
      tableId,
    );
  }

  async _schedule() {
    const row = await this._read(null);
    if (!row) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    const candidates = [row.updated_at + INACTIVE_MS];
    if (row.status === "pending" && row.state !== null) {
      candidates.push(row.created_at + PENDING_TTL_MS);
    }
    const at = Math.max(Date.now() + 1_000, Math.min(...candidates));
    this.ctx.storage.setAlarm(new Date(at));
  }

  async _sign(tableId, status, verifiedAt) {
    return signReceipt(this.env, { table: tableId, status, verifiedAt });
  }

  // --- actions ---

  async _start(body, meta) {
    const tableId = body.table;
    if (typeof tableId !== "string" || !HEX64.test(tableId)) {
      return json(400, { error: "invalid_table" });
    }
    const now = Date.now();
    const row = await this._read(tableId);
    if (row && row.status === "active") {
      // A linked table is never overwritten by a stray re-link.
      return json(409, { status: "linked" });
    }
    if (
      row &&
      row.status === "pending" &&
      row.state !== null &&
      now < row.created_at + PENDING_TTL_MS
    ) {
      // Pending flow: keep the poll secret, rotate the single-use state.
      const state = randomHex64() + tableId;
      await this._exec(
        "UPDATE binding SET state = ?, origin = ?, updated_at = ? WHERE table_id = ?",
        state,
        meta.origin,
        now,
        tableId,
      );
      await this._schedule();
      return json(200, { url: this._authorizeURL(state), poll: row.poll });
    }
    const poll = randomHex64();
    const state = randomHex64() + tableId;
    await this._exec(
      `INSERT INTO binding (table_id, status, poll, admin, refresh_token, state,
         receipt_json, verified_at, origin, created_at, updated_at)
       VALUES (?, 'pending', ?, NULL, NULL, ?, NULL, NULL, ?, ?, ?)
       ON CONFLICT(table_id) DO UPDATE SET
         status = 'pending', poll = excluded.poll, admin = NULL,
         refresh_token = NULL, state = excluded.state, receipt_json = NULL,
         verified_at = NULL, origin = excluded.origin,
         created_at = excluded.created_at, updated_at = excluded.updated_at`,
      tableId,
      poll,
      state,
      meta.origin,
      now,
      now,
    );
    await this._schedule();
    return json(200, { url: this._authorizeURL(state), poll });
  }

  _authorizeURL(state) {
    try {
      return authorizeURL(this.env, state);
    } catch {
      return null;
    }
  }

  async _callback(body) {
    const tableId = body.table;
    const row = await this._read(tableId);
    // Single-use: the state is only redeemable once, while pending, and only
    // the one the pending flow currently holds.
    if (
      !row ||
      row.status !== "pending" ||
      row.state === null ||
      body.state !== row.state
    ) {
      return json(401, { error: "stale_flow" });
    }
    if (Date.now() >= row.created_at + PENDING_TTL_MS) {
      await this._expirePending(tableId);
      await this._schedule();
      return json(401, { error: "stale_flow" });
    }
    if (typeof body.code !== "string" || body.code === "") {
      return json(400, { error: "invalid_request" });
    }
    let result;
    try {
      result = await verifyPatreon(this.env, { code: body.code });
    } catch {
      // Upstream outage: do not consume the state; the user can retry.
      return json(503, { error: "upstream_unavailable" });
    }
    const verifiedAt = Date.now();
    if (result.status === "active") {
      const admin = randomHex64();
      const receipt = await this._sign(tableId, "active", verifiedAt);
      await this._exec(
        `UPDATE binding SET status = 'active', admin = ?, refresh_token = ?,
           state = NULL, receipt_json = ?, verified_at = ?, updated_at = ?
         WHERE table_id = ?`,
        admin,
        result.refresh_token ?? null,
        JSON.stringify(receipt),
        verifiedAt,
        verifiedAt,
        tableId,
      );
      await this._schedule();
      return text(
        200,
        "Membership verified. You can close this window and return to Foundry.",
      );
    }
    // Definitive "not entitled": ends this flow; the table can be restarted.
    const receipt = await this._sign(tableId, "expired", verifiedAt);
    await this._exec(
      `UPDATE binding SET status = 'expired', state = NULL, refresh_token = ?,
         receipt_json = ?, verified_at = ?, updated_at = ? WHERE table_id = ?`,
      result.refresh_token ?? null,
      JSON.stringify(receipt),
      verifiedAt,
      verifiedAt,
      tableId,
    );
    await this._schedule();
    const diagnostic =
      Number(this.env.P28_UNTIL) > Date.now() &&
      [
        "INVALID_GRANT",
        "IDENTITY_DENIED",
        "NO_MEMBERSHIPS",
        "NO_CAMPAIGN_MATCH",
        "NOT_ACTIVE",
        "NO_TIERS",
        "TIER_MISMATCH",
        "NOT_ACTIVE_NO_TIERS",
        "NOT_ACTIVE_TIER_MISMATCH",
      ].includes(result.reason);
    return text(
      200,
      "No active membership was found for this Patreon account." +
        (diagnostic ? ` Diagnostic: ${result.reason}` : ""),
    );
  }

  async _poll(body, meta) {
    const row = await this._read(body.table);
    if (!row) return json(401, { error: "stale_flow" });
    // The pending flow is bound to the origin that started it.
    if (
      row.origin !== null &&
      meta.origin !== null &&
      row.origin !== meta.origin
    ) {
      return json(401, { error: "stale_flow" });
    }
    if (
      row.status === "pending" &&
      Date.now() >= row.created_at + PENDING_TTL_MS
    ) {
      await this._expirePending(row.table_id);
      await this._schedule();
      return json(401, { error: "stale_flow" });
    }
    if (row.poll === null || body.poll !== row.poll) {
      return json(401, { error: "stale_flow" });
    }
    if (row.status === "pending") {
      await this._touch(row.table_id);
      return json(200, { status: "pending" });
    }
    if (
      row.status === "active" &&
      row.admin !== null &&
      typeof row.receipt_json === "string"
    ) {
      const payload = {
        admin: row.admin,
        receipt: JSON.parse(row.receipt_json),
      };
      // One-time delivery: the poll secret is invalidated with the admin.
      await this._exec(
        "UPDATE binding SET poll = NULL, updated_at = ? WHERE table_id = ?",
        Date.now(),
        row.table_id,
      );
      await this._schedule();
      return json(200, payload);
    }
    return json(401, { error: "stale_flow" });
  }

  async _check(body) {
    const row = await this._read(body.table);
    if (!row || row.admin === null || body.admin !== row.admin) {
      return json(401, { error: "unauthorized" });
    }
    const now = Date.now();
    if (
      typeof row.receipt_json === "string" &&
      typeof row.verified_at === "number" &&
      now < row.verified_at + REVALIDATE_MS
    ) {
      // Cached revalidation: replay the original receipt (original
      // verifiedAt, in ms) without touching upstream.
      await this._touch(row.table_id);
      await this._schedule();
      return json(200, JSON.parse(row.receipt_json));
    }
    if (row.refresh_token === null || typeof row.refresh_token !== "string") {
      // Nothing to re-verify with (expired without a token): keep serving the
      // last known receipt; its verifiedAt is the last verification time.
      await this._touch(row.table_id);
      await this._schedule();
      if (typeof row.receipt_json === "string") {
        return json(200, JSON.parse(row.receipt_json));
      }
      return json(401, { error: "unauthorized" });
    }
    let result;
    try {
      result = await verifyPatreon(this.env, {
        refresh_token: row.refresh_token,
      });
    } catch {
      return json(503, { error: "upstream_unavailable" });
    }
    const verifiedAt = Date.now();
    const receipt = await this._sign(row.table_id, result.status, verifiedAt);
    await this._exec(
      `UPDATE binding SET status = ?, refresh_token = ?, receipt_json = ?,
         verified_at = ?, updated_at = ? WHERE table_id = ?`,
      result.status,
      result.refresh_token ?? null,
      JSON.stringify(receipt),
      verifiedAt,
      verifiedAt,
      row.table_id,
    );
    await this._schedule();
    return json(200, receipt);
  }

  async _unlink(body) {
    const row = await this._read(body.table);
    if (!row || row.admin === null || body.admin !== row.admin) {
      return json(401, { error: "unauthorized" });
    }
    await this._exec("DELETE FROM binding WHERE table_id = ?", row.table_id);
    await this._schedule();
    return json(200, { status: "unlinked" });
  }

  async _alarm() {
    const row = await this._read(null);
    if (!row) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    const now = Date.now();
    if (row.status === "pending" && row.state !== null) {
      if (now >= row.created_at + PENDING_TTL_MS) {
        await this._expirePending(row.table_id);
      }
    }
    const current = await this._read(null);
    if (!current) return;
    if (now - current.updated_at >= INACTIVE_MS) {
      await this._exec(
        "DELETE FROM binding WHERE table_id = ?",
        current.table_id,
      );
      await this.ctx.storage.deleteAlarm();
      return;
    }
    await this._schedule();
  }
}

// --------------------------------------------------------------------------
// Worker transport
// --------------------------------------------------------------------------

const FIELD_VALIDATORS = {
  "/poll": { table: HEX64, poll: HEX64 },
  "/check": { table: HEX64, admin: HEX64 },
  "/unlink": { table: HEX64, admin: HEX64 },
  "/start": { table: HEX64 },
};

export default {
  async fetch(request, env, _ctx) {
    let cors = {};
    try {
      const url = new URL(request.url);
      const allowList = allowedOrigins(env);
      if (allowList === null) {
        // Fail closed on missing or malformed strict configuration.
        return json(503, { error: "config_unavailable" });
      }
      const origin = request.headers.get("origin");
      cors = corsFor(origin, allowList);
      if (origin !== null && !allowList.includes(origin)) {
        return json(403, { error: "origin_not_allowed" });
      }
      if (request.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: {
            ...cors,
            "cache-control": "no-store, no-cache, must-revalidate",
            "access-control-allow-methods": "GET, POST, OPTIONS",
            "access-control-allow-headers": "content-type",
            "access-control-max-age": "600",
          },
        });
      }

      if (url.pathname === "/callback") {
        if (request.method !== "GET") {
          return json(405, { error: "method_not_allowed" }, cors);
        }
        const state = url.searchParams.get("state") ?? "";
        if (!/^[0-9a-f]{128}$/.test(state)) {
          return json(401, { error: "stale_flow" }, cors);
        }
        const table = state.slice(64);
        return this._toTable(
          env,
          "callback",
          {
            table,
            state,
            code: url.searchParams.get("code"),
            origin,
          },
          cors,
        );
      }

      const validators = FIELD_VALIDATORS[url.pathname];
      if (validators === undefined) {
        return json(404, { error: "not_found" }, cors);
      }
      if (request.method !== "POST") {
        return json(405, { error: "method_not_allowed" }, cors);
      }

      if (url.pathname === "/start" && env.RATE_LIMITER) {
        const limited = await this._rateLimited(env, request);
        if (limited) {
          return json(
            429,
            { error: "rate_limited" },
            {
              ...cors,
              "retry-after": "30",
            },
          );
        }
      }

      const body = await readJsonBody(request);
      if (body === TOO_LARGE) {
        return json(413, { error: "payload_too_large" }, cors);
      }
      if (body === INVALID_BODY) {
        return json(400, { error: "invalid_request" }, cors);
      }
      for (const [field, pattern] of Object.entries(validators)) {
        if (typeof body[field] !== "string" || !pattern.test(body[field])) {
          return json(400, { error: "invalid_request" }, cors);
        }
      }
      return this._toTable(
        env,
        url.pathname.slice(1),
        { ...body, origin: request.headers.get("origin") },
        cors,
      );
    } catch {
      // No request data is logged: it may contain tokens or secrets.
      return json(500, { error: "internal_error" }, cors);
    }
  },

  async _rateLimited(env, request) {
    const limiter = env.RATE_LIMITER;
    // Current bindings expose limit({ key }); older ones exposed get().
    const invoke = limiter.limit ?? limiter.get;
    if (typeof invoke !== "function") return false;
    let outcome;
    try {
      const key = request.headers.get("cf-connecting-ip") ?? "unknown";
      outcome = invoke.call(limiter, { key });
      if (typeof outcome?.then === "function") outcome = await outcome;
    } catch {
      // A rate-limiter outage must not interrupt play.
      return false;
    }
    return (
      outcome !== null && outcome !== undefined && outcome.success === false
    );
  },

  async _toTable(env, action, payload, cors) {
    const { origin, ...fields } = payload;
    const headers = { "content-type": "application/json" };
    if (origin) headers["x-ts-origin"] = origin;
    const stub = env.TABLE.get(env.TABLE.idFromName(fields.table));
    const upstream = await stub.fetch(
      new Request("https://membership.internal/" + action, {
        method: "POST",
        headers,
        body: JSON.stringify(fields),
      }),
    );
    const body = await upstream.text();
    const merged = {
      "cache-control": "no-store, no-cache, must-revalidate",
      "content-type":
        upstream.headers.get("content-type") ??
        "application/json; charset=utf-8",
      ...cors,
    };
    return new Response(body, { status: upstream.status, headers: merged });
  },
};
