// No stock dnd5e base items exist for these imports. Match stable identity,
// not display names, and let Item5e prepare its own proficiency term once.
export const GREAT_BOW = "Great Bow";
export const MATTOCK = "Mattock";
const cultureWeapons = new Map([
  ["equipment:weapon:great-bow", { type: "martialR", label: GREAT_BOW }],
  ["equipment:weapon:mattock", { type: "martialM", label: MATTOCK }],
]);
const installed = new WeakSet();
export function installCultureWeapons() {
  const models = globalThis.CONFIG?.Item?.dataModels;
  const Weapon = models?.weapon;
  if (!Weapon || installed.has(Weapon)) return;
  class CultureWeapon extends Weapon {
    get proficiencyMultiplier() {
      const native = super.proficiencyMultiplier;
      if (native || Number.isFinite(this.proficient)) return native;
      const source = this.parent.flags?.tomeshare?.sourceKey;
      const weapon = source?.version === 1 && cultureWeapons.get(source.key);
      const actor = this.parent.actor;
      if (
        !weapon ||
        weapon.type !== this.type.value ||
        actor?.type !== "character"
      )
        return native;
      const trait = actor.system.traits?.weaponProf;
      const name = weapon.label.toLowerCase();
      return trait?.value?.has(name.replaceAll(" ", "")) ||
        trait?.custom
          ?.split(/[,;]/)
          .some((entry) => entry.trim().toLowerCase() === name)
        ? 1
        : native;
    }
  }
  installed.add(CultureWeapon);
  models.weapon = CultureWeapon;
}
