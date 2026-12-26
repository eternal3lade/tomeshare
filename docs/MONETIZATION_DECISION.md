# Monetization decision point (gate for P28/P29 — decide before opening sales)

Status: **OPEN — do not build P28 until this is decided.** Last researched: 2026-12-25.

Plan of record: free core in the Foundry module directory (no agreement, no fees, no waiting — ship anytime); guided character wizard ($3/month, one membership per table) behind an entitlement check. Whatever backend is chosen, the module calls one internal `isEntitled(user)` function; every option below is an adapter. This is load-bearing: it makes the choice reversible.

## The options

### A. Foundry Premium Content System (external classic path, not the new Marketplace)
Native Patreon integration with **per-tier access control** (Publisher Handbook: users link their Patreon account; creator selects which tiers unlock each package). Enforced at install time via account-bound content keys; module sets `{"protected": true}`, manifest on r2.foundryvtt.com. Billed quarterly on keys activated + Patreon subscription usage; **nothing owed during onboarding/development**; fee schedule not public.
- Open questions to Matt (email sent 2026-12, awaiting reply): fee amounts; lapsed-subscription behavior for installed copies (docs imply activated keys persist — verify); offline behavior.
- **Must confirm Matt's reply is about the classic Premium Content system, not the new Foundry Marketplace** — the Marketplace (Feb 2025) takes 30% + a $50/quarter minimum, which is a loss-maker below ~$170/quarter (precedent: Dunderdagar left over exactly this).

### B. Self-hosted Patreon OAuth ("Plutonium pattern") — no Foundry dependency
Verified from the installed Plutonium bundle (`js/Bundle.js`, TheGiddyLimit/plutonium-next): module opens `patreon.com/oauth2/authorize` (`scope=identity identity.memberships`, redirect to creator's own server) → creator server exchanges the code (client_secret stays server-side), checks `currently_entitled_tiers` → client polls `?state=<nonce>` for `{isPatron, patreonUserId}` with a 2-minute timeout → result cached in world settings. Multiplayer: the GM gets a chat Yes/No button to bind the authenticated patron identity to the world — players need no subscription. No keys issued; identity is the key; lapsed tiers self-revoke at next revalidation.
- Infra: **no always-on server** — one Cloudflare Worker (~150 lines: redirect handler, poll endpoint, 24h-cached check endpoint, CORS). Free tier (verified 2026-12): 100k req/day, 100k KV reads/day, **1,000 KV writes/day ≈ 1,000 new logins/day** before any cost.
- Must-adds: offline grace in the module (e.g. keep working if last-verified < 7 days; a bad deploy must never block play — matches P28's "never interrupt play or invalidate actors"); module setting for the server URL (self-hostable, like Plutonium's "Master of Ceremonies Server URL").

### C. One-time activation keys sold via DriveThruRPG or Gumroad/Itch
Foundry's classic path issues an OBS authorization key; DTRPG auto-issues content keys at checkout (Foundry handles in-VTT activation). Or sell keys from the Premium Content key generator via Itch/Gumroad with zero integration. Removes subscription machinery entirely (no renewals/revocation), but abandons the $3/month model — only take this if the plan of record changes to one-time pricing. Key leakage is the known weakness (bearer instruments).

## Rejected / parked
- New Foundry Marketplace: $50/qtr minimum + 30%; revisit only past ~$200/quarter.
- Fully self-managed licensing *server* (DB, webhooks, accounts): unnecessary for a per-table check; B covers it with a stateless Worker.

## Decision triggers
1. Matt replies → compare A's real fees vs B's $0 + one-time build cost. A wins if fees are trivial and lapsed/offline semantics match P27's state list; otherwise B.
2. No reply ~5 business days after the 2026-12 email → bump once; proceed building B's adapter behind `isEntitled` regardless (it is needed for A's fallback path anyway, so this is not wasted work).
3. If Patreon setup steps 1–4 (already complete) plus B are green, P28 can ship without Foundry at all; A stays a later swap, not a blocker for public beta.

## Source anchors
Publisher Handbook: foundryvtt.com/article/publisher-handbook/ · External premium mechanics: /article/premium-content-external/ · Content key FAQ: /article/faq-content-keys/ · Marketplace exit case: dunderdagar.substack.com/p/dunderdagar-is-leaving-the-foundry · Plutonium flow: installed module, `js/Bundle.js` (obfuscated) · Cloudflare limits: developers.cloudflare.com/workers/platform/limits/
