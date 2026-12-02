# Mobile app: which website the app loads

The Android app (Capacitor) is a thin shell. `capacitor.config.json`
`server.url` makes it load a live website instead of web files bundled in the
app. Today that is the dev site, `https://dev.dgentech.io/start`.

That is a security risk (finding H3 in the Nov 30 2026 security review):
anything merged to `dev`, or anyone who controls the dev deploy or its DNS,
controls the app that holds users' recovery phrases.

## Why this release does not change the URL yet

The wallet (encrypted recovery phrase and its key) lives in the WebView's
IndexedDB, and browser storage is per origin. If the app switched to
`https://wallet.dgentech.io`, every existing app user would open to an empty
origin: their wallet would still be on the phone, but under the dev origin,
and the app would ask them to restore it. Anyone who has not written down
their recovery phrase would think their funds were gone.

Bundling the web files into the app (removing `server.url`) has the same
problem, and also does not work yet because the app depends on server routes
(`/api/backend`, `/api/lnurl`, `/api/esplora`).

## Safe way to switch (needs a product decision)

1. Ship a dev build that requires every app user to confirm their recovery
   phrase backup (Settings, Security) before continuing.
2. Release an app version that loads `https://wallet.dgentech.io/start` (set
   `server.hostname` and `server.url`), and tell users they will be asked to
   restore with their recovery phrase once.
3. Longer term, bundle the web assets in the app and point the server routes
   at an absolute API origin, so a website deploy cannot change the app.

## What this release already changes

- `android.webContentsDebuggingEnabled` is `false`, so release builds cannot
  be inspected over USB or adb (no dumping IndexedDB with DevTools).
- `android.allowMixedContent` is `false`.
- `android:allowBackup="false"` plus `data_extraction_rules.xml`, so app data
  (including WebView storage) is excluded from cloud backups and device to
  device transfers.
