import { accessMessage } from "./access-messages.js";
import * as client from "./membership-client.js";
import * as table from "./table-membership.js";

function gm() {
  return globalThis.game?.user?.isGM === true;
}

export const membership = {
  message() {
    return accessMessage(table.readTable(globalThis.game?.user).status);
  },
  linked() {
    return table.snapshot().status === "active";
  },
  canManage() {
    return gm() && client.canManage();
  },
  start() {
    return client.start();
  },
  poll(active) {
    return client.poll(active);
  },
  async bind(candidate) {
    if (!gm()) throw new Error("Only the GM can link Patreon.");
    const result = await client.bind(candidate);
    if (result?.status === "active") table.commit(result);
    return result;
  },
  discard() {
    return undefined;
  },
  async refresh() {
    if (!gm()) throw new Error("Only the GM can refresh membership.");
    return table.verify(true);
  },
  async unlink(options = false) {
    if (!gm()) throw new Error("Only the GM can manage table membership.");
    const local = options === true || options?.local === true;
    if (local) return table.clear();
    await client.unlink();
    return table.clear();
  },
  configure(value) {
    return client.setServer(value);
  },
  server() {
    return client.server();
  },
  initialize() {
    return typeof table.verify === "function"
      ? table.verify().catch(() => undefined)
      : undefined;
  },
};
