// Development composition: the free entry point never imports the wizard.
import "./main.js";
import { applyChoice, catalog, registerCreator } from "./creator.js";
import { openCreatorWorkspace } from "./creator-workspace.js";

registerCreator();
globalThis.TomeShare = { openCreatorWorkspace, applyChoice, catalog };
