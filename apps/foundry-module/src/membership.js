import { accessMessage } from "./access-messages.js";
import * as client from "./membership-client.js";
import * as table from "./table-membership.js";

function gm() {
  return globalThis.game?.user?.isGM === true;
}

function requireControl(initial = false) {
  if (!gm() || (!client.canManage() && (!initial || table.hasBinding())))
    throw new Error("Use the original GM browser to manage membership.");
}
let refreshTimer;
export const membership = {
  message() {
    return accessMessage(table.readTable(globalThis.game?.user).status);
  },
  linked() {
    return table.hasBinding() || table.snapshot().status === "active";
  },
  canManage() {
    return gm() && client.canManage();
  },
  start() {
    requireControl(true);
    return client.start();
  },
  poll(active) {
    requireControl(true);
    return client.poll(active);
  },
  async bind(candidate) {
    requireControl(true);
    const result = await client.bind(candidate);
    if (result?.status === "active") await table.commit(result);
    return result;
  },
  discard() {
    return undefined;
  },
  async refresh() {
    requireControl();
    return table.verify(true);
  },
  async unlink(options = false) {
    requireControl();
    const local = options === true || options?.local === true;
    if (local) return table.clear();
    await client.unlink();
    return table.clear();
  },
  configure(value) {
    requireControl(true);
    if (client.canManage())
      throw new Error("Unlink before changing the Worker.");
    return client.setServer(value);
  },
  server() {
    return client.server();
  },
  initialize() {
    if (gm() && !refreshTimer)
      refreshTimer = setInterval(() => {
        if (client.canManage()) table.verify().catch(() => undefined);
      }, 60000);
    return table.verify(true).catch(() => undefined);
  },
};
