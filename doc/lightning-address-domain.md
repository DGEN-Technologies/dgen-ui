# Lightning addresses on dgentech.io

Goal: users get `name@dgentech.io` instead of `name@breez.tips`.

## How it works

1. A payer's wallet asks `https://dgentech.io/.well-known/lnurlp/name`.
2. `dgentech.io` (bare domain) points to the live wallet site on Netlify. The
   root `_redirects` file sends the three LNURL paths to dgen-server
   (`/ln-proxy/...`) and every other path to `https://www.dgentech.io` (the
   company website), so the website is unchanged for visitors.
3. dgen-server (`routes/lnproxy.ts`) forwards to Breez's LNURL server with
   `Host: dgentech.io`, Breez's shared secret, and only the visitor IP.
4. The wallet registers addresses on `VITE_LNURL_DOMAIN`. Existing users'
   `@breez.tips` addresses move to `@dgentech.io` (same username) the next
   time they open the wallet. If a move fails, the old address keeps working.

## Switch-on checklist (in this order)

1. Email contact@breez.technology: domain `dgentech.io`, the Breez API key in
   use, and say we use the reverse proxy option. Ask for the shared secret,
   and whether existing `@breez.tips` addresses keep working after users
   re-register on `dgentech.io`.
2. Railway, dgen-server, staging: set `LNURL_PUBLIC_DOMAIN=dgentech.io` and
   `BREEZ_LNURL_PROXY_SECRET=<secret from Breez>`.
3. Netlify, live wallet site: add `dgentech.io` as a domain alias.
4. IONOS DNS for `dgentech.io`: change the bare-domain A record (`@`) from
   Webflow (198.202.211.1) to Netlify `75.2.60.5`. Leave `www` (Webflow) as is.
5. Check: `https://dgentech.io/` redirects to `https://www.dgentech.io/`, and
   `https://dgentech.io/.well-known/lnurlp/<a test user>` returns JSON with
   `"tag":"payRequest"`.
6. Netlify, live wallet site: set `VITE_LNURL_DOMAIN=dgentech.io`, redeploy.
7. Test: pay a small amount to `<test user>@dgentech.io` from another wallet.

Robot test: `tests/e2e/public.spec.ts` checks step 5 once
`E2E_LNURL_DOMAIN_LIVE=1` is set.
