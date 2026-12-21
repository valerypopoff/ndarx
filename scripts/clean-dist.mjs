import { rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, 'dist');
const generatedBuildIdentity = resolve(root, 'js', 'build-identity.ts');

rmSync(dist, { recursive: true, force: true });
// A failed build must not let a later bare `tsc` reuse a stale source identity.
rmSync(generatedBuildIdentity, { force: true });
