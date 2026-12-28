import { describe, expect, it } from "vitest";
import {
  builderConfigOverrides,
  hasDeveloperIdIdentity,
  macSigningPlan,
  notarytoolCredentialArgs,
  parseDistMacArgs,
} from "../scripts/mac-signing.mjs";

const neverAsked = () => {
  throw new Error("the keychain should not be searched");
};
const apiKey = { APPLE_API_KEY: "/runner/tmp/key.p8", APPLE_API_KEY_ID: "KEYID12345", APPLE_API_ISSUER: "issuer-uuid" };

describe("macSigningPlan", () => {
  it("signs ad hoc without a certificate in the environment or the keychain", () => {
    expect(macSigningPlan({}, () => false)).toEqual({ signing: "ad-hoc", certificate: null, notarization: null });
  });

  it("signs with the Developer ID from CSC_LINK (CI) without searching the keychain", () => {
    expect(macSigningPlan({ CSC_LINK: "MIIK...base64", CSC_KEY_PASSWORD: "x" }, neverAsked)).toEqual({
      signing: "developer-id",
      certificate: "environment",
      notarization: null,
    });
  });

  it("signs with a Developer ID Application identity found in the keychain (local)", () => {
    expect(macSigningPlan({}, () => true)).toMatchObject({ signing: "developer-id", certificate: "keychain" });
  });

  it("does not search the keychain when CSC_IDENTITY_AUTO_DISCOVERY is false", () => {
    expect(macSigningPlan({ CSC_IDENTITY_AUTO_DISCOVERY: "false" }, neverAsked)).toMatchObject({ signing: "ad-hoc" });
  });

  it("treats empty values (missing GitHub secrets) as not set", () => {
    expect(macSigningPlan({ CSC_LINK: "", CSC_KEY_PASSWORD: "", APPLE_API_KEY: "", APPLE_API_KEY_ID: " ", APPLE_API_ISSUER: "" }, () => false)).toEqual({
      signing: "ad-hoc",
      certificate: null,
      notarization: null,
    });
  });

  it("notarizes a Developer ID build with an App Store Connect API key", () => {
    expect(macSigningPlan({ CSC_LINK: "MIIK", ...apiKey }, neverAsked).notarization).toEqual({
      type: "api-key",
      key: "/runner/tmp/key.p8",
      keyId: "KEYID12345",
      issuer: "issuer-uuid",
    });
  });

  it("notarizes a Developer ID build with a keychain profile, preferring the API key when both are set", () => {
    expect(macSigningPlan({ APPLE_KEYCHAIN_PROFILE: "speed-deck" }, () => true).notarization).toEqual({ type: "keychain-profile", profile: "speed-deck" });
    expect(macSigningPlan({ APPLE_KEYCHAIN_PROFILE: "speed-deck", APPLE_KEYCHAIN: "/k.keychain-db" }, () => true).notarization).toEqual({
      type: "keychain-profile",
      profile: "speed-deck",
      keychain: "/k.keychain-db",
    });
    expect(macSigningPlan({ CSC_LINK: "MIIK", APPLE_KEYCHAIN_PROFILE: "speed-deck", ...apiKey }, neverAsked).notarization).toMatchObject({ type: "api-key" });
  });

  it("does not notarize without a Developer ID, even with credentials", () => {
    expect(macSigningPlan({ APPLE_KEYCHAIN_PROFILE: "speed-deck", ...apiKey }, () => false)).toEqual({ signing: "ad-hoc", certificate: null, notarization: null });
  });

  it("stops on a partial API key instead of publishing an app that was meant to be notarized", () => {
    expect(() => macSigningPlan({ CSC_LINK: "MIIK", APPLE_API_KEY: "/k.p8", APPLE_API_ISSUER: "i" }, neverAsked)).toThrow(/APPLE_API_KEY_ID/);
  });
});

describe("builderConfigOverrides", () => {
  const entitlements = "/repo/apps/electron/build/entitlements.developer-id.plist";

  it("keeps electron-builder.yml as it is for an ad-hoc build", () => {
    expect(builderConfigOverrides({ signing: "ad-hoc", certificate: null, notarization: null }, { entitlements })).toEqual({});
    expect(builderConfigOverrides({ signing: "ad-hoc", certificate: null, notarization: null }, { entitlements, version: "1.4.0", output: "/tmp/out" })).toEqual({
      extraMetadata: { version: "1.4.0" },
      directories: { output: "/tmp/out" },
    });
  });

  it("signs with the Developer ID and the hardened runtime, failing instead of falling back to an unsigned app", () => {
    expect(builderConfigOverrides({ signing: "developer-id", certificate: "keychain", notarization: null }, { entitlements })).toEqual({
      forceCodeSigning: true,
      mac: { identity: "Developer ID Application", hardenedRuntime: true, entitlements, entitlementsInherit: entitlements, notarize: false },
      dmg: { sign: true },
    });
  });

  it("notarizes the app and leaves the dmg out of the update metadata, because stapling it afterwards changes its bytes", () => {
    const overrides = builderConfigOverrides(
      { signing: "developer-id", certificate: "environment", notarization: { type: "keychain-profile", profile: "speed-deck" } },
      { entitlements },
    );
    expect(overrides).toMatchObject({ mac: { notarize: true }, dmg: { sign: true, writeUpdateInfo: false } });
  });
});

describe("notarytoolCredentialArgs", () => {
  it("passes the API key or the keychain profile to notarytool", () => {
    expect(notarytoolCredentialArgs({ type: "api-key", key: "/k.p8", keyId: "ID", issuer: "ISS" })).toEqual(["--key", "/k.p8", "--key-id", "ID", "--issuer", "ISS"]);
    expect(notarytoolCredentialArgs({ type: "keychain-profile", profile: "speed-deck" })).toEqual(["--keychain-profile", "speed-deck"]);
    expect(notarytoolCredentialArgs({ type: "keychain-profile", profile: "speed-deck", keychain: "/k" })).toEqual(["--keychain-profile", "speed-deck", "--keychain", "/k"]);
  });
});

describe("hasDeveloperIdIdentity", () => {
  it("finds a Developer ID Application identity in `security find-identity -v -p codesigning` output", () => {
    const output = [
      '  1) 0123456789ABCDEF0123456789ABCDEF01234567 "Apple Development: Example Name (XYZ9876543)"',
      '  2) 89ABCDEF0123456789ABCDEF0123456789ABCDEF "Developer ID Application: Example Name (ABCDE12345)"',
      "     2 valid identities found",
    ].join("\n");
    expect(hasDeveloperIdIdentity(output)).toBe(true);
    expect(hasDeveloperIdIdentity(output.split("\n")[0] ?? "")).toBe(false);
    expect(hasDeveloperIdIdentity("     0 valid identities found")).toBe(false);
  });
});

describe("parseDistMacArgs", () => {
  it("reads the version and output folder", () => {
    expect(parseDistMacArgs([])).toEqual({});
    expect(parseDistMacArgs(["--version", "1.4.0", "--output", "/tmp/out"])).toEqual({ version: "1.4.0", output: "/tmp/out" });
    expect(parseDistMacArgs(["--version=1.4.0"])).toEqual({ version: "1.4.0" });
  });

  it("rejects anything else", () => {
    expect(() => parseDistMacArgs(["--publish", "always"])).toThrow(/--publish/);
    expect(() => parseDistMacArgs(["--version"])).toThrow(/--version/);
  });
});
