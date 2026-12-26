/* Distribution reader. Release builds alias table-membership.js to this file.
   Development builds retain the private reader and never bundle this module. */
import { verifyReceipt } from "./membership-client.js";
let state = { status: "unavailable", lastVerified: 0 };
let verifying = null;
function clone() {
  return { ...state };
}
function normalizeStatus(value) {
  if (value === "active" || value === "expired" || value === "unavailable")
    return value;
  return "unavailable";
}

function update(receipt) {
  const { status, verifiedAt } = receipt || {};
  const next = normalizeStatus(status);
  if (next === "active") {
    const timestamp = Number(verifiedAt) || 0;
    if (timestamp > 0) state = { status: "active", lastVerified: timestamp };
    return clone();
  }
  if (
    next === "unavailable" &&
    (state.status === "active" || state.status === "offline")
  ) {
    state = { status: "offline", lastVerified: state.lastVerified };
  } else {
    state = { status: next, lastVerified: 0 };
  }
  return clone();
}
export function readTable(user) {
  if (!user?.isGM)
    return state.status === "active"
      ? { status: "active", lastVerified: state.lastVerified }
      : { ...state, status: "expired" };
  return clone();
}
export function snapshot() {
  return clone();
}
export function verify(force = false) {
  if (!globalThis.game?.user?.isGM) return Promise.resolve(clone());
  if (verifying) return verifying;
  const now = Date.now();
  const fresh = state.status === "active" && now - state.lastVerified < 3600000;
  if (fresh && !force) return Promise.resolve(clone());
  const isOffline = state.status === "offline";
  verifying = Promise.resolve(
    verifyReceipt({
      force,
      lastVerified: isOffline ? state.lastVerified : undefined,
    }),
  )
    .then(update, () => {
      if (isOffline || state.status === "active")
        state = { status: "offline", lastVerified: state.lastVerified };
      return clone();
    })
    .finally(() => {
      verifying = null;
    });
  return verifying;
}
export function commit(candidate) {
  if (candidate?.table && candidate.status) update({ ...candidate });
  return clone();
}
export function clear() {
  state = { status: "unavailable", lastVerified: 0 };
  return clone();
}
export function __test(value) {
  state = {
    status: value?.status || "unavailable",
    lastVerified: Number(value?.lastVerified) || 0,
  };
  return clone();
}
