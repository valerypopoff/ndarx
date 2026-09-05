export function compareSemver(leftVersion: string, rightVersion: string): -1 | 0 | 1;

export function assertDistTagNotDowngraded(options: {
  candidateVersion: string;
  currentVersion: string;
  packageName: string;
  npmTag: string;
}): void;

export function npmTagForReleaseVersion(
  version: string,
  stableConfirmation?: string,
): 'next' | 'latest';

export function isRecoveryAlphaVersion(version: string): boolean;

export function assertRecoveryAlphaVersion(version: string, label?: string): string;

export function publishAuthorityForVersion(version: string): 'bootstrap' | 'oidc';

export const NPM_COMMAND_TIMEOUT_MS: number;

export function hasNpmWriteCredential(
  environment?: Readonly<Record<string, string | undefined>>,
): boolean;

export function isNpmWriteCredentialKey(key: string): boolean;

export function withoutNpmWriteCredentials(
  environment?: Readonly<Record<string, string | undefined>>,
): Record<string, string | undefined>;

export function isolatedOidcNpmEnvironment(
  environment: Readonly<Record<string, string | undefined>>,
  options: {
    homeDirectory: string;
    userConfigPath: string;
    globalConfigPath: string;
    cacheDirectory: string;
  },
): Record<string, string | undefined>;

export function assertPublishAuthority(options: {
  version: string;
  mode: string | undefined;
  hasToken: boolean;
  bootstrapSession: string | undefined;
}): void;

export function assertReleaseDocumentation(options: {
  version: string;
  changelog: string;
  limitations: string;
}): void;

export function assertBootstrapRegistryState(options: {
  session: string | undefined;
  packages: ReadonlyArray<{
    name: string;
    nameExists: boolean;
    candidateState: 'absent' | 'matching';
  }>;
}): void;
