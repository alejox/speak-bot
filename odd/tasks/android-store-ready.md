# Android app ready for Google Play

Status: IN PROGRESS (owner asked to continue the Android app, 2026-11-30). Branch `feat/android-store-ready` from `main` (a2c910e).

## Objective
Close what stands between the Android app and a first Google Play upload, apart from the steps only the owner can do (creating `keystore.properties` with the upload key's passwords, uploading in Play Console, creating the `remove_ads` product).

## Starting point
- The app, its icon, Google Play Billing for `remove_ads` and the release signing config are on `main` (`odd/tasks/android-client-app.md` T4/T9).
- The upload keystore exists at `~/speed-deck-upload.jks` (owner, 2026-11-12); `apps/android/keystore.properties` does not exist yet, so `bundleRelease` produces an unsigned AAB.

## Open items carried in (from the launch reviews of 2026-11-14)
- The Android app follows any mDNS announcement that carries the saved desktop id and saves the new address without asking; a device on the network can become the page that holds the JS bridges.
- Android native libraries (AndroidX, Play Billing, Google code scanner) are not in the third-party notices.
- CI has no Android build or unit-test job.

## Tasks
- [x] A1 Ask before switching to a computer at a new address; licence notices for the Android libraries; Android job in CI. Route: delegated writer.
  - Reconnect: pure `ReconnectDecision.decide` (8 unit tests, RED then GREEN); a different address for the saved id is only offered while the saved address is unreachable, through a "<name> is now at <address>. Connect?" banner; a declined address is not offered again during the app's run.
  - Notices: Gradle task `androidNotices` reads the POM licence of every library on the release runtime classpath (76 entries: 64 Apache-2.0; 8 under the Android SDK License and 4 under the ML Kit Terms of Service, listed by URL as Google terms, not open source) and fails the build on a library with no or an unknown licence (checked with a fixture). Shipped as an asset and shown after the web notices through `DeviceBridge.thirdPartyNotices()`. Not reproduced: Apache NOTICE files, full Google terms texts.
  - CI: `android` job (ubuntu-latest, Node 24, JDK 21 via setup-java v6) runs the web build and `./gradlew test assembleDebug`.
  - Evidence: parent re-run of `./gradlew test assembleDebug` (exit 0), typecheck clean, mobile 677 tests passing. Not verified: real mDNS and the banner on a phone, the licences dialog in the WebView, the CI job on GitHub.
- [x] A2 Signed AAB, once the owner has created `keystore.properties`. Route: inline. 2026-11-30: owner created the upload key (10:00) and `keystore.properties` (10:13, git-ignored, not read by the agent). `npm run android:bundle` built `app-release.aab` (4.0 MB, versionCode 1, versionName 0.1.0) from this branch; `jarsigner -verify` reports "jar verified", signer CN=Alejandro Grajales, SHA384withRSA 2048-bit; web UI and Android notices assets present. Copied to the Desktop as `speed-deck-0.1.0-android.aab`. Not installed on a device; not uploaded.

## Checks
`./gradlew test`, `assembleDebug`, `bundleRelease`; `npm test` for any web change; workflow YAML parses.
