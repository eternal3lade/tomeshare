// Keep the native clone, render lifecycle and guarded completion batch. In
// dnd5e 6.1.2 automaticApplication asks each flow for apply data at render
// time; false opens the normal picker. Never mark a step itself automatic:
// the manager can then submit it without first requesting its apply data.
// Steps are rebuilt per render, so every patch is applied from the
// preAdvancementManagerRender hook and marked to stay idempotent.
export function creatorItemManager(Manager, actor, data) {
  const manager = Manager.forNewItem(actor, data, {
    automaticApplication: true,
  });
  const patchBootstrap = (flow) => {
    // The Creator resolves every choice on documents it imports itself.
    // dnd5e's render bootstrap, apply(level, {}, {initial:true}),
    // evaluates native trait pools before the first render; on imported
    // documents that enumeration throws (custom token pools and trait
    // category lookups the system cannot resolve here), and the
    // bootstrap's only purpose — pre-selecting singleton defaults — is
    // already done by the Creator's planner. Skip it; the silent flow
    // supplies the real answers. Genuine submissions are never guarded.
    const advancement = flow.advancement;
    if (!advancement || advancement.__tsBootstrapGuarded) return;
    advancement.__tsBootstrapGuarded = true;
    const apply = advancement.apply.bind(advancement);
    advancement.apply = async (level, applyData = {}, options = {}) => {
      if (options?.initial) return false;
      return apply(level, applyData, options);
    };
  };
  const patchStep = (step) => {
    const flow = step.flow;
    if (!flow || step.type !== "forward") return; // Final level marker has no flow.
    if (flow.__tsFlowGuarded) {
      // Flow persists but may have rebuilt its advancement object; keep the
      // render-bootstrap guard attached to the current instance.
      patchBootstrap(flow);
      return;
    }
    flow.__tsFlowGuarded = true;
    patchBootstrap(flow);
    const advancement = flow.advancement;
    const config = advancement?.configuration;
    const native = flow.getAutomaticApplicationValue?.bind(flow);
    flow.getAutomaticApplicationValue = async () => {
      // The manager re-renders a rejected step. Don't retry it in a loop.
      if (step.error) return false;
      if (!advancement?.configuration) return false;
      switch (advancement.type) {
        case "AbilityScoreImprovement":
          // Native ASI has no automatic value. Mirror its initial fixed
          // assignments, leaving caps and actor updates to ASI.apply.
          if (
            config.points !== 0 ||
            advancement.allowFeat !== false ||
            !Object.values(config.fixed ?? {}).some(Boolean)
          )
            return false;
          return { type: "asi", assignments: { ...config.fixed } };
        case "Size": {
          // 6.1.2 compares the Set itself with 1 and returns a bare string.
          const sizes = Array.from(config.sizes ?? []);
          return sizes.length === 1 ? { size: sizes[0] } : false;
        }
        case "Trait":
        case "ItemGrant":
          // Native checks actor-dependent replacements, optional grants and
          // spell ability choices on the clone after earlier steps ran.
          // When the system cannot evaluate a pool it throws — treat that
          // as "no automatic value" and let the silent flow answer.
          try {
            return (await native?.()) ?? false;
          } catch {
            return false;
          }
        default:
          return false;
      }
    };
  };
  const instrument = () => {
    for (const step of manager.steps) patchStep(step);
  };
  instrument();
  const ids = [];
  ids.push([
    "dnd5e.preAdvancementManagerRender",
    Hooks.on("dnd5e.preAdvancementManagerRender", (app) => {
      if (app === manager) instrument();
    }),
  ]);
  ids.push([
    "closeAdvancementManager",
    Hooks.on("closeAdvancementManager", (app) => {
      if (app !== manager) return;
      for (const [hook, id] of ids) Hooks.off(hook, id);
    }),
  ]);
  return manager;
}
