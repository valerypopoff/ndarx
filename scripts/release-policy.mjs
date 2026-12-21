const RECOVERY_ALPHA_VERSION = /^0\.1\.0-alpha\.[1-9]\d*$/;
export const BOOTSTRAP_ALPHA_VERSION = '0.1.0-alpha.1';
const STABLE_SEMVER_VERSION =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
const SEMVER_VERSION =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export const NPM_COMMAND_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * Candidate records deliberately use this narrower, environment-independent
 * channel check. `npmTagForReleaseVersion` also supports an explicit stable
 * confirmation for a future policy transition, which must never make a stable
 * package look like an alpha recovery candidate.
 */
export const isRecoveryAlphaVersion = (version) =>
  typeof version === 'string' && RECOVERY_ALPHA_VERSION.test(version);

export const assertRecoveryAlphaVersion = (version, label = 'release version') => {
  if (!isRecoveryAlphaVersion(version)) {
    throw new Error(
      `${label} must be a recovery alpha version matching 0.1.0-alpha.N (N >= 1)`,
    );
  }
  return version;
};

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
  if (isRecoveryAlphaVersion(version)) return 'next';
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

export const publishAuthorityForVersion = (version) => {
  if (version === BOOTSTRAP_ALPHA_VERSION) return 'bootstrap';
  if (isRecoveryAlphaVersion(version)) return 'oidc';
  if (STABLE_SEMVER_VERSION.test(version)) return 'oidc';
  throw new Error(`No publication authority is defined for ${version}`);
};

/** Identify environment keys that can carry npm-compatible write authority. */
export const isNpmWriteCredentialKey = (key) => {
  const normalized = String(key).toLowerCase();
  if (
    normalized === 'node_auth_token'
    || normalized === 'npm_token'
    || normalized === 'npm_auth_token'
  ) return true;
  if (normalized.startsWith('yarn_')) {
    return /(?:auth|token|password|ident)/.test(normalized);
  }
  if (!normalized.startsWith('npm_config_')) return false;
  if (normalized === 'npm_config_always_auth') return false;
  return /(?:auth.?token|(?:^|_)_?auth$|password$|(?:^|_)token$|(?:^|_)otp$)/.test(normalized);
};

/** Detect npm write credentials that must never accompany an OIDC release. */
export const hasNpmWriteCredential = (environment = process.env) =>
  Object.entries(environment).some(([key, value]) =>
    typeof value === 'string'
    && value.length > 0
    && isNpmWriteCredentialKey(key));

/** Copy an environment while removing every npm/Yarn write-credential shape. */
export const withoutNpmWriteCredentials = (environment = process.env) =>
  Object.fromEntries(
    Object.entries(environment).filter(([key]) => !isNpmWriteCredentialKey(key)),
  );

/**
 * Keep GitHub's OIDC request variables while isolating npm from inherited
 * user, global, project, and home-directory configuration.
 */
export const isolatedOidcNpmEnvironment = (
  environment,
  {
    homeDirectory,
    userConfigPath,
    globalConfigPath,
    cacheDirectory,
  },
) => {
  for (const [label, value] of Object.entries({
    homeDirectory,
    userConfigPath,
    globalConfigPath,
    cacheDirectory,
  })) {
    if (typeof value !== 'string' || value.length === 0) {
      throw new Error(`OIDC npm isolation requires ${label}`);
    }
  }

  const isolated = withoutNpmWriteCredentials(environment);
  const shadowedKeys = new Set([
    'home',
    'userprofile',
  ]);
  for (const key of Object.keys(isolated)) {
    const normalized = key.toLowerCase();
    if (shadowedKeys.has(normalized) || normalized.startsWith('npm_config_')) {
      delete isolated[key];
    }
  }
  return {
    ...isolated,
    HOME: homeDirectory,
    USERPROFILE: homeDirectory,
    NPM_CONFIG_CACHE: cacheDirectory,
    NPM_CONFIG_GLOBALCONFIG: globalConfigPath,
    NPM_CONFIG_REGISTRY: 'https://registry.npmjs.org/',
    NPM_CONFIG_UPDATE_NOTIFIER: 'false',
    NPM_CONFIG_USERCONFIG: userConfigPath,
  };
};

export const assertPublishAuthority = ({
  version,
  mode,
  hasToken,
  bootstrapSession,
}) => {
  const expectedMode = publishAuthorityForVersion(version);
  if (mode !== expectedMode) {
    throw new Error(
      `${version} requires ${expectedMode} publication authority, got ${mode ?? '(unset)'}`,
    );
  }

  if (mode === 'bootstrap') {
    throw new Error('alpha.1 requires a protected maintainer handoff. Direct publication is disabled');
  }

  if (hasToken) {
    throw new Error('OIDC publication rejects long-lived npm credentials');
  }
  if (bootstrapSession) {
    throw new Error('Bootstrap session state is forbidden after alpha.1');
  }
};

export const assertBootstrapRegistryState = ({ session, packages }) => {
  const present = packages.filter((entry) => entry.nameExists);
  if (session === 'start') {
    if (present.length > 0) {
      throw new Error(
        `A fresh alpha.1 bootstrap requires all package names to be absent; already present: ${present.map((entry) => entry.name).join(', ')}`,
      );
    }
    return;
  }
  if (session !== 'resume') {
    throw new Error(`Unknown bootstrap session ${session ?? '(unset)'}`);
  }
  if (present.length === 0) {
    throw new Error('A bootstrap resume requires at least one previously published package');
  }
  const invalid = present.filter((entry) => entry.candidateState !== 'matching');
  if (invalid.length > 0) {
    throw new Error(
      `Bootstrap resume found package names that do not contain the approved candidate archive: ${invalid.map((entry) => entry.name).join(', ')}`,
    );
  }
};

export const assertReleaseDocumentation = ({ version, changelog, limitations }) => {
  const beta = version === '0.1.0-beta.1';
  const escapedVersion = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const heading = new RegExp(
    `^## \\[${escapedVersion}\\] - \\d{4}-\\d{2}-\\d{2}\\s*$`,
    'm',
  ).exec(changelog);
  if (!heading) {
    throw new Error(
      `CHANGELOG.md must contain a dated "## [${version}] - YYYY-MM-DD" section`,
    );
  }
  const sectionStart = heading.index + heading[0].length;
  const nextSectionOffset = changelog.slice(sectionStart).search(/^## /m);
  const section = nextSectionOffset === -1
    ? changelog.slice(sectionStart)
    : changelog.slice(sectionStart, sectionStart + nextSectionOffset);
  if (!/^### Known limitations\s*$/m.test(section)) {
    throw new Error(`${version} changelog section must contain "### Known limitations"`);
  }
  if (beta) {
    if (!section.includes('docs/beta.md') || typeof limitations !== 'string'
        || !/^## Supported scope$/m.test(limitations) || !/^## Rollback and recovery$/m.test(limitations)) {
      throw new Error('Beta changelog and support policy must link docs/beta.md and define support and recovery');
    }
    return;
  }
  if (!/docs\/alpha-limitations\.md|alpha-limitations\.md/.test(section)) {
    throw new Error(`${version} changelog limitations must link to docs/alpha-limitations.md`);
  }
  if (
    typeof limitations !== 'string'
    || limitations.length < 500
    || !/^# Alpha limitations\s*$/m.test(limitations)
    || !/^## Dtypes\s*$/m.test(limitations)
    || !/^## Runtime and platform\s*$/m.test(limitations)
  ) {
    throw new Error('docs/alpha-limitations.md is missing required dtype/runtime release content');
  }
};
