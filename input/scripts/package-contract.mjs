export const NATIVE_BINARY_NAME = 'ndarx';

export const NODE_ENGINE_RANGE = '>=22 <23 || >=24 <25 || >=26 <27';
export const SUPPORTED_NODE_MAJORS = Object.freeze([22, 24, 26]);

export const nodeVersionSatisfiesContract = (version) => {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(version));
  return match !== null && SUPPORTED_NODE_MAJORS.includes(Number(match[1]));
};

// These are deliberately narrow alpha floors. Each value is tied to a retained
// package job in release.yml rather than inferred from N-API compatibility.
export const RUNTIME_FLOORS = Object.freeze({
  darwin: Object.freeze({
    minimum: 'macOS 15',
    architectures: Object.freeze(['arm64', 'x64']),
    runners: Object.freeze(['macos-15', 'macos-15-intel']),
  }),
  windows: Object.freeze({
    minimum: 'Windows 11 24H2 or Windows Server 2025',
    architectures: Object.freeze(['x64']),
    runners: Object.freeze(['windows-2025']),
  }),
  glibc: Object.freeze({
    minimum: 'glibc 2.36 (Debian 12)',
    family: 'glibc',
    versionPrefix: '2.36',
    distro: Object.freeze({ id: 'debian', versionPrefix: '12' }),
    architectures: Object.freeze(['arm64', 'x64']),
    images: Object.freeze({
      22: 'node:22-bookworm@sha256:a25c9934ff6382cd4f08b6bc26c82bf4ea69b1e6f8dabfb2ead457374127c365',
      24: 'node:24-bookworm@sha256:392e1e23f34da768d8d1f4e502b64f200d3be3465934d4b7930f57d7e2fc1989',
      26: 'node:26-bookworm@sha256:46b1474ea201f33d5e7e48161021d9951de265d886ec0e638ebfb430ac3e84be',
    }),
  }),
  musl: Object.freeze({
    minimum: 'musl 1.2.6 (Alpine 3.24)',
    family: 'musl',
    versionPrefix: '1.2.6',
    distro: Object.freeze({ id: 'alpine', versionPrefix: '3.24' }),
    architectures: Object.freeze(['arm64', 'x64']),
    images: Object.freeze({
      22: 'node:22-alpine@sha256:16e22a550f3863206a3f701448c45f7912c6896a62de43add43bb9c86130c3e2',
      24: 'node:24-alpine@sha256:a0b9bf06e4e6193cf7a0f58816cc935ff8c2a908f81e6f1a95432d679c54fbfd',
      26: 'node:26-alpine3.24@sha256:dd6f241b9c59c6b93629e3b597f4581a834bce342b9834a68cd6cb264abe113f',
    }),
  }),
});

export const DIRECT_PUBLISH_GUARD =
  'node -e "console.error(\'Refusing direct npm publish. Only the protected candidate-promotion workflow may publish validated retained archives.\'); process.exit(1)"';

export const FORBIDDEN_INSTALL_LIFECYCLE_SCRIPTS = Object.freeze([
  'preinstall',
  'install',
  'postinstall',
]);

export const assertNoInstallLifecycleScripts = (
  packageManifest,
  label = 'package manifest',
) => {
  const scripts = packageManifest?.scripts;
  if (!scripts || typeof scripts !== 'object' || Array.isArray(scripts)) return;
  const forbidden = FORBIDDEN_INSTALL_LIFECYCLE_SCRIPTS.filter((name) =>
    Object.hasOwn(scripts, name));
  if (forbidden.length > 0) {
    throw new Error(
      `${label} must not define install lifecycle scripts: ${forbidden.join(', ')}`,
    );
  }
};

// Platform packages contain statically linked Rust dependencies and are
// independently downloadable artifacts. Keep their redistributed legal
// material identical to the signed-off root release metadata.
export const PLATFORM_LEGAL_FILES = Object.freeze([
  'THIRD_PARTY_NOTICES.md',
  'sbom.spdx.json',
]);

export const PLATFORM_PACKAGES = Object.freeze([
  { target: 'darwin-arm64', os: 'darwin', arch: 'arm64' },
  { target: 'darwin-x64', os: 'darwin', arch: 'x64' },
  { target: 'linux-arm64-gnu', os: 'linux', arch: 'arm64', libc: 'glibc' },
  { target: 'linux-arm64-musl', os: 'linux', arch: 'arm64', libc: 'musl' },
  { target: 'linux-x64-gnu', os: 'linux', arch: 'x64', libc: 'glibc' },
  { target: 'linux-x64-musl', os: 'linux', arch: 'x64', libc: 'musl' },
  { target: 'win32-x64-msvc', os: 'win32', arch: 'x64' },
]);

export const platformPackageName = (rootPackageName, target) =>
  `${rootPackageName}-${target}`;

export const platformOptionalDependencies = (rootPackageName, version) =>
  Object.fromEntries(
    PLATFORM_PACKAGES.map(({ target }) => [
      platformPackageName(rootPackageName, target),
      version,
    ]),
  );

const sortedStringEntries = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const entries = Object.entries(value);
  if (entries.some(([, entryValue]) => typeof entryValue !== 'string')) return undefined;
  return entries.sort(([left], [right]) => left.localeCompare(right));
};

const sameStringEntries = (left, right) =>
  left !== undefined && right !== undefined && JSON.stringify(left) === JSON.stringify(right);

// Package manifests are JSON objects, so their declaration order is not part of
// the contract. Compare the complete string-valued maps structurally wherever
// a root package declares the platform optional dependencies.
export const platformOptionalDependenciesMatch = (actualOptionals, expectedOptionals) =>
  sameStringEntries(
    sortedStringEntries(actualOptionals),
    sortedStringEntries(expectedOptionals),
  );

// npm keeps a second root manifest in lockfileVersion 3. It must retain the
// exact optional platform versions from package.json: stale metadata can make
// clean installs resolve a different release contract than the packed root.
export const assertLockfileRootPlatformOptionals = (packageLock, expectedOptionals) => {
  const actualEntries = sortedStringEntries(packageLock?.packages?.['']?.optionalDependencies);
  const expectedEntries = sortedStringEntries(expectedOptionals);
  if (!actualEntries) {
    throw new Error(
      'package-lock.json packages[""].optionalDependencies must be a string-valued object',
    );
  }
  if (!expectedEntries) {
    throw new Error('Expected platform optionalDependencies must be a string-valued object');
  }
  if (!sameStringEntries(actualEntries, expectedEntries)) {
    throw new Error(
      'package-lock.json root optionalDependencies must exactly match the platform package contract',
    );
  }
  for (const { target, os, arch, libc } of PLATFORM_PACKAGES) {
    const name = platformPackageName(packageLock.packages[''].name, target);
    const entry = packageLock.packages[`node_modules/${name}`];
    if (!entry || entry.version !== expectedOptionals[name]
        || entry.optional !== true
        || JSON.stringify(entry.os) !== JSON.stringify([os])
        || JSON.stringify(entry.cpu) !== JSON.stringify([arch])
        || JSON.stringify(entry.libc) !== JSON.stringify(libc ? [libc] : undefined)) {
      throw new Error(`package-lock.json must contain matching optional platform entry ${name}`);
    }
  }
};

export const nativeBinaryName = (target) =>
  `${NATIVE_BINARY_NAME}.${target}.node`;

export const currentPlatformTarget = () => {
  if (process.platform === 'darwin') return `darwin-${process.arch}`;
  if (process.platform === 'win32') return `win32-${process.arch}-msvc`;
  if (process.platform === 'linux') {
    const glibc = process.report?.getReport?.().header?.glibcVersionRuntime;
    return `linux-${process.arch}-${glibc ? 'gnu' : 'musl'}`;
  }
  return `${process.platform}-${process.arch}`;
};
