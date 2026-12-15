import assert from 'node:assert/strict';
import { dirname } from 'node:path';
import { assertPublicationArchive } from '../../../scripts/publish-archive-snapshot.mjs';
import { inspectNpmArchiveBytes } from '../../../scripts/npm-archive.mjs';
import { DIRECT_PUBLISH_GUARD, PLATFORM_PACKAGES, platformPackageName } from '../../../scripts/package-contract.mjs';

const family = ['ndarx', ...PLATFORM_PACKAGES.map(({target}) => platformPackageName('ndarx', target))];

// Read once. The manifest, listing and upload must all describe the same buffer.
export async function retained(spec, ignoreScripts, tag) {
  assert.ok(spec.type === 'file' && spec.fetchSpec.endsWith('.tgz'), 'expected a retained .tgz');
  assert.equal(ignoreScripts, true, 'lifecycle scripts must be disabled');
  assert.equal(tag, 'next');
  const sha256 = process.env.NDARX_ARCHIVE_SHA256;
  assert.match(sha256, /^[a-f0-9]{64}$/, 'expected approved archive digest');
  const tarballData = await assertPublicationArchive({
    tarball: spec.fetchSpec, name: 'retained npm package', sha256,
  }, dirname(spec.fetchSpec));
  const {packageManifest: manifest} = inspectNpmArchiveBytes(tarballData);
  assert.ok(family.includes(manifest.name) && !manifest.private && !manifest.publishConfig);
  assert.match(manifest.version, /^0\.1\.0-alpha\.[1-9]\d*$/);
  assert.equal(manifest.scripts?.prepublishOnly, DIRECT_PUBLISH_GUARD);
  return {manifest, tarballData};
}
