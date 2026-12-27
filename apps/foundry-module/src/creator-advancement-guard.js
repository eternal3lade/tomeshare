const guarded = new WeakSet();

// dnd5e 6.1.2: Next and Complete await flow.submit; picking a trait uses
// _onSubmitForm instead. Throw the same recoverable error as native HP so
// the manager stays on this step without interfering with changes or Back.
// Call from the Creator manager’s scoped dnd5e.preAdvancementManagerRender hook.
export function guardCreatorAdvancement(manager) {
  const flow = manager.step?.flow;
  if (flow?.advancement?.type !== "Trait" || guarded.has(flow)) return;
  guarded.add(flow);
  const submit = flow.submit;
  flow.submit = async function (...args) {
    const remaining = await this.advancement.availableChoices();
    // Native choices account for existing proficiencies and replacements;
    // configured counts alone can demand impossible picks.
    if (
      remaining?.choices
        .asOptions()
        .some(({ value, disabled }) => value && !disabled)
    ) {
      throw new this.advancement.constructor.ERROR(remaining.label, {
        selector: 'select[name="added"]',
      });
    }
    return submit.apply(this, args);
  };
}
