# Monetization decision — Option B

Selected December 26, 2026: Patreon handles billing; our Cloudflare Worker verifies table membership. Foundry Premium Content and a fee reply are not dependencies. P27 is UI only. No live sales before P28 and P29 acceptance.

Plan of record: free core in the Foundry module directory (no agreement, no fees, no waiting — ship anytime); guided character wizard ($3/month, one membership per table) behind an entitlement check. Whatever backend is chosen, the module calls one internal `isEntitled(user)` function; every option below is an adapter. This is load-bearing: it makes the choice reversible.

## The options

### A. Foundry Premium Content System (external classic path, not the new Marketplace)

Native Patreon integration with **per-tier access control** (Publisher Handbook: users link their Patreon account; creator selects which tiers unlock each package). Enforced at install time via account-bound content keys; module sets `{"protected": true}`, manifest on r2.foundryvtt.com. Billed quarterly on keys activated + Patreon subscription usage; **nothing owed during onboarding/development**; fee schedule not public.

- Open questions to Matt (email sent 2026-12, awaiting reply): fee amounts; lapsed-subscription behavior for installed copies (docs imply activated keys persist — verify); offline behavior.
- **Must confirm Matt's reply is about the classic Premium Content system, not the new Foundry Marketplace** — the Marketplace (Feb 2025) takes 30% + a $50/quarter minimum, which is a loss-maker below ~$170/quarter (precedent: Dunderdagar left over exactly this).

### B. Self-hosted Patreon OAuth ("Plutonium pattern") — no Foundry dependency

Verified from the installed Plutonium bundle (`js/Bundle.js`, TheGiddyLimit/plutonium-next): module opens `patreon.com/oauth2/authorize` (`scope=identity identity.memberships`, redirect to creator's own server) → creator server exchanges the code (client_secret stays server-side), checks `currently_entitled_tiers` → client polls `?state=<nonce>` for `{isPatron, patreonUserId}` with a 2-minute timeout → result cached in world settings. Multiplayer: the GM gets a chat Yes/No button to bind the authenticated patron identity to the world — players need no subscription. No keys issued; identity is the key; lapsed tiers self-revoke at next revalidation.

- Infra: **no always-on server** — one Cloudflare Worker (~150 lines: redirect handler, poll endpoint, 24h-cached check endpoint, CORS). Free tier (verified 2026-12): 100k req/day, 100k KV reads/day, **1,000 KV writes/day, not a login quota** before any cost.
- Must-adds: offline grace in the module (e.g. keep working if last-verified < 7 days; a bad deploy must never block play — matches P28's "never interrupt play or invalidate actors"); module setting for the server URL (self-hostable, like Plutonium's "Master of Ceremonies Server URL").

### C. One-time activation keys sold via DriveThruRPG or Gumroad/Itch

Foundry's classic path issues an OBS authorization key; DTRPG auto-issues content keys at checkout (Foundry handles in-VTT activation). Or sell keys from the Premium Content key generator via Itch/Gumroad with zero integration. Removes subscription machinery entirely (no renewals/revocation), but abandons the $3/month model — only take this if the plan of record changes to one-time pricing. Key leakage is the known weakness (bearer instruments).

## Rejected / parked

- New Foundry Marketplace: $50/qtr minimum + 30%; revisit only past ~$200/quarter.
- Fully self-managed licensing _server_ (DB, webhooks, accounts): unnecessary for a per-table check; B covers it with a stateless Worker.

## P28 acceptance

- Replace the private development reader before distribution. Never accept a development status from storage or the Worker. Keep OAuth secrets and tokens server-side; bind short-lived, single-use sign-in requests to the initiating client. Verify campaign and eligible tier server-side. Document CORS, privacy, rate limits and unlinking.
- GM approves world binding. Players inherit access without their own accounts or new document permissions. No book or actor uploads. Provide opt-in sign-in, status, bounded polling, refresh and unlink in Membership.
- Only transport outages after verified membership allow offline use for strictly less than seven days. Never refresh the timestamp on failure. Confirmed expiry or unlink cancels grace immediately for new launches. Do not interrupt an open session.
- Budget for Patreon platform fees as well as processing and payout fees; check the actual creator plan. Measure writes per login and refresh before projecting Cloudflare costs. See support.patreon.com/hc/en-us/articles/11111747095181 and developers.cloudflare.com/kv/platform/limits/.

## Implementation status (December 26, 2026)

The repository implements the Option B boundary: Cloudflare Worker plus Durable Object, server-side Patreon secrets and identity-tier checks, one-time signed sign-in state, explicit GM binding confirmation, separate browser admin credentials, hidden world table ID, bounded polling, refresh, unlink and strictly less than seven days offline after a successful verification. Confirmed expiry or unlink ends grace immediately. Distribution builds use the production reader only. These claims are supported by local unit/integration tests, not by live deployment. Before sales, deploy the Worker with the secrets documented in `PROJECT_STATUS.md`, connect a real Patreon campaign, complete a live GM/player/renewal/expiry/offline test, and keep P29 packaging acceptance separate.

## Source anchors

Publisher Handbook: foundryvtt.com/article/publisher-handbook/ · External premium mechanics: /article/premium-content-external/ · Content key FAQ: /article/faq-content-keys/ · Marketplace exit case: dunderdagar.substack.com/p/dunderdagar-is-leaving-the-foundry · Plutonium flow: installed module, `js/Bundle.js` (obfuscated) · Cloudflare limits: developers.cloudflare.com/workers/platform/limits/
