# Wallet key storage (security review finding H1)

## How it works today

- The recovery phrase is encrypted with AES-GCM and stored in IndexedDB
  (`dgen_secure`, record `walletMnemonic_<userId>`).
- The AES key is derived (PBKDF2) from a random 32-byte value that is stored
  unencrypted in a second IndexedDB database (`dgen_wallet_keys`).
- Anything that can run code on the wallet origin (XSS, a malicious browser
  extension, someone using DevTools on an unlocked computer) or read the
  browser's storage files can read both and decrypt the phrase.

## Why this is not fully fixed in code yet

Every real fix needs something the attacker does not have, and each option is
a product decision with side effects:

| Option                                                                                                               | What it protects against                                                 | What it costs                                                                                                                                                                               |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Derive the key from the account password                                                                             | Storage theft, offline copies                                            | The password is not available when the app opens with a saved session, so users would type it on every app start. Password resets would lock users out unless they restore with the phrase. |
| Derive the key from the PIN                                                                                          | Same, weaker                                                             | PIN is optional and only 6 digits, so an offline copy can be brute forced in hours even with 600k PBKDF2 rounds. Needs a mandatory PIN.                                                     |
| Server-assisted unlock: a per-user random secret released by the server only after a correct PIN, mixed into the key | Storage theft and offline brute force (the server rate limits PIN tries) | Needs dgen-server work: hashed PIN, per-account lockout (finding M2), a new endpoint. Needs an unlock prompt per session.                                                                   |
| Non-extractable WebCrypto key                                                                                        | Very little                                                              | Browsers still write the raw key bytes to disk, and XSS can still call decrypt with it. Not worth the migration risk on its own.                                                            |
| Android Keystore / iOS Keychain via a secure storage plugin                                                          | Storage theft on phones                                                  | New native plugin, device testing, and it only helps the app, not the web wallet. Also depends on the app origin change in doc/mobile-app-origin.md.                                        |

None of these is safe to ship without that decision, because a mistake in the
key migration locks users out of their funds.

## What is already done

- C1 fix (walletVault.ts): an unreadable wallet is never replaced or deleted,
  so any future key migration that goes wrong fails safe (the user sees a
  recovery screen and the encrypted record is kept).
- H2 fix: showing, copying, restoring over or replacing the phrase asks for
  the PIN or password again, and a copied phrase is cleared from the
  clipboard after 45 seconds.
- H3 fix: Android WebView debugging and backups are off, which closes two of
  the ways to read the storage named above.

## Recommended next step

Server-assisted unlock (row 3), after M2 (hashed PIN plus lockout) lands on
the server. Migration plan for it:

1. On the next unlock with the new code, read the phrase with the current
   random key, encrypt it again under the new key, read it back to check, and
   write it to a NEW record. Keep the old record.
2. Only after the new record has been read successfully on a later app start,
   remove the old record and the old random key.
3. If the new record ever fails, fall back to the old record; if both fail,
   show the C1 recovery screen. Never generate a new phrase.
