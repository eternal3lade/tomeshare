// Membership dialog (P27/P28 UI). GM-only sign-in, binding approval, refresh
// and unlink over the membership API; players get a read-only status view.
// Legacy Dialog (appv1) like the module's other dialogs. All dynamic text is
// escaped; every API failure is reported with a generic safe message only.
import { escapeHtml } from "@tomeshare/foundry-adapter";

export const POLL_INTERVAL_MS = 2000;
export const POLL_TIMEOUT_MS = 120_000;

const GENERIC_ERROR = "Something went wrong. Please try again.";
const NO_STATUS = "No status is available.";
const TIMEOUT_TEXT =
  "Sign-in did not finish in time, and nothing was linked. You can try again.";
const WAITING_TEXT = "Waiting for sign-in to finish…";
const PRIVACY_TEXT =
  "Sign-in is always opt-in. Patreon handles authentication; TomeShare stores only whether this table is a member. No books or actors are uploaded. There are no ads in this dialog or anywhere else in the module.";
const READ_ONLY_TEXT =
  "Only the GM can sign in or change the membership. Players inherit access automatically.";
const NON_ADMIN_TEXT =
  "This browser does not hold the admin credential for this world. Sign in and refresh must be done from the original browser that set up this world.";
const UNLINK_WARNING =
  "Unlinking removes the membership for this world. Everyone in this world loses member access until a GM signs in again.";
const UNLINK_NON_ADMIN_WARNING =
  "This is not the original browser for this world. Unlink here only if you can no longer open that browser.";
const BIND_CONFIRM_TEXT =
  "Approve linking this Patreon membership to this world? Everyone at this table gains access. No books or actors are uploaded.";

/** Only exact Patreon https links become clickable; everything else renders inert. */
export function validateSignInUrl(url) {
  if (typeof url !== "string") return null;
  return /^https:\/\/(?:www\.)?patreon\.com\/[A-Za-z0-9\-._~:/?#@!$&*+,;=%]*$/.test(
    url,
  )
    ? url
    : null;
}

function escapeAttribute(s) {
  return escapeHtml(s).replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function signInLink(url) {
  const safe = validateSignInUrl(url);
  if (!safe) return "";
  return `<p><a href="${escapeAttribute(safe)}" target="_blank" rel="noopener noreferrer">Open Patreon sign-in in a new tab</a></p>`;
}

function button(action, label) {
  return `<button type="button" class="ts-membership-button" data-ts-action="${action}">${label}</button>`;
}

export function showMembership(
  api,
  { pollIntervalMs = POLL_INTERVAL_MS, pollTimeoutMs = POLL_TIMEOUT_MS } = {},
) {
  const isGM = globalThis.game?.user?.isGM === true;
  const state = {
    isGM,
    canManage: false,
    linked: false,
    phase: "idle",
    url: null,
    error: null,
  };
  if (isGM) refreshState();

  let dialog = null;
  let currentRoot = null;
  let session = null;
  let timer = null;
  let deadline = 0;
  let open = true;

  function refreshState() {
    if (state.isGM) {
      try {
        state.canManage = api.canManage() === true;
      } catch {
        state.error = GENERIC_ERROR;
      }
      try {
        state.linked = api.linked() === true;
      } catch {
        state.linked = false;
      }
    }
  }

  function statusText() {
    try {
      const message = api.message();
      return typeof message === "string" && message.trim() !== ""
        ? message
        : NO_STATUS;
    } catch {
      return GENERIC_ERROR;
    }
  }

  function linkedNote() {
    try {
      const linked = api.linked();
      if (linked === true) return "Linked to this world.";
      if (linked === false) return "Not linked.";
    } catch {
      /* the status line is authoritative; omit the note */
    }
    return null;
  }

  function actionsHtml() {
    if (!state.isGM) return "";
    const parts = ['<div class="ts-membership-actions">'];
    if (state.phase === "signingIn") {
      parts.push(button("cancel", "Cancel sign-in"));
    } else {
      if (!state.linked || state.canManage)
        parts.push(button("signin", "Sign in with Patreon"));
      if (state.canManage) parts.push(button("refresh", "Refresh"));
    }
    if (state.linked || state.canManage) parts.push(button("unlink", "Unlink"));
    parts.push("</div>");
    return parts.join("");
  }

  function panelHtml() {
    const canManage = state.canManage;
    const configurable =
      typeof api.server === "function" && typeof api.configure === "function";
    const needsConfiguration =
      configurable &&
      !state.linked &&
      !state.canManage &&
      state.phase === "idle";
    const note = linkedNote();
    const parts = ['<section class="ts-membership">'];
    parts.push(
      `<p class="ts-membership-status"><strong>Status:</strong> ${escapeHtml(statusText())}</p>`,
    );
    if (note)
      parts.push(
        `<p class="ts-membership-linked"><strong>Binding:</strong> ${escapeHtml(note)}</p>`,
      );
    if (state.error)
      parts.push(
        `<p class="ts-membership-error">${escapeHtml(state.error)}</p>`,
      );
    if (state.phase === "signingIn") {
      const link = signInLink(state.url);
      if (link) openLink();
      if (link)
        parts.push(
          `<p>If your browser blocked the sign-in window, use this link instead:</p>`,
          link,
        );
      parts.push(`<p>${escapeHtml(WAITING_TEXT)}</p>`);
    }
    parts.push(actionsHtml());
    if (needsConfiguration)
      parts.push(
        `<label>Worker URL<input class="ts-membership-server" type="url" placeholder="https://membership.example.workers.dev" value="${escapeAttribute(api.server?.() ?? "")}"></label><button type="button" class="ts-membership-button" data-ts-action="configure">Save Worker URL</button>`,
      );
    if (state.isGM && state.linked && !canManage)
      parts.push(`<p>${escapeHtml(NON_ADMIN_TEXT)}</p>`);
    if (!state.isGM) parts.push(`<p>${escapeHtml(READ_ONLY_TEXT)}</p>`);
    parts.push(
      `<p class="ts-membership-privacy">${escapeHtml(PRIVACY_TEXT)}</p>`,
    );
    parts.push("</section>");
    return parts.join("");
  }

  function paint() {
    currentRoot = null;
    if (!open || !dialog) return;
    dialog.data.content = panelHtml();
    dialog.render(true);
  }

  function stopPolling() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function schedule() {
    if (open && state.phase === "signingIn")
      timer = setTimeout(tick, pollIntervalMs);
  }

  async function tick() {
    timer = null;
    if (!open || state.phase !== "signingIn") return;
    if (Date.now() >= deadline) {
      state.phase = "idle";
      session = null;
      state.url = null;
      state.error = TIMEOUT_TEXT;
      paint();
      return;
    }
    let candidate = null;
    try {
      candidate = await api.poll(session);
    } catch {
      state.phase = "idle";
      session = null;
      state.url = null;
      state.error = GENERIC_ERROR;
      paint();
      return;
    }
    if (!open || state.phase !== "signingIn") return;
    if (candidate === null || candidate === undefined) {
      schedule();
      return;
    }
    if (candidate.status && candidate.status !== "active") {
      session = null;
      state.phase = "idle";
      state.url = null;
      state.error = GENERIC_ERROR;
      paint();
      return;
    }
    stopPolling();
    session = null;
    state.phase = "idle";
    state.url = null;
    paint();
    askBinding(candidate);
  }

  const actions = {
    configure: async () => {
      try {
        const input = currentRoot?.querySelector?.(".ts-membership-server");
        await api.configure(String(input?.value ?? ""));
        state.error = null;
      } catch {
        state.error = GENERIC_ERROR;
      }
      refreshState();
      paint();
    },
    signin: async () => {
      if (state.phase !== "idle") return;
      state.error = null;
      state.phase = "signingIn";
      paint();
      let next = null;
      try {
        next = await api.start();
      } catch {
        state.phase = "idle";
        state.error = GENERIC_ERROR;
        paint();
        return;
      }
      if (!open) return;
      if (!next || typeof next !== "object") {
        state.phase = "idle";
        state.error = GENERIC_ERROR;
        paint();
        return;
      }
      const found = next;
      session = found;
      state.url = typeof found.url === "string" ? found.url : null;
      deadline = Date.now() + pollTimeoutMs;
      paint();
      openLink();
      schedule();
    },
    cancel: () => {
      stopPolling();
      session = null;
      state.phase = "idle";
      state.url = null;
      paint();
    },
    refresh: async () => {
      try {
        await api.refresh();
        if (!open) return;
        state.error = null;
      } catch {
        if (!open) return;
        state.error = GENERIC_ERROR;
      }
      refreshState();
      paint();
    },
    unlink: () => confirmUnlink(),
  };
  const openLink = () => {
    if (validateSignInUrl(state.url))
      globalThis.open?.(state.url, "_blank", "noopener,noreferrer");
  };

  function wire(target) {
    const root =
      target && typeof target.find === "function" ? target[0] : target;
    currentRoot = root;
    if (!root || typeof root.querySelectorAll !== "function") return;
    for (const node of root.querySelectorAll("[data-ts-action]")) {
      const handler = actions[node.getAttribute("data-ts-action")];
      if (typeof handler === "function")
        node.addEventListener("click", handler);
    }
  }

  function askBinding(candidate) {
    new globalThis.Dialog({
      title: "TomeShare — Confirm membership binding",
      content: `<section class="ts-membership"><p>${escapeHtml(BIND_CONFIRM_TEXT)}</p></section>`,
      buttons: {
        approve: {
          label: "Approve binding",
          callback: async () => {
            let ok = true;
            try {
              await api.bind(candidate);
            } catch {
              ok = false;
            }
            if (!open) return;
            refreshState();
            state.error = ok ? null : GENERIC_ERROR;
            paint();
          },
        },
        decline: {
          label: "Decline",
          callback: async () => {
            try {
              await api.discard(candidate);
            } catch {
              /* the binding was never made; nothing to report */
            }
            if (!open) return;
            state.error = null;
            paint();
          },
        },
      },
    }).render(true);
  }

  function confirmUnlink() {
    const warning = state.canManage
      ? UNLINK_WARNING
      : `${UNLINK_WARNING} ${UNLINK_NON_ADMIN_WARNING}`;
    new globalThis.Dialog({
      title: "TomeShare — Unlink membership",
      content: `<section class="ts-membership"><p>${escapeHtml(warning)}</p></section>`,
      buttons: {
        unlink: {
          label: "Unlink",
          callback: async () => {
            try {
              await api.unlink({ local: !state.canManage });
              if (!open) return;
              state.error = null;
              refreshState();
            } catch {
              if (!open) return;
              state.error = GENERIC_ERROR;
            }
            paint();
          },
        },
        keep: { label: "Keep linked" },
      },
    }).render(true);
  }

  const config = {
    title: "TomeShare — Membership",
    content: "",
    buttons: { close: { label: "Close" } },
    render: wire,
    close: () => {
      open = false;
      stopPolling();
    },
  };
  dialog = new globalThis.Dialog(config);
  config.content = panelHtml();
  dialog.render(true);
  return dialog;
}
