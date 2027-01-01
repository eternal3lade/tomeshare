// dnd5e checks the weapon's baseItem against the final segment of a
// proficiency grant. Keep the source's generic "swords" unresolved.
const baseItem = "shortsword";
const grant = `weapon:mar:${baseItem}`;

export function reconcileWeaponType(data) {
  const source = data.flags?.tomeshare?.sourceKey;
  const type = data.system?.type;
  if (
    data.type === "weapon" &&
    data.name === "Sword, Short" &&
    source?.version === 1 &&
    source.key === "equipment:weapon:sword-short" &&
    type?.value === "martialM" &&
    !type.baseItem
  )
    type.baseItem = baseItem;
}

export function reconcileWeaponGrants(traits, weapons) {
  if (
    !Array.isArray(weapons) ||
    !weapons.some(
      (w) => typeof w === "string" && /^short swords?$/i.test(w.trim()),
    )
  )
    return;
  const matches = traits.filter(
    (n) =>
      n.level === 1 &&
      n.classRestriction === "primary" &&
      n.configuration?.mode === "default" &&
      Array.isArray(n.configuration.grants) &&
      n.configuration.grants.includes("weapon:sim"),
  );
  if (matches.length !== 1) return;
  const { grants } = matches[0].configuration;
  if (!grants.includes("weapon:mar") && !grants.includes(grant))
    grants.push(grant);
}
