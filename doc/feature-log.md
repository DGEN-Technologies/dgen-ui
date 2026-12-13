# DGEN Wallet feature log and test checklist

Rule: every new feature is added here and to the test robot (tests/e2e), and
every change is followed by a full regression run (all robot tests, unit tests,
type check, build) before it is released. A feature is not done until its
robot test passes on the preview and on dev.

## How to run every check

- Unit tests, type check, build: `bun run test && bun run typecheck:rails && bun run build`
- Robot (real browser): runs by itself on every pull request, Tuesday and
  Friday; by hand: Actions > Wallet test robot > Run workflow.
- Security checks: run by themselves on every pull request, push and Monday.
- Backend: in dgen-server, `bun test`.

## Features

| Feature                                                                     | Added      | Where                                                              | Robot tests                                                                                   |
| --------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| Native Swap screen (replaces the embedded widget)                           | 2026-12-13 | src/routes/(app)/swap, src/lib/swap.ts, dgen-server routes/swap.ts | wallet.spec.ts "swap: native screen loads coins"                                              |
| Send to DGEN Card (BTC to USDC on Solana, card address saved per device)    | 2026-12-13 | same                                                               | wallet.spec.ts "swap: Send to DGEN Card quotes..."                                            |
| Private Send (pay anyone in any coin, private route where offered)          | 2026-12-13 | same                                                               | wallet.spec.ts "swap: Private Send uses a private route"                                      |
| Swap any coin into this wallet, and any coin to any coin                    | 2026-12-13 | same                                                               | wallet.spec.ts "swap: coin into BTC asks for a refund address"                                |
| Lightning addresses on dgentech.io (auto move from breez.tips)              | 2026-12-13 | src/lib/rails/spark.ts, \_redirects, dgen-server routes/lnproxy.ts | public.spec.ts "dgentech.io: website redirect and Lightning address lookup" (after switch-on) |
| Anti-phishing code and official address check                               | 2026-12-13 | src/lib/security/antiPhishing.ts, components/security              | public.spec.ts "anti-phishing"                                                                |
| Security headers on every page, wallet hidden from search engines           | 2026-12-13 | src/hooks.server.ts, static/robots.txt                             | public.spec.ts "pages carry the security headers"                                             |
| Automated security checks (audit, secret scan, CodeQL, ORBIT_SENTRY review) | 2026-12-13 | .github/workflows/security.yml (both repos)                        | runs itself                                                                                   |
| Easy secret rotation                                                        | 2026-12-13 | dgen-server lib/security/secrets.ts, doc/secret-rotation.md        | dgen-server secrets.test.ts                                                                   |

## Not covered by the robot yet (check by hand after release)

- A real swap end to end (needs the swap provider to enable exchange creation
  on the API key, then a small real amount).
- A real payment to name@dgentech.io (after the switch-on checklist in
  doc/lightning-address-domain.md).

## Swap provider features available but not built (waiting on a decision)

- Partner fee: add a DGEN markup (0 to 10%) to each swap, paid out in BTC.
- Fixed receive amount ("reverse" swaps): the user types how much should
  arrive (for example exactly 50 USDC on the DGEN Card).
- Email status updates from the provider for each swap.
- Swap history for the whole DGEN account (all users' swaps) for an admin
  report.
- Hide exchange partners that do not serve the user's country.
- Higher request limits (ask the provider).
