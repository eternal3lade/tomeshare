// Patreon v2 membership provider for the membership worker.
//
// Official endpoints (verified against https://docs.patreon.com, Dec 2026):
//   Authorize:   GET  https://www.patreon.com/oauth2/authorize
//   Token:       POST https://www.patreon.com/api/oauth2/token
//                (application/x-www-form-urlencoded)
//   Identity:    GET  https://www.patreon.com/api/oauth2/v2/identity
//                (all API requests use the www.patreon.com hostname)
//
// Gating follows Patreon's own guidance: check the Member resource's
// `patron_status` and `currently_entitled_tiers` for the configured campaign.

const PATREON_HOST = "https://www.patreon.com";
const AUTHORIZE_ENDPOINT = `${PATREON_HOST}/oauth2/authorize`;
const TOKEN_ENDPOINT = `${PATREON_HOST}/api/oauth2/token`;
const IDENTITY_ENDPOINT = `${PATREON_HOST}/api/oauth2/v2/identity`;

const REQUEST_TIMEOUT_MS = 10_000;
const ACTIVE_PATRON_STATUS = "active_patron";

/** Error for transient/upstream failures and malformed upstream data. */
class PatreonProviderError extends Error {
  constructor(message) {
    super(message);
    this.name = "PatreonProviderError";
  }
}

function requireEnv(env, name) {
  const value = env && env[name];
  if (typeof value !== "string" || value.trim() === "") {
    throw new PatreonProviderError(`patreon: missing configuration ${name}`);
  }
  return value.trim();
}

function readConfig(env) {
  const tierIds = requireEnv(env, "PATREON_TIER_IDS")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id !== "");
  if (tierIds.length === 0) {
    throw new PatreonProviderError(
      "patreon: PATREON_TIER_IDS contains no tier ids",
    );
  }
  return {
    clientId: requireEnv(env, "PATREON_CLIENT_ID"),
    clientSecret: requireEnv(env, "PATREON_CLIENT_SECRET"),
    campaignId: requireEnv(env, "PATREON_CAMPAIGN_ID"),
    tierIds: new Set(tierIds),
    redirectUri: `${requireEnv(env, "WORKER_ORIGIN").replace(/\/+$/, "")}/callback`,
  };
}

/**
 * Build the Patreon OAuth2 authorization URL for the login redirect.
 * @param {Record<string, string>} env
 * @param {string} state CSRF/state value, echoed back on the redirect.
 * @returns {string}
 */
export function authorizeURL(env, state) {
  const config = readConfig(env);
  if (typeof state !== "string" || state === "") {
    throw new PatreonProviderError("patreon: state is required");
  }
  const url = new URL(AUTHORIZE_ENDPOINT);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", config.redirectUri);
  url.searchParams.set("scope", "identity identity.memberships");
  url.searchParams.set("state", state);
  return url.toString();
}

async function fetchWithTimeout(url, init) {
  try {
    return await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    // Network failure, DNS failure, or timeout — always retryable upstream.
    throw new PatreonProviderError("patreon: upstream request failed");
  }
}

async function safeJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/**
 * Exchange an auth code or refresh token for tokens, then check the user's
 * membership of the configured campaign against the entitled tiers.
 *
 * @param {Record<string, string>} env
 * @param {{ code?: string, refresh_token?: string }} grant
 * @returns {Promise<{ status: "active" | "expired", refresh_token?: string }>}
 *   `expired` without `refresh_token` only on a definitive invalid_grant.
 * @throws {PatreonProviderError} on transient/upstream failures or invalid data.
 */
export async function verifyPatreon(env, grant) {
  const config = readConfig(env);
  const code = typeof grant?.code === "string" ? grant.code.trim() : "";
  const refreshToken =
    typeof grant?.refresh_token === "string" ? grant.refresh_token.trim() : "";
  if (!code && !refreshToken) {
    throw new PatreonProviderError(
      "patreon: grant requires code or refresh_token",
    );
  }

  const diagnose = (reason) =>
    code && Number(env.P28_UNTIL) > Date.now() ? { reason } : {};
  const tokens = await exchangeTokens(config, { code, refreshToken });

  if (tokens.invalidGrant) {
    // Definitive: the credential is revoked, expired or already used.
    return { status: "expired", ...diagnose("INVALID_GRANT") };
  }

  const membership = await fetchMembership(config, tokens.accessToken);
  const expired = (reason) => ({
    status: "expired",
    refresh_token: tokens.refreshToken,
    ...diagnose(reason),
  });
  if (membership.reason) return expired(membership.reason);
  const active = membership.patronStatus === ACTIVE_PATRON_STATUS;
  if (!membership.entitledTiers.some((id) => config.tierIds.has(id))) {
    const mismatch = membership.entitledTiers.length
      ? "TIER_MISMATCH"
      : "NO_TIERS";
    return expired(active ? mismatch : `NOT_ACTIVE_${mismatch}`);
  }
  return active
    ? { status: "active", refresh_token: tokens.refreshToken }
    : expired("NOT_ACTIVE");
}

async function exchangeTokens(config, { code, refreshToken }) {
  const form = new URLSearchParams();
  if (code) {
    form.set("grant_type", "authorization_code");
    form.set("code", code);
    form.set("redirect_uri", config.redirectUri);
  } else {
    form.set("grant_type", "refresh_token");
    form.set("refresh_token", refreshToken);
  }
  form.set("client_id", config.clientId);
  form.set("client_secret", config.clientSecret);

  const response = await fetchWithTimeout(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });

  const body = await safeJson(response);

  if (!response.ok) {
    if (
      response.status === 400 &&
      body !== null &&
      typeof body === "object" &&
      body.error === "invalid_grant"
    ) {
      return { invalidGrant: true };
    }
    throw new PatreonProviderError("patreon: token exchange failed");
  }

  if (
    body === null ||
    typeof body !== "object" ||
    typeof body.access_token !== "string" ||
    body.access_token === ""
  ) {
    throw new PatreonProviderError(
      "patreon: token exchange returned invalid data",
    );
  }

  const rotated =
    typeof body.refresh_token === "string" && body.refresh_token !== ""
      ? body.refresh_token
      : refreshToken;
  return { accessToken: body.access_token, refreshToken: rotated };
}

async function fetchMembership(config, accessToken) {
  const url = new URL(IDENTITY_ENDPOINT);
  url.searchParams.set(
    "include",
    "memberships,memberships.campaign,memberships.currently_entitled_tiers",
  );
  url.searchParams.set("fields[member]", "patron_status");

  const response = await fetchWithTimeout(url.toString(), {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      // The access token we just received was rejected outright — treat the
      // grant as dead rather than retryable, but keep the refresh token so
      // the caller can try again later per its own policy.
      return { reason: "IDENTITY_DENIED" };
    }
    throw new PatreonProviderError("patreon: identity request failed");
  }

  const body = await safeJson(response);
  const user = body?.data;
  if (
    body === null ||
    typeof body !== "object" ||
    user === null ||
    typeof user !== "object" ||
    user.type !== "user"
  ) {
    throw new PatreonProviderError("patreon: identity returned invalid data");
  }

  const membershipRefs = user.relationships?.memberships?.data;
  if (!Array.isArray(membershipRefs)) {
    throw new PatreonProviderError("patreon: identity returned invalid data");
  }
  if (membershipRefs.length === 0) {
    return { reason: "NO_MEMBERSHIPS" };
  }

  const included = Array.isArray(body.included) ? body.included : [];
  const byKey = new Map();
  for (const resource of included) {
    if (
      resource !== null &&
      typeof resource === "object" &&
      typeof resource.type === "string" &&
      typeof resource.id === "string"
    ) {
      byKey.set(`${resource.type}:${resource.id}`, resource);
    }
  }

  for (const ref of membershipRefs) {
    if (ref?.type !== "member" || typeof ref.id !== "string") {
      throw new PatreonProviderError("patreon: identity returned invalid data");
    }
    const member = byKey.get(`member:${ref.id}`);
    if (member === undefined) {
      throw new PatreonProviderError("patreon: identity returned invalid data");
    }
    const campaignRef = member.relationships?.campaign?.data;
    if (
      campaignRef === null ||
      typeof campaignRef !== "object" ||
      typeof campaignRef.id !== "string"
    ) {
      throw new PatreonProviderError("patreon: identity returned invalid data");
    }
    if (campaignRef.id !== config.campaignId) {
      continue;
    }
    const tierRefs = member.relationships?.currently_entitled_tiers?.data;
    if (!Array.isArray(tierRefs)) {
      throw new PatreonProviderError("patreon: identity returned invalid data");
    }
    const entitledTiers = tierRefs.map((tier) => {
      if (
        tier === null ||
        typeof tier !== "object" ||
        typeof tier.id !== "string"
      ) {
        throw new PatreonProviderError(
          "patreon: identity returned invalid data",
        );
      }
      return tier.id;
    });
    return {
      patronStatus: member.attributes?.patron_status ?? null,
      entitledTiers,
    };
  }

  // No membership on the configured campaign.
  return { reason: "NO_CAMPAIGN_MATCH" };
}
