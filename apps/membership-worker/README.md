# TomeShare membership Worker

This is the P28 Option B backend: a Cloudflare Worker plus one Durable Object
per table. Patreon credentials and refresh tokens stay server-side. A module
never stores a Patreon user ID, world name or Patreon token in world settings.

## Lifecycle

1. GM clicks **Link Patreon**. `/start` creates a 120-second pending flow and
   returns an authorization URL plus a separate poll secret.
2. Patreon redirects to `/callback?state=…&code=…`. The Worker exchanges the
   code, checks the configured campaign and eligible tiers, and stores an
   `active` or `expired` result.
3. The original GM browser polls `/poll` for at most 120 seconds. An active
   sign-in yields a management token and signed receipt exactly once. The GM
   must explicitly confirm the table binding before it is committed.
4. `/check` serves a cached result for one hour, then refreshes with the stored
   Patreon refresh token. Upstream failures produce `503` and preserve the last
   successful timestamp; the browser reader enforces a strictly seven-day grace.
5. `/unlink` removes the table binding when the management token is valid.
   An admin token deliberately cannot be discovered from another browser.

## Configuration

Create secrets with `wrangler secret put` (or the Cloudflare dashboard):

- `WORKER_ORIGIN` — exact Worker origin.
- `ALLOWED_ORIGINS` — comma-separated exact Foundry origins.
- `PATREON_CLIENT_ID`
- `PATREON_CLIENT_SECRET`
- `PATREON_CAMPAIGN_ID`
- `PATREON_TIER_IDS` — comma-separated eligible tier IDs.
- `WORKER_SIGNING_SECRET` — dedicated receipt-signing secret, not a Patreon
  credential.

Then deploy:

```sh
npx wrangler secret put WORKER_SIGNING_SECRET --config apps/membership-worker/wrangler.jsonc
npx wrangler deploy --config apps/membership-worker/wrangler.jsonc
```

Repeat for every required secret. Do not put any of these values in
`wrangler.jsonc` or commit them.

After deployment, set the Worker URL from the GM Membership dialog. P29 is
separate: it verifies clean installs, free/paid distribution, cancellation and
a real member activation before sales open.

## Data and privacy

Per table the Durable Object stores only the random public table ID, status,
single-use poll/admin secrets, a refresh token, the last signed receipt, and
timestamps. A pending OAuth state is consumed once. Tables inactive for thirty
days are deleted. There are no analytics, logs of tokens, Patreon user IDs, or
actor/world metadata.
