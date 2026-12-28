// Decides how the macOS app is signed and notarized, from the environment only (no value is ever printed).
// Used by scripts/dist-mac.mjs; kept free of side effects so the tests can check every path.

/** The certificate type electron-builder looks for, as a name filter (`security find-identity` lines contain it). */
export const DEVELOPER_ID_IDENTITY = "Developer ID Application";

/** A variable that is unset or blank (a missing GitHub secret expands to ""), else its trimmed value. */
function value(env, name) {
  const raw = env[name];
  return typeof raw === "string" && raw.trim() !== "" ? raw.trim() : undefined;
}

/**
 * - Developer ID signing when CSC_LINK holds a certificate (CI), or else when the keychain holds a
 *   "Developer ID Application" identity (local). CSC_IDENTITY_AUTO_DISCOVERY=false skips the keychain, as it
 *   does in electron-builder.
 * - Otherwise ad-hoc signing ("-" in electron-builder.yml), as before.
 * - Notarization only with a Developer ID and credentials: an App Store Connect API key (APPLE_API_KEY, the
 *   path to the .p8 file, APPLE_API_KEY_ID, APPLE_API_ISSUER) or a notarytool keychain profile
 *   (APPLE_KEYCHAIN_PROFILE, optionally APPLE_KEYCHAIN). A partial API key stops the build.
 * `keychainHasDeveloperId` is only called when the answer depends on it.
 */
export function macSigningPlan(env, keychainHasDeveloperId) {
  let certificate = null;
  if (value(env, "CSC_LINK")) certificate = "environment";
  else if (env.CSC_IDENTITY_AUTO_DISCOVERY !== "false" && keychainHasDeveloperId()) certificate = "keychain";
  if (!certificate) return { signing: "ad-hoc", certificate: null, notarization: null };
  return { signing: "developer-id", certificate, notarization: notarizationCredentials(env) };
}

function notarizationCredentials(env) {
  const apiKey = ["APPLE_API_KEY", "APPLE_API_KEY_ID", "APPLE_API_ISSUER"];
  const present = apiKey.filter((name) => value(env, name));
  if (present.length === apiKey.length) {
    return { type: "api-key", key: value(env, "APPLE_API_KEY"), keyId: value(env, "APPLE_API_KEY_ID"), issuer: value(env, "APPLE_API_ISSUER") };
  }
  if (present.length > 0) {
    const missing = apiKey.filter((name) => !present.includes(name));
    throw new Error(`Notarization with an App Store Connect API key needs ${apiKey.join(", ")}; missing: ${missing.join(", ")}.`);
  }
  const profile = value(env, "APPLE_KEYCHAIN_PROFILE");
  if (!profile) return null;
  const keychain = value(env, "APPLE_KEYCHAIN");
  return keychain ? { type: "keychain-profile", profile, keychain } : { type: "keychain-profile", profile };
}

/**
 * The configuration merged over electron-builder.yml. Passed as an object (electron-builder's programmatic
 * API), because `-c.mac.notarize=false` on the command line arrives as the string "false", which counts as true.
 */
export function builderConfigOverrides(plan, { entitlements, version, output }) {
  const overrides = {};
  if (version) overrides.extraMetadata = { version };
  if (output) overrides.directories = { output };
  if (plan.signing !== "developer-id") return overrides;
  const notarize = plan.notarization !== null;
  return {
    ...overrides,
    // Fail rather than ship an unsigned app when the identity cannot be used.
    forceCodeSigning: true,
    mac: {
      identity: DEVELOPER_ID_IDENTITY,
      hardenedRuntime: true,
      entitlements,
      entitlementsInherit: entitlements,
      // electron-builder notarizes and staples the .app (inside both the zip and the dmg).
      notarize,
    },
    // The dmg is signed too; dist-mac.mjs then notarizes and staples it, which changes its bytes after
    // electron-builder hashed it, so it is left out of latest-mac.yml (the updater only uses the zip).
    dmg: notarize ? { sign: true, writeUpdateInfo: false } : { sign: true },
  };
}

/** The credential arguments of `xcrun notarytool submit`. */
export function notarytoolCredentialArgs(notarization) {
  if (notarization.type === "api-key") return ["--key", notarization.key, "--key-id", notarization.keyId, "--issuer", notarization.issuer];
  const args = ["--keychain-profile", notarization.profile];
  if (notarization.keychain) args.push("--keychain", notarization.keychain);
  return args;
}

/** Whether `security find-identity -v -p codesigning` lists a Developer ID Application identity. */
export function hasDeveloperIdIdentity(findIdentityOutput) {
  return findIdentityOutput.split("\n").some((line) => line.includes(`"${DEVELOPER_ID_IDENTITY}:`));
}

/** `--version <v>` and `--output <dir>` (also as `--name=value`); nothing else, so it cannot be told to publish. */
export function parseDistMacArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const [flag, inline] = argument.split(/=(.*)/s, 2);
    if (flag !== "--version" && flag !== "--output") throw new Error(`Unknown option ${flag}. Use --version <version> and --output <folder>.`);
    const given = inline ?? argv[++index];
    if (!given || given.startsWith("--")) throw new Error(`${flag} needs a value.`);
    options[flag.slice(2)] = given;
  }
  return options;
}
