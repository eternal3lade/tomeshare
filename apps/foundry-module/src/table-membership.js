// Private development composition only. Distribution builds alias this module
// to table-membership.production.js, so this code is never in a shipped
// bundle. The compatibility surface lets shared UI call the same methods
// without triggering network verification in development.
const DEVELOPMENT = { status: "development" };

export function readTable() {
  return { ...DEVELOPMENT };
}

export function hasBinding() {
  return false;
}
export function snapshot() {
  return { ...DEVELOPMENT };
}

export function commit() {
  return { ...DEVELOPMENT };
}

export function clear() {
  return { ...DEVELOPMENT };
}

export function verify() {
  return Promise.resolve({ ...DEVELOPMENT });
}
