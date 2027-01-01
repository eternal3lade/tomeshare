import type { ContentEntry } from "@tomeshare/schema";
import { blocksToHtml } from "./render.js";

type Attack = Extract<ContentEntry, { kind: "adversary" }>["attacks"][number];

// Match only a leading damage term. Never search a save or other rider for dice.
function term(text: string) {
  const match =
    /^(?:\d+\s*\(([^()]+)\)|([1-9]\d*d\d+(?:\s*[+-]\s*\d+)?|\d+))\s+(acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder)\s+damage\b/i.exec(
      text,
    );
  if (!match) return;
  const formula = (match[1] ?? match[2]!).replace(/\s/g, "");
  const types = [match[3]!.toLowerCase()];
  const rest = text.slice(match[0].length).trim();
  if (/^\d+$/.test(formula))
    return { part: { types, custom: { enabled: true, formula } }, rest };
  const dice = /^([1-9]\d*)d(4|6|8|10|12|20|100)([+-]\d+)?$/i.exec(formula);
  if (!dice) return;
  return {
    part: {
      types,
      number: Number(dice[1]),
      denomination: Number(dice[2]),
      bonus: dice[3]?.replace(/^\+/, "") ?? "",
    },
    rest,
  };
}

function damageParts(text: string) {
  const first = term(text);
  if (!first) return;
  const parts = [first.part];
  let rest = first.rest;
  while (/^,?\s*plus\s+/i.test(rest)) {
    const next = term(rest.replace(/^,?\s*plus\s+/i, ""));
    if (!next) return;
    parts.push(next.part);
    rest = next.rest;
  }
  return { parts, rest };
}

export function adversaryAttackItems(
  attack: Attack,
  activityId: (mode: string, twoHands: boolean) => string = (mode, twoHands) =>
    `ts${mode}${twoHands ? "Two" : "Base"}`
      .replace(/[^a-z0-9]/gi, "")
      .toLowerCase()
      .padEnd(16, "0")
      .slice(0, 16),
) {
  const text = attack.body
    .map((b) => (b.type === "paragraph" ? b.text : ""))
    .join(" ")
    .trim()
    .replace(/[−–]/g, "-");
  const header =
    /^(melee or ranged|melee|ranged)\s+(weapon|spell)\s+attack\s*:?\s*([+-]?\d+)\s+to hit\b/i.exec(
      text,
    );
  if (!header) return [];
  const bonus = header[3]!.replace(/^\+/, "");
  if (
    attack.toHit != null &&
    attack.toHit.trim().replace(/[−–]/g, "-").replace(/^\+/, "") !== bonus
  )
    return [];
  // Prefer the printed Hit clause: older exports sometimes include reach in damage.
  const hit = /\bHit\s*:\s*/i.exec(text);
  const damage = hit
    ? text.slice(hit.index + hit[0].length)
    : attack.damage?.trim().replace(/[−–]/g, "-");
  const base = damage && damageParts(damage);
  if (!base) return [];
  const modes = header[1]!.toLowerCase().split(" or ");
  const variants = modes.map((mode) => ({
    mode,
    parts: base.parts,
    twoHands: false,
  }));
  const alt = /^,?\s*or\s+/i.exec(base.rest);
  if (alt && modes.includes("melee")) {
    const other = damageParts(base.rest.slice(alt[0].length));
    if (other && /^if\b[^.]*\btwo hands\b/i.test(other.rest))
      variants.push({ mode: "melee", parts: other.parts, twoHands: true });
  }
  // dnd5e 6.x flat bypasses proficiency/ability. Feats with explicit parts
  // avoid weapon base damage and its automatic @mod addition.
  const activities = Object.fromEntries(
    variants.map(({ mode, parts, twoHands }) => {
      const id = activityId(mode, twoHands);
      return [
        id,
        {
          _id: id,
          type: "attack",
          name: `${attack.name} (${mode}${twoHands ? ", two hands" : ""})`,
          // dnd5e 6.x sheet: an item appears in its activation-type section
          // only when an activity carries one (no activity = "features").
          activation: { type: "action", scalar: false },
          attack: {
            ability: "none",
            flat: true,
            bonus,
            type: { value: mode, classification: header[2]!.toLowerCase() },
          },
          damage: { includeBase: false, parts },
        },
      ];
    }),
  );
  return [
    {
      name: attack.name,
      type: "feat",
      system: { description: { value: blocksToHtml(attack.body) }, activities },
    },
  ];
}
