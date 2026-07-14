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
