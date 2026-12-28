// Only the binding GM talks to the Worker. Foundry GM-writable world settings
// replicate a bounded access snapshot, never the admin token or OAuth data.
import {
  canManage,
  server,
  tableId,
  verifyReceipt,
} from "./membership-client.js";
const HOUR = 3600000;
const WEEK = 168 * HOUR;
const KEY = "membershipAccess";
const NS = "tomeshare-import";
const empty = () => ({ status: "unavailable", lastVerified: 0 });
let state = empty();
let verifying = null;
let generation = 0;
const shared = () => globalThis.game?.settings;
function binding() {
  return { world: game.world.id, table: tableId(), server: server() };
}
function load(forRefresh = false) {
  const { table, world, server: origin } = binding();
  if (!table || !origin) return empty();
  const raw = shared().get(NS, KEY);
  if (!raw) return empty();
  let record;
  try {
    record = JSON.parse(raw);
  } catch {
    return empty();
  }
  if (
    record?.world !== world ||
    record.table !== table ||
    record.server !== origin
  )
    return empty();
  const { status, lastVerified } = record;
  if (status === "expired") return { status, lastVerified: 0 };
  const age = Date.now() - lastVerified;
  if (
    !["active", "offline"].includes(status) ||
    !Number.isSafeInteger(lastVerified) ||
    lastVerified <= 0 ||
    age < -60000 ||
    age >= WEEK
  )
    return empty();
  if (!forRefresh && status === "active" && age >= HOUR) return empty();
  return { status, lastVerified };
}
export function hasBinding() {
  return shared() && ["active", "offline"].includes(load(true).status);
}
export function snapshot() {
  return shared() ? load() : { ...state };
}
export function readTable() {
  return snapshot();
}
async function publish(next) {
  state = next;
  if (shared()) {
    const value =
      next.status === "unavailable"
        ? ""
        : JSON.stringify({
            ...binding(),
            status: next.status,
            lastVerified: next.lastVerified,
          });
    if (shared().get(NS, KEY) !== value) await shared().set(NS, KEY, value);
  }
  return { ...state };
}
function update(receipt, previous) {
  const { status, verifiedAt } = receipt || {};
  if (status === "active" && Number.isSafeInteger(verifiedAt) && verifiedAt > 0)
    return publish({ status, lastVerified: verifiedAt });
  if (status === "expired") return publish({ status, lastVerified: 0 });
  if (
    status === "unavailable" &&
    ["active", "offline"].includes(previous.status)
  )
    return publish({ status: "offline", lastVerified: previous.lastVerified });
  return publish(empty());
}
export async function verify(force = false) {
  if (!globalThis.game?.user?.isGM || (shared() && !canManage()))
    return snapshot();
  if (verifying) return verifying;
  const previous = shared() ? load(true) : snapshot();
  if (
    !force &&
    previous.status === "active" &&
    Date.now() - previous.lastVerified < HOUR
  )
    return previous;
  const epoch = generation;
  verifying = verifyReceipt()
    .catch(() => ({ status: "unavailable" }))
    .then((receipt) =>
      epoch === generation ? update(receipt, previous) : snapshot(),
    )
    .finally(() => {
      verifying = null;
    });
  return verifying;
}
export function commit(candidate) {
  if (
    !candidate?.table ||
    candidate.status !== "active" ||
    (shared() && (!canManage() || candidate.table !== tableId()))
  )
    return snapshot();
  generation++;
  return update(candidate, snapshot());
}
export function clear() {
  generation++;
  return publish(empty());
}
export function __test(value) {
  state = {
    status: value?.status || "unavailable",
    lastVerified: Number(value?.lastVerified) || 0,
  };
  return snapshot();
}
