const RECOVERY_ALPHA_VERSION = /^0\.1\.0-alpha\.[1-9]\d*$/;
const STABLE_SEMVER_VERSION =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
const SEMVER_VERSION =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

const parseSemver = (version) => {
  const match = SEMVER_VERSION.exec(version);
  if (!match) throw new Error(`Invalid SemVer version ${version}`);
  const prerelease = match[4]?.split('.') ?? null;
  if (
    prerelease?.some(
      (identifier) => /^\d+$/.test(identifier) && identifier.length > 1 && identifier.startsWith('0'),
    )
  ) {
    throw new Error(`Invalid SemVer version ${version}: numeric prerelease identifiers cannot have leading zeroes`);
  }
  return {
    core: [BigInt(match[1]), BigInt(match[2]), BigInt(match[3])],
    prerelease,
  };
};

export const compareSemver = (leftVersion, rightVersion) => {
  const left = parseSemver(leftVersion);
  const right = parseSemver(rightVersion);
  for (let index = 0; index < left.core.length; index++) {
    if (left.core[index] < right.core[index]) return -1;
    if (left.core[index] > right.core[index]) return 1;
  }
  if (left.prerelease === null) return right.prerelease === null ? 0 : 1;
  if (right.prerelease === null) return -1;
  const length = Math.max(left.prerelease.length, right.prerelease.length);
  for (let index = 0; index < length; index++) {
    const leftIdentifier = left.prerelease[index];
    const rightIdentifier = right.prerelease[index];
    if (leftIdentifier === undefined) return -1;
    if (rightIdentifier === undefined) return 1;
    if (leftIdentifier === rightIdentifier) continue;
    const leftNumeric = /^\d+$/.test(leftIdentifier);
    const rightNumeric = /^\d+$/.test(rightIdentifier);
    if (leftNumeric && rightNumeric) {
      return BigInt(leftIdentifier) < BigInt(rightIdentifier) ? -1 : 1;
    }
    if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1;
    return leftIdentifier < rightIdentifier ? -1 : 1;
  }
  return 0;
};

export const assertDistTagNotDowngraded = ({
  candidateVersion,
  currentVersion,
  packageName,
  npmTag,
}) => {
  if (compareSemver(candidateVersion, currentVersion) < 0) {
    throw new Error(
      `Refusing to move ${packageName}'s ${npmTag} tag backward from ${currentVersion} to ${candidateVersion}`,
    );
  }
};

export const npmTagForReleaseVersion = (
  version,
  stableConfirmation = process.env.NDARX_STABLE_RELEASE_CONFIRMED,
) => {
  if (RECOVERY_ALPHA_VERSION.test(version)) return 'next';
  if (STABLE_SEMVER_VERSION.test(version)) {
    if (stableConfirmation === version) return 'latest';
    throw new Error(
      `Refusing stable publication of ${version}. ` +
        'The recovery release line is 0.1.0-alpha.N; see docs/releasing.md for the version-specific stable-release gate.',
    );
  }
  throw new Error(
    `Refusing publication of ${version}. ` +
      'The recovery release channel accepts only 0.1.0-alpha.N versions starting at alpha.1.',
  );
};
