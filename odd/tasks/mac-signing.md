# Sign and notarize the macOS app

Status: IN PROGRESS (owner has an Apple Developer account, 2026-12-28). Branch `feat/mac-signing` from `main` (a48b2d2).

## Objective
The macOS app is signed with a Developer ID and notarized by Apple, so it opens without the "unidentified developer" / "Open Anyway" steps, and installed Mac apps update themselves like Windows ones.

## Starting point
- `apps/electron/electron-builder.yml`: `mac.identity: "-"` (ad-hoc), `hardenedRuntime: false`, dmg universal target only.
- The updater runs macOS in "notify" mode because the app is not signed (`apps/electron/src/update/update-mode.ts`).
- This Mac has only an "Apple Development" certificate; a "Developer ID Application" certificate is needed to distribute outside the App Store. No notarization credentials are stored.

## Owner steps (credentials; the agent never handles them)
1. Create a "Developer ID Application" certificate (Xcode > Settings > Accounts > Manage Certificates, or the developer portal). Only the Account Holder can.
2. Create an App Store Connect API key for notarization and keep the .p8 file, its Key ID and the Issuer ID.
3. Store the notarization credentials in the keychain with `xcrun notarytool store-credentials`.
4. For release builds on GitHub: add the certificate (.p12, base64) and the API key as repository secrets.

## Tasks
- [x] S1 Signing and notarization config (local and CI), hardened runtime with the entitlements Electron needs, macOS auto-update when the app is signed, docs. Unsigned builds keep working without credentials. Route: delegated writer.
  - `scripts/dist-mac.mjs` + pure `scripts/mac-signing.mjs`: Developer ID when `CSC_LINK` is set or the keychain lists a "Developer ID Application" identity, otherwise ad-hoc exactly as before. Notarization with the App Store Connect API key variables or the `notarizacion` keychain profile; none means not notarized, no failure. The programmatic `build()` API is used because CLI `-c` booleans arrive as strings ("false" counts as true).
  - Developer ID builds: hardened runtime, `build/entitlements.developer-id.plist` (allow-jit, allow-unsigned-executable-memory only), signed dmg, dmg notarized and stapled by the wrapper; then the dmg is left out of `latest-mac.yml` because stapling changes its hash. A universal zip target was added because the macOS updater only downloads the zip.
  - Updater: macOS is `auto` when `codesign -dv` of the running app shows a Developer ID authority, Apple Root CA and a team id; otherwise `notify`.
  - Release workflow: separate macOS step that maps the five secrets when present and builds ad-hoc when they are absent; release job attaches the zip and its blockmap.
  - Evidence: RED (1 failing + 2 missing modules) then GREEN; parent re-run: typecheck clean, core 277, desktop 387, electron 116, mobile 677. Unsigned build produced the universal dmg and zip with an ad-hoc signature.
  - Not verified: real Developer ID signing, the hardened runtime launching, notarization, stapling, Gatekeeper, the CI keychain import, a real macOS update.
  - Rule for later: once releases are signed, every later release must be signed too; an ad-hoc release would make signed installs fail to update.
- [x] S2 First signed and notarized build, once the owner has the certificate and credentials. Route: inline. 2026-12-28: owner created the Developer ID Application certificate and the `notarizacion` notarytool profile. `APPLE_KEYCHAIN_PROFILE=notarizacion node scripts/dist-mac.mjs --version 0.2.2` (about 8 minutes): app signed with the Developer ID and hardened runtime, notarized by electron-builder; dmg signed, notarized and stapled by the wrapper; `stapler validate` OK on app and dmg; `spctl -a -vvv` accepted both as "Notarized Developer ID"; `latest-mac.yml` lists the zip only, as designed. The signed app launched and served on port 4545 for 12 s with no error. Note: the desktop server ignores `--user-data-dir`, so that launch used the real data directory; only the sponsor cache `ad/ad.json` changed. Not verified: a macOS auto-update between two signed releases; CI signing (no repository secrets yet).

## Checks
`npm test`, `npm run build`; unsigned mac build still succeeds; after S2: `codesign --verify --deep --strict`, `spctl -a -vvv -t install`, `xcrun stapler validate`.
