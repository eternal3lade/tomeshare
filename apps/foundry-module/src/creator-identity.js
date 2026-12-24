import { escapeHtml } from "@tomeshare/foundry-adapter";

export function identityHtml(actor, identity = {}, patrons = []) {
  const selected = identity.patron ?? actor?.flags?.tomeshare?.patron ?? "";
  const choices = patrons.filter((p) => p.patron && p.uuid);
  const picker =
    choices.length || selected
      ? `<label>Patron <select data-identity="patron">
    <option value="">None</option>
    ${selected && !choices.some((p) => p.uuid === selected) ? "<option selected disabled>Source unavailable</option>" : ""}
    ${choices.map((p) => `<option value="${escapeHtml(p.uuid)}"${p.uuid === selected ? " selected" : ""}>${escapeHtml(p.name)}</option>`).join("")}
  </select></label>`
      : "";
  const name = String(identity.name ?? actor?.name ?? "");
  const portrait = String(identity.portrait ?? actor?.img ?? "");
  const token = String(
    identity.token ?? actor?.prototypeToken?.texture?.src ?? "",
  );
  const biography = String(
    identity.biography ?? actor?.system?.details?.biography?.value ?? "",
  );
  const physical = String(
    identity.physical ?? actor?.system?.details?.physical ?? "",
  );
  const narrative = String(
    identity.narrative ?? actor?.system?.details?.narrative ?? "",
  );

  return `<div class="ts22-identity">
  ${picker}
  <label>Name <input type="text" data-identity="name" value="${escapeHtml(name)}"/></label>
  <label>Portrait <input type="text" data-identity="portrait" value="${escapeHtml(portrait)}"/> <button type="button" data-image="portrait">Browse…</button></label>
  <label>Token <input type="text" data-identity="token" value="${escapeHtml(token)}"/> <button type="button" data-image="token">Browse…</button></label>
  <label>Biography <textarea data-identity="biography">${escapeHtml(biography)}</textarea></label>
  <label>Physical Appearance <textarea data-identity="physical">${escapeHtml(physical)}</textarea></label>
  <label>Narrative &amp; Notes <textarea data-identity="narrative">${escapeHtml(narrative)}</textarea></label>
</div>`;
}

export function identityPatch(actor, identity = {}, patrons = []) {
  if (!actor) return {};
  const patch = {};

  function validatePath(val) {
    if (typeof val !== "string") return undefined;
    const trimmed = val.trim();
    if (!trimmed) return "";
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) || trimmed.startsWith("//")) {
      return undefined; // remote URL / protocol rejected
    }
    if (
      trimmed.includes("<") ||
      trimmed.includes(">") ||
      trimmed.includes('"') ||
      trimmed.includes("'") ||
      trimmed.includes("javascript:")
    ) {
      return undefined; // XSS characters rejected
    }
    return trimmed;
  }

  const origName = actor.name ?? "";
  const origPortrait = actor.img ?? "";
  const origToken = actor.prototypeToken?.texture?.src ?? "";
  const origBio = actor.system?.details?.biography?.value ?? "";
  const origPhys = actor.system?.details?.physical ?? "";
  const origNarr = actor.system?.details?.narrative ?? "";

  if (Object.hasOwn(identity, "name")) {
    const v = String(identity.name ?? "").trim();
    if (v && v !== origName) {
      patch.name = v;
    }
  }

  if (Object.hasOwn(identity, "portrait")) {
    const v = validatePath(identity.portrait);
    if (v !== undefined && v !== origPortrait) {
      patch.img = v;
    }
  }

  if (Object.hasOwn(identity, "token")) {
    const v = validatePath(identity.token);
    if (v !== undefined && v !== origToken) {
      patch["prototypeToken.texture.src"] = v;
    }
  }

  if (Object.hasOwn(identity, "biography")) {
    const v = String(identity.biography ?? "");
    if (v !== origBio) {
      patch["system.details.biography.value"] = v;
    }
  }

  if (Object.hasOwn(identity, "physical")) {
    const v = String(identity.physical ?? "");
    if (v !== origPhys) {
      patch["system.details.physical"] = v;
    }
  }

  if (Object.hasOwn(identity, "narrative")) {
    const v = String(identity.narrative ?? "");
    if (v !== origNarr) {
      patch["system.details.narrative"] = v;
    }
  }

  if (Object.hasOwn(identity, "patron")) {
    const next = identity.patron || null;
    if (next && !patrons.some((p) => p.patron && p.uuid === next))
      throw new Error(
        "Patron unavailable. Choose an approved patron or clear the selection.",
      );
    if (next !== (actor?.flags?.tomeshare?.patron ?? null))
      patch["flags.tomeshare.patron"] = next;
  }
  return patch;
}

export async function chooseImage(key, current) {
  if (typeof FilePicker === "undefined" || !FilePicker) {
    return null;
  }
  return new Promise((resolve) => {
    try {
      const fp = new FilePicker({
        type: "image",
        current: current || "",
        callback: (path) => {
          resolve(typeof path === "string" ? path : null);
        },
      });
      if (typeof fp.render === "function") {
        fp.render(true);
      }
    } catch {
      resolve(null);
    }
  });
}
