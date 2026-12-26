# Deployment and release guide

This is the operator path for P28 Option B. The repository currently has a
tested local implementation; it is not a sales release until the steps below
have been completed against a real Worker and Patreon campaign.

## 1. Build and verify distributions

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm exec tsc -p tsconfig.json --noEmit
pnpm exec eslint apps packages
pnpm exec prettier --check apps packages tests
pnpm exec vitest run
```

Then build the three supported modes:

```sh
pnpm --filter @tomeshare/foundry-module-app build
pnpm --filter @tomeshare/foundry-module-app build:free
pnpm --filter @tomeshare/foundry-module-app build:release
```

Output:

- `apps/foundry-module/dist/` — development build; Creator is unlocked.
- `apps/foundry-module/build/free/` — free distribution bundle (`src/main.js` entry).
- `apps/foundry-module/build/release/` — paid distribution bundle (`src/with-creator.js` entry).

The distribution bundles must use the production membership reader and must not
contain a development membership status. The build tests enforce this.

## 2. Configure and deploy the membership Worker

The Worker is `apps/membership-worker/`. Its runtime configuration is
committed, but all values below are secrets:

```text
WORKER_ORIGIN
ALLOWED_ORIGINS
PATREON_CLIENT_ID
PATREON_CLIENT_SECRET
PATREON_CAMPAIGN_ID
PATREON_TIER_IDS
WORKER_SIGNING_SECRET
```

Create each secret individually, for example:

```sh
npx wrangler secret put WORKER_ORIGIN \
  --config apps/membership-worker/wrangler.jsonc
```

Repeat the command for each name above. `ALLOWED_ORIGINS` is a
comma-separated list of exact Foundry origins. `PATREON_TIER_IDS` is a
comma-separated list of the tiers that should grant access.
`WORKER_SIGNING_SECRET` is not a Patreon credential and must be a separate
random secret.

Deploy and record the Worker URL:

```sh
npx wrangler deploy --config apps/membership-worker/wrangler.jsonc
```

Do not place values in `wrangler.jsonc` or commit them.

## 3. Connect a world

1. Enable the paid Foundry bundle in a test world.
2. Open **TomeShare settings → Membership** as the GM.
3. Enter the Worker URL and save it.
4. Select **Link Patreon**, complete the Patreon flow, and explicitly confirm
   the table shown by the dialog.
5. Verify the module reports a signed active receipt. The world ID is stored in
   a hidden world setting and the management token is browser-local only.

A player sees no membership dialog and no management controls. Membership grants
no compendium or document permissions.

## 4. Live acceptance

Record the exact results in `PROJECT_STATUS.md`:

- active tier grants the guided Creator;
- no membership and an expired membership leave manual creation, import,
  library, existing actors and gameplay available;
- another browser cannot manage a linked table without its local token;
- unlink removes access;
- cancel or expire the Patreon tier and refresh — access ends at the next
  Worker revalidation;
- block the Worker after a successful verification and confirm the reader uses
  a strictly seven-day grace period;
- verify a popup-blocked browser shows the clickable Patreon link;
- verify a player browser and a second GM browser behave correctly;
- verify a test membership is free of charge before opening public sales.

P29 owns packaging, upgrade/cancellation, public beta artifacts, install,
support and privacy documentation. Keep those acceptance records separate from
P28 so the authentication boundary remains reviewable on its own.
