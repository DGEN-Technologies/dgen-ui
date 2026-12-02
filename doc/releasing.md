# Releasing

This is the checklist for sending a new version of the DGEN Wallet live. The live site is wallet.dgentech.io, which deploys from the `main` branch. Day to day work goes into `dev`.

## Version numbers

We use semantic versioning: `vX.Y.Z`.

- Bump **Z** (patch) for small fixes.
- Bump **Y** (minor) for new features or a batch of changes that are not a breaking rewrite.
- Bump **X** (major) only for a breaking change that users or integrators must plan for.

The version in `package.json` must match the git tag, without the `v` prefix. For example, package version `2.5.0` and tag `v2.5.0`.

Older tags (`2.3.0`, `2.4.0`) were created without the `v` prefix. New tags always use `vX.Y.Z`.

The dgen-server repo is versioned the same way: tag `vX.Y.Z` on its `main` merge commit and publish a GitHub Release.

## On each release

1. **Bump the version** in `package.json` on a `ready/` branch, and merge that into `dev` before (or as part of) the release PR into `main`.
2. Merge the release PR into `main`. That is what sends the wallet live. Do not push commits straight to `main`.
3. **Tag the main merge commit** as an annotated tag `vX.Y.Z`:

   ```bash
   git tag -a vX.Y.Z <merge-commit-sha> -m "DGEN Wallet X.Y.Z"
   git push origin vX.Y.Z
   ```

4. **Publish a GitHub Release** for that tag, with short plain-English notes of what changed. Write the notes for people checking what went live, not as a raw commit list.

## After the release

Confirm the live site at https://wallet.dgentech.io loaded the new build.
