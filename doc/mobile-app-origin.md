# Mobile app: which website the app loads

The Android app (Capacitor) is a thin shell. `capacitor.config.json`
`server.url` makes it load a live website instead of web files bundled in the
app. It loads the live wallet, `https://wallet.dgentech.io/start`
(`server.hostname` is `wallet.dgentech.io`).

This app was never released (not on the Play Store or handed out), so the
switch from the dev site needed no migration: there are no existing app users
whose wallet lives under the old origin.

## Why it changed (security review H3)

It used to load the dev site, `https://dev.dgentech.io/start`. That meant
anything merged to `dev`, or anyone who controlled the dev deploy or its DNS,
controlled the app that holds users' recovery phrases. Now only a release to
`main` (which needs an approving review) changes what the app runs.

The NFC handler (`MainActivity.java`) and the https deep link
(`AndroidManifest.xml`) use the same origin, so tapped links stay inside the
wallet instead of opening another site.

## If the app is ever released

- Browser storage is per origin. Changing `server.url` or `server.hostname`
  after release would open every existing user's app to an empty wallet
  (their recovery phrase would still be on the phone, but under the old
  origin) and they would have to restore with their 12-word phrase. Do not
  change them after release without a plan that first makes every user
  confirm their recovery phrase backup.
- The https deep link uses `android:autoVerify`. For Android to open links
  straight in the app, `https://wallet.dgentech.io/.well-known/assetlinks.json`
  must list the app's signing certificate.
- Longer term, bundle the web assets in the app and point the server routes
  (`/api/backend`, `/api/lnurl`, `/api/esplora`) at an absolute API origin,
  so a website deploy cannot change the app.

## Other hardening already in place

- `android.webContentsDebuggingEnabled` is `false`, so release builds cannot
  be inspected over USB or adb (no dumping IndexedDB with DevTools).
- `android.allowMixedContent` is `false`.
- `android:allowBackup="false"` plus `data_extraction_rules.xml`, so app data
  (including WebView storage) is excluded from cloud backups and device to
  device transfers.
