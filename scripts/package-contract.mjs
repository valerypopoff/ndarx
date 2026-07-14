export const NATIVE_BINARY_NAME = 'ndarx';

export const DIRECT_PUBLISH_GUARD =
  'node -e "console.error(\'Refusing direct npm publish. Use npm run release:publish -- release-packages so only validated retained archives are published.\'); process.exit(1)"';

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
