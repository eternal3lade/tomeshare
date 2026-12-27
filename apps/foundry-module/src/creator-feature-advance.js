// Keep the native clone, render lifecycle and guarded completion batch. In
// dnd5e 6.1.2 automaticApplication asks each flow for apply data at render
// time; false opens the normal picker. Never mark a step itself automatic:
// the manager can then submit it without first requesting its apply data.
export function creatorItemManager(Manager, actor, data) {
  if (data.type !== "feat") return Manager.forNewItem(actor, data);
  const manager = Manager.forNewItem(actor, data, {
    automaticApplication: true,
  });
  for (const step of manager.steps) {
    const flow = step.flow;
    if (!flow || step.type !== "forward") continue; // Final level marker has no flow.
    const native = flow.getAutomaticApplicationValue?.bind(flow);
    flow.getAutomaticApplicationValue = async () => {
      // The manager re-renders a rejected step. Don't retry it in a loop.
      if (step.error) return false;
      const advancement = flow.advancement;
      const config = advancement?.configuration;
      if (!config) return false;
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
          return (await native?.()) ?? false;
        default:
          return false;
      }
    };
  }
  return manager;
}
