import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  verifyPatreon,
  authorizeURL,
} from "../apps/membership-worker/patreon.js";

const ENV = {
  PATREON_CLIENT_ID: "client-id",
  PATREON_CLIENT_SECRET: "client-secret",
  PATREON_CAMPAIGN_ID: "campaign-1",
  PATREON_TIER_IDS: "tier-1, tier-2",
  WORKER_ORIGIN: "https://worker.example.com",
} as Record<string, string>;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function tokenBody(overrides: Record<string, unknown> = {}) {
  return {
    access_token: "access-token",
    refresh_token: "rotated-refresh",
    expires_in: 2592000,
    token_type: "Bearer",
    scope: "identity identity.memberships",
    ...overrides,
  };
}

function memberResource(
  opts: {
    campaignId?: string;
    tierIds?: string[];
    patronStatus?: string | null;
  } = {},
) {
  const campaignId = opts.campaignId ?? "campaign-1";
  const tierIds = opts.tierIds ?? ["tier-1"];
  const included = [
    {
      type: "campaign",
      id: campaignId,
      attributes: { name: "TomeShare" },
    },
    ...tierIds.map((id) => ({ type: "tier", id, attributes: {} })),
  ];
  return {
    body: {
      data: {
        type: "user",
        id: "user-99",
        attributes: { full_name: "Patron" },
        relationships: {
          memberships: {
            data: [{ type: "member", id: "member-1" }],
          },
        },
      },
      included: [
        {
          type: "member",
          id: "member-1",
          attributes: {
            patron_status:
              "patronStatus" in opts ? opts.patronStatus : "active_patron",
          },
          relationships: {
            campaign: { data: { type: "campaign", id: campaignId } },
            currently_entitled_tiers: {
              data: tierIds.map((id) => ({ type: "tier", id })),
            },
          },
        },
        ...included,
      ],
    },
  };
}

type FetchCall = { url: string; init?: RequestInit };

function mockFetch(...responses: Array<Response | (() => Response)>) {
  const calls: FetchCall[] = [];
  let i = 0;
  const impl = vi.fn(
    async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      const next = responses[Math.min(i, responses.length - 1)];
      i += 1;
      return typeof next === "function" ? next() : next;
    },
  );
  vi.stubGlobal("fetch", impl);
  return { calls, impl };
}

describe("authorizeURL", () => {
  it("builds the official Patreon authorize URL with callback and state", () => {
    const url = new URL(authorizeURL(ENV, "state/xyz 123"));
    expect(url.origin + url.pathname).toBe(
      "https://www.patreon.com/oauth2/authorize",
    );
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("client_id")).toBe("client-id");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://worker.example.com/callback",
    );
    expect(url.searchParams.get("state")).toBe("state/xyz 123");
    expect(url.searchParams.get("scope")).toContain("identity.memberships");
  });

  it("is HTTPS", () => {
    expect(authorizeURL(ENV, "s").startsWith("https://")).toBe(true);
  });
});

describe("verifyPatreon", () => {
  it("distinguishes denied grants and tier checks without returning identity data", async () => {
    const empty = memberResource().body;
    empty.data.relationships.memberships.data = [];
    for (const [response, reason] of [
      [jsonResponse({}, 403), "IDENTITY_DENIED"],
      [jsonResponse(empty), "NO_MEMBERSHIPS"],
      [
        jsonResponse(memberResource({ campaignId: "other" }).body),
        "NO_CAMPAIGN_MATCH",
      ],
      [jsonResponse(memberResource({ tierIds: [] }).body), "NO_TIERS"],
      [
        jsonResponse(memberResource({ tierIds: ["other"] }).body),
        "TIER_MISMATCH",
      ],
      [jsonResponse(memberResource({ patronStatus: null }).body), "NOT_ACTIVE"],
      [
        jsonResponse(memberResource({ patronStatus: null, tierIds: [] }).body),
        "NOT_ACTIVE_NO_TIERS",
      ],
    ] as const) {
      mockFetch(jsonResponse(tokenBody()), response);
      expect(
        await verifyPatreon(
          { ...ENV, P28_UNTIL: String(Date.now() + 60000) },
          { code: "test" },
        ),
      ).toEqual({
        status: "expired",
        refresh_token: "rotated-refresh",
        reason,
      });
    }
    mockFetch(jsonResponse({ error: "invalid_grant" }, 400));
    expect(
      await verifyPatreon(
        { ...ENV, P28_UNTIL: String(Date.now() + 60000) },
        { code: "test" },
      ),
    ).toEqual({ status: "expired", reason: "INVALID_GRANT" });
  });
  beforeEach(() => {
    vi.unstubAllGlobals();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("exchanges an auth code and returns active with a rotated refresh token", async () => {
    const { calls } = mockFetch(
      jsonResponse(tokenBody()),
      jsonResponse(memberResource().body),
    );

    const result = await verifyPatreon(ENV, { code: "auth-code" });

    expect(result).toMatchObject({
      status: "active",
      refresh_token: "rotated-refresh",
    });
    expect(calls[0].url).toBe("https://www.patreon.com/api/oauth2/token");
    expect(calls[0].init?.method).toBe("POST");
    expect(calls[0].init?.headers).toMatchObject({
      "Content-Type": "application/x-www-form-urlencoded",
    });
    const tokenForm = new URLSearchParams(String(calls[0].init?.body));
    expect(tokenForm.get("grant_type")).toBe("authorization_code");
    expect(tokenForm.get("code")).toBe("auth-code");
    expect(tokenForm.get("client_id")).toBe("client-id");
    expect(tokenForm.get("client_secret")).toBe("client-secret");
    expect(tokenForm.get("redirect_uri")).toBe(
      "https://worker.example.com/callback",
    );

    const identityUrl = new URL(calls[1].url);
    expect(identityUrl.origin + identityUrl.pathname).toBe(
      "https://www.patreon.com/api/oauth2/v2/identity",
    );
    expect(identityUrl.searchParams.get("include")).toContain(
      "memberships.currently_entitled_tiers",
    );
    expect(identityUrl.searchParams.get("include")).toContain(
      "memberships.campaign",
    );
    expect(identityUrl.searchParams.get("fields[member]")).toContain(
      "patron_status",
    );
    expect(calls[1].init?.headers).toMatchObject({
      Authorization: "Bearer access-token",
    });
  });

  it("exchanges a refresh_token with grant_type=refresh_token", async () => {
    const { calls } = mockFetch(
      jsonResponse(tokenBody({ refresh_token: "rotated-2" })),
      jsonResponse(memberResource().body),
    );

    const result = await verifyPatreon(ENV, {
      refresh_token: "old-refresh",
    });

    expect(result.status).toBe("active");
    expect(result.refresh_token).toBe("rotated-2");
    const tokenForm = new URLSearchParams(String(calls[0].init?.body));
    expect(tokenForm.get("grant_type")).toBe("refresh_token");
    expect(tokenForm.get("refresh_token")).toBe("old-refresh");
    expect(tokenForm.get("code")).toBeNull();
  });

  it("returns expired with no refresh_token on definitive invalid_grant", async () => {
    const { calls } = mockFetch(
      jsonResponse(
        { error: "invalid_grant", error_description: "Bad code" },
        400,
      ),
    );

    const result = await verifyPatreon(ENV, {
      refresh_token: "expired-refresh",
    });

    expect(result).toEqual({ status: "expired" });
    expect(result).not.toHaveProperty("refresh_token");
    expect(calls.length).toBe(1);
  });

  it("returns expired (with refresh token) when member is on another campaign", async () => {
    mockFetch(
      jsonResponse(tokenBody()),
      jsonResponse(memberResource({ campaignId: "other-campaign" }).body),
    );

    const result = await verifyPatreon(ENV, { refresh_token: "rt" });
    expect(result.status).toBe("expired");
    expect(result.refresh_token).toBe("rotated-refresh");
  });

  it("returns expired when entitled tiers do not include an allowed tier", async () => {
    mockFetch(
      jsonResponse(tokenBody()),
      jsonResponse(memberResource({ tierIds: ["tier-free"] }).body),
    );

    const result = await verifyPatreon(ENV, { refresh_token: "rt" });
    expect(result.status).toBe("expired");
  });

  it("returns expired when patron_status is not active", async () => {
    for (const status of ["former_patron", "patron_cancelled", null]) {
      mockFetch(
        jsonResponse(tokenBody()),
        jsonResponse(memberResource({ patronStatus: status }).body),
      );
      const result = await verifyPatreon(ENV, { refresh_token: "rt" });
      expect(result.status).toBe("expired");
    }
  });

  it("returns expired when the user has no memberships", async () => {
    mockFetch(
      jsonResponse(tokenBody()),
      jsonResponse({
        data: {
          type: "user",
          id: "user-1",
          attributes: {},
          relationships: { memberships: { data: [] } },
        },
        included: [],
      }),
    );

    const result = await verifyPatreon(ENV, { refresh_token: "rt" });
    expect(result.status).toBe("expired");
    expect(result.refresh_token).toBe("rotated-refresh");
  });

  it("throws a sanitized error on transient upstream failures", async () => {
    const secret = "super-secret-upstream-detail";
    const { calls } = mockFetch(
      new Response(secret, { status: 500 }),
      jsonResponse(tokenBody()),
      new Response("rate limited", { status: 503 }),
    );

    await expect(verifyPatreon(ENV, { code: "c" })).rejects.toThrow();
    try {
      await verifyPatreon(ENV, { code: "c" });
    } catch (e) {
      expect(String(e)).not.toContain(secret);
      expect(String(e)).not.toContain("access-token");
    }
    void calls;
  });

  it("throws on network failure and is distinguishable from expired", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );
    await expect(verifyPatreon(ENV, { code: "c" })).rejects.toThrow();
  });

  it("throws on invalid data from the token endpoint", async () => {
    mockFetch(jsonResponse({ nonsense: true }));
    await expect(verifyPatreon(ENV, { code: "c" })).rejects.toThrow();
  });

  it("throws on invalid data from the identity endpoint", async () => {
    mockFetch(
      jsonResponse(tokenBody()),
      jsonResponse({ data: "not-an-object" }),
    );
    await expect(verifyPatreon(ENV, { code: "c" })).rejects.toThrow();
  });

  it("throws when required env is missing", async () => {
    const bad = { ...ENV };
    delete bad.PATREON_CLIENT_SECRET;
    await expect(verifyPatreon(bad, { code: "c" })).rejects.toThrow();
    expect(() => authorizeURL(bad, "s")).toThrow();
  });

  it("throws when neither code nor refresh_token is provided", async () => {
    await expect(verifyPatreon(ENV, {})).rejects.toThrow();
  });
});
