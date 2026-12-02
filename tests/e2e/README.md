# DGEN Wallet test robot

Clicks through every DGEN Wallet feature in a real browser, on GitHub's servers.

- **When:** every pull request, every Tuesday and Friday (10:17 Perth), or by hand
  (GitHub, Actions tab, "Wallet test robot", Run workflow).
- **Dev site, full test:** registers throwaway accounts, logs in and out, creates
  invoices and addresses, reads an invoice on the send screen (stops before paying),
  checks history, settings, 2FA, PIN, recovery phrase and wallet import.
- **Live site, read-only:** home, register and sign-in pages, links and security headers.
- **Tiny real payments:** two funded test wallets pay each other $0.01 and back on
  scheduled or manual runs of the dev site (never on pull requests or previews).
  Skipped if the secrets below are missing. Keep only a few dollars in them.
- **When something breaks:** a GitHub issue is opened (or updated) and assigned to
  `dgentech`, which emails the account. The issue history is the robot's memory.
- **ORBIT_SENTRY (auto-fix):** if the `ORBIT_SENTRY_KEY` secret is set and the run
  was started by someone with write access, ORBIT_SENTRY reads the failure history
  (only text written by the robot or by people with write access), works out a fix
  with a read-only token, and a separate step opens it as a **draft** pull request
  into `dev`. It cannot push to `dev` or `main`, cannot edit workflows, lockfiles or
  wallet storage code, and nothing goes live until a person reviews and merges it.

## Secrets

Set these in GitHub, Settings, Secrets and variables, Actions. Never commit the values.

| Secret                       | What it is                                          |
| ---------------------------- | --------------------------------------------------- |
| `E2E_TEST_WALLET_A_USERNAME` | Username of payment test account A on the dev site  |
| `E2E_TEST_WALLET_A_PASSWORD` | Password of test account A                          |
| `E2E_TEST_WALLET_A_MNEMONIC` | 12 word recovery phrase of test wallet A            |
| `E2E_TEST_WALLET_B_USERNAME` | Username of payment test account B on the dev site  |
| `E2E_TEST_WALLET_B_PASSWORD` | Password of test account B                          |
| `E2E_TEST_WALLET_B_MNEMONIC` | 12 word recovery phrase of test wallet B            |
| `ORBIT_SENTRY_KEY`           | Optional. API key for the ORBIT_SENTRY auto-fix job |

## Recordings and reports

Run artifacts in this repo are public. Runs that use the payment wallets record no
trace, video or screenshot and upload no report. Other runs use throwaway accounts
only; their reports are kept for 5 days. The recovery phrase test never records.

Run locally: `cd tests/e2e && bun install --frozen-lockfile && bunx playwright install chromium && bunx playwright test`
