import { assertBootstrapRegistryState, assertDistTagNotDowngraded, publishAuthorityForVersion } from './release-policy.mjs';

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// Read the package document once. npm view without a version implicitly selects
// latest, which need not exist for a prerelease-only package.
export async function planPublication(packages, { registry, version, npmTag, authorityMode, bootstrapSession }) {
  if (authorityMode !== publishAuthorityForVersion(version)) throw new Error('Unexpected publication authority');
  const states = [];
  const plan = [];
  for (const entry of packages) {
    const { name, integrity } = entry;
    const metadata = await registry.getPackageMetadata(name, { allowMissing: true });
    if (metadata === undefined) {
      if (authorityMode !== 'bootstrap') throw new Error(`OIDC requires existing package ${name}`);
      plan.push({ entry, action: 'publish' });
      states.push({ name, nameExists: false, candidateState: 'absent' });
      continue;
    }
    const tags = metadata?.['dist-tags'];
    const versions = metadata?.versions;
    if (!record(metadata) || metadata.error || metadata.name !== name || metadata.time?.unpublished ||
        !record(tags) || !record(versions) || !Object.keys(versions).length ||
        Object.entries(versions).some(([v, item]) => item?.name !== name || item.version !== v)) {
      throw new Error(`Invalid npm package metadata for ${name}`);
    }
    const currentVersion = tags[npmTag];
    if (currentVersion !== undefined) {
      if (typeof currentVersion !== 'string' || !Object.hasOwn(versions, currentVersion)) {
        throw new Error(`Invalid ${npmTag} tag for ${name}`);
      }
      assertDistTagNotDowngraded({ candidateVersion: version, currentVersion, packageName: name, npmTag });
    }
    const exists = Object.hasOwn(versions, version);
    if (exists && (!integrity || versions[version].dist?.integrity !== integrity)) {
      throw new Error(`Refusing to overwrite ${name}@${version}: retained archive mismatch`);
    }
    states.push({ name, nameExists: true, candidateState: exists ? 'matching' : 'absent' });
    const action = !exists ? 'publish' : currentVersion === version ? 'skip' : 'retag';
    plan.push({ entry, action });
  }
  if (authorityMode === 'bootstrap') {
    assertBootstrapRegistryState({ session: bootstrapSession, packages: states });
  }
  return plan;
}
