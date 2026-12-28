import { isDevelopmentVersion, type AppUpdateMode } from "@speed-deck/core";

export interface UpdateEnvironment {
  platform: NodeJS.Platform;
  /** False while running from source (`npm run dev`). */
  isPackaged: boolean;
  /** `process.env.APPIMAGE`: the AppImage file the app runs from, set by the AppImage runtime. */
  appImage: string | undefined;
  /** Whether the build carries its update source (`app-update.yml` in the app's resources). */
  hasUpdateConfig: boolean;
  /** The app's own version (`app.getVersion()`). */
  currentVersion: string;
  /** `process.windowsStore`: installed from the Microsoft Store, which delivers the updates itself. */
  windowsStore?: boolean;
  /** macOS: the running app is signed with an Apple Developer ID (see `isSignedWithDeveloperId`). */
  developerIdSigned?: boolean;
}

/**
 * What this installation can do with a new version, decided from capability:
 * - Windows (NSIS installer) and a Linux AppImage replace themselves: "auto".
 * - macOS (Squirrel.Mac) only installs an update into an app signed with an Apple Developer ID: such an app
 *   replaces itself ("auto"); an ad-hoc signed or unsigned one only announces the version ("notify"), like a
 *   Linux .deb, which belongs to the system's package manager.
 * - A Microsoft Store install is updated by the Store, which does not allow apps to replace themselves: "disabled".
 * - A development build, or one built without an update source, never looks: "disabled". So does an
 *   installer built by hand without a release version (0.0.0, see `isDevelopmentVersion`): every published
 *   version counts as newer than it, so updating would replace it with older code.
 */
export function updateMode({ platform, isPackaged, appImage, hasUpdateConfig, currentVersion, windowsStore, developerIdSigned }: UpdateEnvironment): AppUpdateMode {
  if (windowsStore) return "disabled";
  if (!isPackaged || !hasUpdateConfig || isDevelopmentVersion(currentVersion)) return "disabled";
  switch (platform) {
    case "win32":
      return "auto";
    case "linux":
      return appImage ? "auto" : "notify";
    case "darwin":
      return developerIdSigned ? "auto" : "notify";
    default:
      return "disabled";
  }
}
