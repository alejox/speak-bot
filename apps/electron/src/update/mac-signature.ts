import { spawnSync } from "node:child_process";
import { dirname } from "node:path";

/** Runs a command and returns its exit status and everything it printed (codesign prints its details on stderr). */
export type RunCommand = (command: string, args: string[]) => { status: number | null; output: string };

const CODESIGN = "/usr/bin/codesign";

/**
 * Whether `codesign -dv --verbose=2` output describes a Developer ID Application signature: the leaf authority
 * is a "Developer ID Application" certificate, the chain ends at Apple's root, and there is a team. An ad-hoc
 * signature has no authority ("Signature=adhoc", "TeamIdentifier=not set").
 */
export function isDeveloperIdSignature(details: string): boolean {
  const lines = details.split(/\r?\n/).map((line) => line.trim());
  if (lines.includes("Signature=adhoc")) return false;
  const team = lines.find((line) => line.startsWith("TeamIdentifier="))?.slice("TeamIdentifier=".length);
  return (
    lines.some((line) => line.startsWith("Authority=Developer ID Application:")) &&
    lines.includes("Authority=Apple Root CA") &&
    team !== undefined &&
    team !== "" &&
    team !== "not set"
  );
}

/** The `.app` folder of a macOS main executable (`<Name>.app/Contents/MacOS/<Name>`), if it is in one. */
export function appBundlePath(executable: string): string | undefined {
  const bundle = dirname(dirname(dirname(executable)));
  const macOS = dirname(executable);
  return bundle.endsWith(".app") && macOS.endsWith("/Contents/MacOS") ? bundle : undefined;
}

const runCodesign: RunCommand = (command, args) => {
  const result = spawnSync(command, args, { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "pipe"] });
  if (result.error) throw result.error;
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
};

/**
 * Whether the running macOS app is signed with a Developer ID, read from its code signature with the system's
 * codesign (it only reads the signature, it checks nothing over the network). Electron has no API for it.
 * Any failure counts as "not signed": the app then only announces updates, as it always did.
 */
export function isSignedWithDeveloperId(executable: string, run: RunCommand = runCodesign): boolean {
  const bundle = appBundlePath(executable);
  if (!bundle) return false;
  try {
    const { status, output } = run(CODESIGN, ["-dv", "--verbose=2", bundle]);
    return status === 0 && isDeveloperIdSignature(output);
  } catch {
    return false;
  }
}
