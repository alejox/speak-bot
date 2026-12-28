import { describe, expect, it } from "vitest";
import { appBundlePath, isDeveloperIdSignature, isSignedWithDeveloperId } from "../src/update/mac-signature";

// What `codesign -dv --verbose=2` prints (on stderr) for each kind of signature.
const developerId = [
  "Executable=/Applications/Speed Deck.app/Contents/MacOS/Speed Deck",
  "Identifier=io.github.alejox.speeddeck",
  "Format=app bundle with Mach-O universal (x86_64 arm64)",
  "CodeDirectory v=20500 size=600 flags=0x10000(runtime) hashes=8+7 location=embedded",
  "Signature size=9000",
  "Authority=Developer ID Application: Example Name (ABCDE12345)",
  "Authority=Developer ID Certification Authority",
  "Authority=Apple Root CA",
  "Timestamp=28 Dec 2026 at 10:00:00",
  "Notarization Ticket=stapled",
  "TeamIdentifier=ABCDE12345",
].join("\n");

const adHoc = [
  "Executable=/Applications/Speed Deck.app/Contents/MacOS/Speed Deck",
  "Identifier=io.github.alejox.speeddeck",
  "Format=app bundle with Mach-O universal (x86_64 arm64)",
  "CodeDirectory v=20400 size=600 flags=0x2(adhoc) hashes=8+7 location=embedded",
  "Signature=adhoc",
  "TeamIdentifier=not set",
].join("\n");

const appleDevelopment = [
  "Authority=Apple Development: Example Name (XYZ9876543)",
  "Authority=Apple Worldwide Developer Relations Certification Authority",
  "Authority=Apple Root CA",
  "TeamIdentifier=XYZ9876543",
].join("\n");

describe("isDeveloperIdSignature", () => {
  it("accepts a Developer ID Application signature that chains to Apple", () => {
    expect(isDeveloperIdSignature(developerId)).toBe(true);
  });

  it("rejects an ad-hoc signature", () => {
    expect(isDeveloperIdSignature(adHoc)).toBe(false);
  });

  it("rejects other certificates, which Squirrel.Mac cannot update from outside the App Store", () => {
    expect(isDeveloperIdSignature(appleDevelopment)).toBe(false);
  });

  it("rejects a Developer ID authority without a team or without Apple's root", () => {
    expect(isDeveloperIdSignature(developerId.replace("TeamIdentifier=ABCDE12345", "TeamIdentifier=not set"))).toBe(false);
    expect(isDeveloperIdSignature(developerId.replace("Authority=Apple Root CA", ""))).toBe(false);
  });

  it("rejects no output", () => {
    expect(isDeveloperIdSignature("")).toBe(false);
  });
});

describe("appBundlePath", () => {
  it("finds the .app from the main executable", () => {
    expect(appBundlePath("/Applications/Speed Deck.app/Contents/MacOS/Speed Deck")).toBe("/Applications/Speed Deck.app");
  });

  it("is undefined outside an app bundle (running from source)", () => {
    expect(appBundlePath("/Users/ana/speak-bot/node_modules/electron/dist/Electron")).toBeUndefined();
  });
});

describe("isSignedWithDeveloperId", () => {
  const exe = "/Applications/Speed Deck.app/Contents/MacOS/Speed Deck";

  it("reads the signature of the running app with codesign", () => {
    const calls: Array<{ command: string; args: string[] }> = [];
    const signed = isSignedWithDeveloperId(exe, (command, args) => {
      calls.push({ command, args });
      return { status: 0, output: developerId };
    });
    expect(signed).toBe(true);
    expect(calls).toEqual([{ command: "/usr/bin/codesign", args: ["-dv", "--verbose=2", "/Applications/Speed Deck.app"] }]);
  });

  it("is false for an ad-hoc app, when codesign fails, or when it cannot run", () => {
    expect(isSignedWithDeveloperId(exe, () => ({ status: 0, output: adHoc }))).toBe(false);
    // "code object is not signed at all"
    expect(isSignedWithDeveloperId(exe, () => ({ status: 1, output: developerId }))).toBe(false);
    expect(
      isSignedWithDeveloperId(exe, () => {
        throw new Error("spawn ENOENT");
      }),
    ).toBe(false);
  });

  it("does not run codesign outside an app bundle", () => {
    let ran = false;
    expect(
      isSignedWithDeveloperId("/usr/local/bin/electron", () => {
        ran = true;
        return { status: 0, output: developerId };
      }),
    ).toBe(false);
    expect(ran).toBe(false);
  });
});
