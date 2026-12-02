# Wallet key storage (security review finding H1)

## How it works now: server-assisted unlock with a required PIN

- Every account must have a 6-digit PIN. Accounts without one are asked to
  set it the next time the wallet opens. Nothing else changes for them.
- When the wallet opens, the user enters the PIN. The app sends it to
  `POST /wallet/unlock` on dgen-server, which checks it and returns a random
  32-byte secret for that account. The secret is kept in memory for this page
  session only (never in storage, cookies or logs).
- The recovery phrase is encrypted with AES-GCM in IndexedDB (`dgen_secure`,
  record `walletMnemonicV2_<userId>`). The AES key is derived (PBKDF2, with
  the per-user random salt stored on the device) from that server secret.
- So a copy of the device storage (malware, a stolen laptop, a backup) is not
  enough to read the phrase: it also needs the PIN, and the server allows
  only 5 wrong PINs per account before a wait that doubles from 30 seconds up
  to 1 hour (finding M2). That wait is per account and enforced on the
  server.
- The PIN is not stored on the device either (it used to be kept in
  localStorage and a script-readable cookie). Payment pages that need it on
  the server get a short-lived httpOnly cookie after a correct check.

Server side (dgen-server `lib/security/pin.ts`): PINs are stored as argon2id
hashes; old plain PINs are upgraded on the next correct check. The unlock
secret is created on first unlock (`unlocksecret:<userId>` in Redis) and is
never logged.

## Forgot PIN

The user confirms the account password (and 2FA code when 2FA is on) and
chooses a new PIN (`POST /pin/reset`). The unlock secret does not change, so
the wallet keeps opening with the new PIN and no restore is needed. A
password reset by email also clears the PIN; the user sets a new one on the
next open and the wallet opens as before. Only if the device storage itself
was lost or cleared does the user need the 12-word recovery phrase.

## Migration from the old key (how existing wallets move over)

The old key was a random value stored unencrypted next to the phrase
(`dgen_wallet_keys`, `walletEncryptionKey_<userId>`), with the phrase in
`walletMnemonic_<userId>`. On the first unlock with the new code:

1. Read the phrase from the old record with the old key, encrypt it under the
   new key into the NEW record (`walletMnemonicV2_<userId>`), read it back to
   check. The old record is kept.
2. Only after the new record has been read successfully on a LATER app start
   are the old record and the old random key removed.
3. If the new record ever fails, the old record is used (and the new record
   is written again, the broken one archived). If both fail, the C1 recovery
   screen is shown. A new phrase is never generated.

Code: `src/lib/walletVault.ts` (records and migration),
`src/lib/walletUnlock.ts` (PIN and secret), `src/components/WalletUnlock.svelte`
(PIN screen), tests in `src/lib/walletUnlockMigration.test.ts`.

## What it does not protect against

- Code running on the wallet page while the user types the PIN (an XSS or a
  malicious extension) can still capture the PIN or the decrypted phrase.
  Keep the CSP and XSS hardening in place.
- Someone who knows the PIN and has the device and a logged-in session.
- A server operator with the Redis data AND a copy of the device storage.

## Other options considered

| Option                                                      | Why not now                                                                                           |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Derive the key from the account password                    | Password not available when the app opens with a saved session; password resets would lock users out. |
| Derive the key from the PIN alone                           | A 6-digit PIN can be brute forced offline in hours.                                                   |
| Non-extractable WebCrypto key                               | Browsers still write the key to disk, and XSS can still call decrypt.                                 |
| Android Keystore / iOS Keychain via a secure storage plugin | Only helps the app, not the web wallet. Could be added later on top.                                  |

## Already done before this change

- C1 fix (walletVault.ts): an unreadable wallet is never replaced or deleted.
- H2 fix: showing, copying, restoring over or replacing the phrase asks for
  the PIN or password again, and a copied phrase is cleared from the
  clipboard after 45 seconds.
- H3 fix: Android WebView debugging and backups are off.
