// Development composition: the free entry point never imports the wizard.
import "./main.js";
import { applyChoice, catalog, guide, registerCreator } from "./creator.js";
import { isEntitled } from "./creator-access.js";

registerCreator();
const shared = globalThis.TomeShare ?? {};
globalThis.TomeShare = {
  ...shared,
  openCreatorWorkspace: (actor) => guide(actor),
  membershipMessage: () => isEntitled(game.user).message,
  applyChoice,
  catalog,
};
