import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { join } from 'node:path';
import { run } from './packed-consumer.mjs';

export function bundle(directory, format) {
  const file = format === 'esm' ? 'index.mjs' : 'index.cjs';
  const entry = join(import.meta.dirname, '../examples/deployment/handler.ts');
  const result = buildSync({
    entryPoints: [entry], outfile: join(directory, file), format,
    bundle: true, platform: 'node', target: 'node22', external: ['ndarx'],
    metafile: true, logLevel: 'silent',
  });
  assert.deepEqual(result.warnings, []);
  assert.ok(Object.values(result.metafile.outputs).some(output =>
    output.imports.some(dep => dep.external && dep.path === 'ndarx')));
  return file;
}

export function checkBundles(directory, tier, env) {
  for (const format of ['esm', 'cjs']) {
    const file = bundle(directory, format);
    const source = `
      import assert from 'node:assert/strict';
      import { handler } from './${file}';
      assert.deepEqual(await handler({query:[]}), {error:'INVALID'});
      const result = await handler({query:[1,-1,2]});
      assert.deepEqual(result.scores, [5,11]);
      console.log(result.runtime.backend.tier);
    `;
    const output = run(process.execPath, ['--input-type=module', '-e', source],
      { cwd: directory, capture: true, env: { ...env, REQUIRE_NATIVE: tier === 'native' ? '1' : '0' } });
    assert.equal(output.trim(), tier);
    if (tier === 'wasm') {
      run(process.execPath, ['--input-type=module', '-e', `
        import assert from 'node:assert/strict';
        await assert.rejects(import('./${file}'), /requires the native ndarx backend/);
      `], { cwd: directory, env: { ...env, REQUIRE_NATIVE: '1' } });
    }
  }
}
