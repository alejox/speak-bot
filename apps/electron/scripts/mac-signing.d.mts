// Types of mac-signing.mjs, for the tests.
export type Notarization =
  | { type: "api-key"; key: string; keyId: string; issuer: string }
  | { type: "keychain-profile"; profile: string; keychain?: string };

export interface MacSigningPlan {
  signing: "developer-id" | "ad-hoc";
  certificate: "environment" | "keychain" | null;
  notarization: Notarization | null;
}

export const DEVELOPER_ID_IDENTITY: string;
export function macSigningPlan(env: Record<string, string | undefined>, keychainHasDeveloperId: () => boolean): MacSigningPlan;
export function builderConfigOverrides(
  plan: MacSigningPlan,
  options: { entitlements: string; version?: string; output?: string },
): Record<string, unknown>;
export function notarytoolCredentialArgs(notarization: Notarization): string[];
export function hasDeveloperIdIdentity(findIdentityOutput: string): boolean;
export function parseDistMacArgs(argv: string[]): { version?: string; output?: string };
