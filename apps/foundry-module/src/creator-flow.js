import { validBranch } from "./creator-subculture.js";
import { scoresComplete } from "./creator-stats.js";
// P22 — the approved wizard order, required picks, and choice dependencies.
// The workspace, the persisted draft, and the confirmation prompts all read
// this file so the order can never drift apart. Synthetic fixtures only.
export const steps = [
  ["culture", "Heroic Culture", "race"],
  ["subculture", "Subculture", null],
  ["calling", "Calling", "class"],
  ["abilities", "Ability Scores", null],
  ["background", "Background", "background"],
  ["features", "Features", "feat"],
  ["equipment", "Starting Equipment", null],
  ["identity", "Identity", null],
  ["patron", "Patron", null],
  ["review", "Review", null],
];
export const STEP_IDS = steps.map(([id]) => id);
const required = new Set(["abilities", "culture", "calling", "background"]);

// A step counts as satisfied once it is required, picked, or already applied.
export function isOptionalStep(step) {
  return (
    !required.has(step) &&
    step !== "equipment" &&
    step !== "features" &&
    step !== "subculture"
  );
}
export function stepComplete(step, state) {
  if (step === "subculture")
    return Boolean(
      state.applied?.has("culture") ||
      (state.selected?.culture &&
        validBranch(state.selected.culture, state.subculture)),
    );
  if (step === "abilities")
    return Boolean(
      state.scoresApplied || scoresComplete(state.scores) || state.committed,
    );
  if (step === "equipment") return Boolean(state.gearComplete);
  if (step === "features") return Boolean(state.committed);
  if (required.has(step))
    return Boolean(state.applied?.has(step) || state.selected?.[step]);
  return true;
}
export function missingNotice(step) {
  return (
    {
      abilities: "Assign all six ability scores before continuing.",
      culture: "Choose a heroic culture before continuing.",
      subculture:
        "Choose a subculture and its proficiencies before continuing.",
      calling: "Choose your level 1 calling before continuing.",
      background:
        "Choose a background from your heroic culture before continuing.",
      equipment: "Choose all starting equipment before continuing.",
      features: "Apply your core choices to the sheet before continuing.",
    }[step] ?? "Choose an option before continuing."
  );
}

// Changing an upstream choice drops only the choices that depend on it.
export const dependents = {
  culture: ["background", "equipment"],
  calling: ["features", "equipment"],
  background: ["features", "equipment"],
  features: ["equipment"],
};
const names = {
  calling: "calling",
  culture: "culture",
  background: "background",
  features: "feature selections",
  equipment: "equipment selections",
};
export function lostChoices(step, state) {
  // A first pick cannot lose anything; only replacing a saved pick can.
  if (!state.selected?.[step]) return [];
  const lost = [];
  for (const key of dependents[step] ?? []) {
    if (state.applied?.has(key)) continue;
    if (key === "equipment") {
      if (Object.keys(state.gearSel ?? {}).length)
        lost.push({ step: key, label: names[key] });
      continue;
    }
    if (key === "features") continue; // applied feats are never undone
    if (state.selected?.[key]) lost.push({ step: key, label: names[key] });
  }
  return lost;
}
// Apply choices to the sheet in the approved order: scores before any class.
export const applyOrder = ["abilities", "culture", "calling", "background"];
