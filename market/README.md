# Marketplace catalog

This folder is what the Hive app reads at `https://hive.zeeplabs.com.br/market/`: a signed index (`catalog.json` and
`catalog.json.sig`) and one folder per item version (`<id>/<version>/`). Everything here is public and goes through
a pull request. `item.json` and this README are not published.

## What the app checks

- `catalog.json.sig` is a detached Ed25519 signature (base64) over the exact bytes of `catalog.json`, made with a key
  whose public half is built into the app. The catalog never carries a key.
- `sequence` only grows: the app refuses an older catalog, even a correctly signed one.
- `expiresAt` is a hard limit: after it, catalog items stop being used until a new catalog arrives. Packages included in
  the app keep working.
- Every file is listed in the item's `manifest.json` with its size and SHA-256, and the manifest is pinned by the index.
  Text files only (`md`, `txt`, `json`, `yml`, `yaml`).

## Publishing (Hive team)

1. Add or change an item folder, with its `item.json` (the manifest fields except `files` and `contentHash`).
2. Run `hive-market build market` (from the app repository; it needs the signing key in the Keychain). It writes the
   manifests, raises `sequence`, sets the validity, signs and verifies.
3. Open a pull request. CI runs `site/scripts/verify-market.mjs` and refuses a bad signature, a changed file, a sequence
   that does not grow or a catalog about to expire.
4. To revoke: `hive-market revoke market <id> <version|*> "<reason>"`, then `build` and a pull request.
5. Re-sign every 14 days even without changes (validity is 30 days in production; the first catalog is valid for 90
   days). A weekly check opens an issue when fewer than 10 days are left.

A published catalog cannot be rolled back by reverting: publish a new one (higher `sequence`) with the old content.
