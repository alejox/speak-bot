// Builds the macOS installers (universal dmg and zip): `npm run dist:mac -w @speed-deck/electron -- --version 1.4.0`.
// Signs with a Developer ID and notarizes when the certificate and credentials are available, and otherwise
// builds the ad-hoc signed app as before (see scripts/mac-signing.mjs and "Signing the macOS app" in README.md).
// Never publishes: the release workflow attaches the files itself.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import builder from "electron-builder";
import { builderConfigOverrides, hasDeveloperIdIdentity, macSigningPlan, notarytoolCredentialArgs, parseDistMacArgs } from "./mac-signing.mjs";

const appDir = dirname(dirname(fileURLToPath(import.meta.url)));
const entitlements = join(appDir, "build", "entitlements.developer-id.plist");

/** Lists the keychain's code-signing identities (names only) to see whether a Developer ID is there. */
function keychainHasDeveloperId() {
  const result = spawnSync("/usr/bin/security", ["find-identity", "-v", "-p", "codesigning"], { encoding: "utf8" });
  return result.status === 0 && hasDeveloperIdIdentity(result.stdout);
}

function run(command, args, { capture = false } = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", stdio: ["ignore", capture ? "pipe" : "inherit", "inherit"] });
  if (result.error) throw result.error;
  if (result.status !== 0 && !capture) throw new Error(`${command} ${args[0]} failed (exit ${result.status}).`);
  return result;
}

/** Notarizes a signed dmg and staples the ticket to it, so Gatekeeper accepts it offline too. */
function notarizeAndStaple(dmg, notarization) {
  console.log(`Notarizing ${dmg} (this takes a few minutes)…`);
  const submit = run("xcrun", ["notarytool", "submit", dmg, ...notarytoolCredentialArgs(notarization), "--wait", "--output-format", "json"], { capture: true });
  let outcome = {};
  try {
    outcome = JSON.parse(submit.stdout);
  } catch {
    // Reported below.
  }
  if (submit.status !== 0 || outcome.status !== "Accepted") {
    console.error(`Notarization of ${dmg} was not accepted (status: ${outcome.status ?? "unknown"}).`);
    if (outcome.id) console.error(`Apple's log: xcrun notarytool log ${outcome.id} <the same credentials>`);
    process.exit(1);
  }
  run("xcrun", ["stapler", "staple", dmg]);
  run("xcrun", ["stapler", "validate", dmg]);
}

if (process.platform !== "darwin") {
  console.error("The macOS installers can only be built on macOS.");
  process.exit(1);
}

let options;
let plan;
try {
  options = parseDistMacArgs(process.argv.slice(2));
  plan = macSigningPlan(process.env, keychainHasDeveloperId);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

// A missing GitHub secret arrives as an empty variable; electron-builder would read an empty CSC_LINK as a certificate.
for (const name of ["CSC_LINK", "CSC_KEY_PASSWORD", "APPLE_API_KEY", "APPLE_API_KEY_ID", "APPLE_API_ISSUER", "APPLE_KEYCHAIN_PROFILE", "APPLE_KEYCHAIN"]) {
  if (process.env[name] !== undefined && process.env[name].trim() === "") delete process.env[name];
}
if (plan.signing === "developer-id" && !existsSync(entitlements)) {
  console.error(`Missing the entitlements file ${entitlements}.`);
  process.exit(1);
}

console.log(
  plan.signing === "developer-id"
    ? `Signing with a Developer ID from the ${plan.certificate === "environment" ? "CSC_LINK certificate" : "keychain"}, hardened runtime on; ` +
        (plan.notarization ? `notarizing with ${plan.notarization.type === "api-key" ? "an App Store Connect API key" : "a keychain profile"}.` : "not notarizing (no credentials).")
    : "No Developer ID certificate: signing ad hoc, not notarizing.",
);

const artifacts = await builder.build({
  projectDir: appDir,
  mac: [],
  publish: "never",
  config: builderConfigOverrides(plan, { entitlements, ...options }),
});

if (plan.notarization) {
  for (const dmg of artifacts.filter((file) => file.endsWith(".dmg"))) notarizeAndStaple(dmg, plan.notarization);
}
for (const file of artifacts) console.log(file);
