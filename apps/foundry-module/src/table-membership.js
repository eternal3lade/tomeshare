// Private development composition only. P28 replaces this module with a
// verified table snapshot reader. Never read a development flag from settings.
export function readTable() {
  return { status: "development" };
}
