/* Browser client for the self-hosted membership worker. It owns transport,
   random secrets, and local admin credentials only; the table snapshot lives
   in the reader that imports it. No Patreon credentials reach this process. */
const HEX64 = /^[0-9a-f]{64}$/;
const CONFIG_ERROR = "Membership verification is not configured.";
const GENERIC_ERROR = "Membership verification is unavailable.";
const PERMISSION_ERROR = "Only the GM can manage table membership.";
const SERVER_SETTING = "membershipServer";
const TABLE_SETTING = "membershipTable";
const LOCAL_TOKEN = "tomeshare-membership-admin";
const REQUEST_TIMEOUT_MS = 8000;
let fallbackSettings = {};
let fallbackStorage = {};
let session = null;
let configured = new WeakSet();

function generic(message) {
  const error = new Error(message);
  error.userMessage = message;
  return error;
}

function token() {
  if (typeof crypto?.getRandomValues !== "function")
    throw generic(CONFIG_ERROR);
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function settings() {
  const api = globalThis.game?.settings;
  if (!api)
    return {
      get: (k) => fallbackSettings[k] ?? "",
      set: async (k, v) => {
        fallbackSettings[k] = v;
      },
    };
  if (!configured.has(api)) {
    configured.add(api);
    const register = (name) => {
      const key = "tomeshare-import." + name;
      if (api.settings?.has?.(key) === false)
        api.register("tomeshare-import", name, {
          scope: "world",
          config: false,
          type: String,
          default: "",
        });
    };
    register(SERVER_SETTING);
    register(TABLE_SETTING);
    register("membershipAccess");
  }
  return {
    get: (k) => api.get("tomeshare-import", k),
    set: (k, v) => api.set("tomeshare-import", k, v),
  };
}

function storage() {
  const local = globalThis.localStorage;
  if (local && typeof local.getItem === "function") return local;
  return {
    getItem: (k) => fallbackStorage[k] ?? null,
    setItem: (k, v) => {
      fallbackStorage[k] = String(v);
    },
    removeItem: (k) => {
      delete fallbackStorage[k];
    },
  };
}

function setting(name, value = "") {
  try {
    const result = settings().get(name);
    return typeof result === "string" ? result : value;
  } catch {
    return value;
  }
}

async function saveSetting(name, value) {
  try {
    await settings().set(name, String(value));
  } catch {
    throw generic(CONFIG_ERROR);
  }
}

function isAdmin() {
  return globalThis.game?.user?.isGM === true;
}

export function canManage() {
  return isAdmin() && Boolean(getLocalToken());
}

function getLocalToken() {
  try {
    const value = storage().getItem(LOCAL_TOKEN);
    return typeof value === "string" && HEX64.test(value) ? value : "";
  } catch {
    return "";
  }
}

function setLocalToken(value) {
  try {
    if (value) storage().setItem(LOCAL_TOKEN, value);
    else storage().removeItem(LOCAL_TOKEN);
    return true;
  } catch {
    return false;
  }
}

function normalizeServer(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw generic(CONFIG_ERROR);
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:"))
    throw generic(CONFIG_ERROR);
  if (url.username || url.password || url.search || url.hash)
    throw generic(CONFIG_ERROR);
  if (!["", "/"].includes(url.pathname)) throw generic(CONFIG_ERROR);
  return url.origin;
}

export function server() {
  try {
    return normalizeServer(setting(SERVER_SETTING));
  } catch {
    return "";
  }
}

export async function setServer(value) {
  const next = normalizeServer(value);
  await saveSetting(SERVER_SETTING, next);
  return next;
}

export function tableId() {
  const value = setting(TABLE_SETTING);
  return HEX64.test(value) ? value : "";
}

async function ensureTableId() {
  const existing = tableId();
  if (existing) return existing;
  const next = token();
  await saveSetting(TABLE_SETTING, next);
  return next;
}

function request(endpoint, body) {
  const root = server();
  if (!root) return Promise.reject(generic(CONFIG_ERROR));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  return fetch(root + endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    mode: "cors",
    signal: controller.signal,
  }).finally(() => clearTimeout(timer));
}

async function safeJson(response) {
  let value = null;
  try {
    value = await response.json();
  } catch {
    return null;
  }
  return value && typeof value === "object" ? value : null;
}

function normalizeStatus(value) {
  if (value === "active" || value === "expired") return value;
  throw generic(GENERIC_ERROR);
}

function normalizeReceipt(value) {
  if (!value || typeof value !== "object") throw generic(GENERIC_ERROR);
  if (typeof value.table !== "string" || !HEX64.test(value.table))
    throw generic(GENERIC_ERROR);
  const status = normalizeStatus(value.status);
  const verifiedAt = Number(value.verifiedAt);
  const now = Date.now();
  if (
    !Number.isSafeInteger(verifiedAt) ||
    verifiedAt <= 0 ||
    verifiedAt > now + 60_000
  )
    throw generic(GENERIC_ERROR);
  return { table: value.table, status, verifiedAt };
}

async function post(endpoint, body) {
  const response = await request(endpoint, body).catch(() => null);
  if (!response) return { status: 0, body: null };
  return { status: response.status, body: await safeJson(response) };
}

export async function start() {
  if (!isAdmin()) throw generic(PERMISSION_ERROR);
  if (!server()) throw generic(CONFIG_ERROR);
  const table = await ensureTableId();
  const result = await post("/start", { table });
  if (result.status === 409)
    throw generic("This table is already linked from another browser.");
  if (result.status !== 200) throw generic(GENERIC_ERROR);
  const poll = result.body?.poll;
  if (typeof poll !== "string" || !HEX64.test(poll))
    throw generic(GENERIC_ERROR);
  let url;
  try {
    url = new URL(String(result.body?.url));
  } catch {
    throw generic(GENERIC_ERROR);
  }
  if (url.protocol !== "https:" || !url.searchParams.has("state"))
    throw generic(GENERIC_ERROR);
  session = { table, poll, started: Date.now() };
  return { url: url.href, table, poll };
}

export async function poll(active = session) {
  if (!active?.table || !HEX64.test(active.table)) return null;
  if (!active.poll || !HEX64.test(active.poll)) return null;
  const result = await post("/poll", {
    table: active.table,
    poll: active.poll,
  });
  if (result.status === 200 && result.body?.status === "pending") return null;
  if (result.status === 401)
    return { table: active.table, status: "expired", verifiedAt: 0 };
  if (!result.body?.admin || !HEX64.test(result.body.admin))
    throw generic(GENERIC_ERROR);
  const receipt = normalizeReceipt(result.body.receipt);
  if (receipt.status !== "active" || receipt.table !== active.table)
    throw generic(GENERIC_ERROR);
  return { ...receipt, admin: result.body.admin };
}

export async function bind(candidate) {
  if (!isAdmin()) throw generic(PERMISSION_ERROR);
  if (!candidate?.admin || !HEX64.test(candidate.admin))
    throw generic(GENERIC_ERROR);
  const result = await post("/check", {
    table: candidate.table,
    admin: candidate.admin,
  });
  if (result.status === 401)
    return { table: candidate.table, status: "expired", verifiedAt: 0 };
  if (result.status !== 200) throw generic(GENERIC_ERROR);
  const receipt = normalizeReceipt(result.body);
  if (receipt.table !== candidate.table) throw generic(GENERIC_ERROR);
  if (receipt.status !== "active") return receipt;
  if (!setLocalToken(candidate.admin)) throw generic(CONFIG_ERROR);
  return receipt;
}

export async function verifyReceipt() {
  const table = tableId();
  const admin = getLocalToken();
  if (!table || !admin)
    return { table: table || "", status: "expired", verifiedAt: 0 };
  if (!server()) return { table, status: "unavailable", verifiedAt: 0 };
  const result = await post("/check", { table, admin });
  if (result.status === 401) {
    setLocalToken("");
    return { table, status: "expired", verifiedAt: 0 };
  }
  if (result.status !== 200)
    return { table, status: "unavailable", verifiedAt: 0 };
  try {
    const receipt = normalizeReceipt(result.body);
    if (receipt.table !== table) throw generic(GENERIC_ERROR);
    return receipt;
  } catch {
    return { table, status: "unavailable", verifiedAt: 0 };
  }
}

export async function unlink({ local = false } = {}) {
  if (!isAdmin()) throw generic(PERMISSION_ERROR);
  const table = tableId();
  const admin = getLocalToken();
  if (!table || !admin) {
    if (!local) throw generic(CONFIG_ERROR);
    setLocalToken("");
    return { status: "unlinked" };
  }
  const result = await post("/unlink", { table, admin });
  if (result.status === 401) {
    setLocalToken("");
    return { status: "unlinked" };
  }
  if (result.status !== 200) throw generic(GENERIC_ERROR);
  setLocalToken("");
  return { status: "unlinked" };
}

export function resetClient() {
  session = null;
  fallbackSettings = {};
  fallbackStorage = {};
}
