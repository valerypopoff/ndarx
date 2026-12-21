// Compare all three implementations on the same diagnostic consumer.
// Each observation gets its own process, with no forced collection.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const [, , consumer] = process.argv;
assert.ok(consumer, 'Usage: node tests/support/compare-normalization-memory.mjs <consumer>');
const script = fileURLToPath(new URL('./normalization-memory.mjs', import.meta.url));
const env = { ...process.env, RAYON_NUM_THREADS: '1', OMP_NUM_THREADS: '1', MKL_NUM_THREADS: '1',
  OPENBLAS_NUM_THREADS: '1', NUMEXPR_NUM_THREADS: '1', VECLIB_MAXIMUM_THREADS: '1', BLIS_NUM_THREADS: '1' };
const modes = ['fresh', 'fused', 'inplace'];
const observations = [];
for (const tier of ['native', 'wasm']) {
  env.NDARX_FORCE_WASM = tier === 'wasm' ? '1' : '';
  for (const dtype of ['float32', 'float64']) {
    for (const layout of ['whole', 'slice']) {
      let reference;
      const rounds = tier === 'native' ? 3 : 1;
      for (let round = 0; round < rounds; round++) {
        for (let i = 0; i < modes.length; i++) {
          const mode = modes[(round + i) % modes.length];
          const args = [script, consumer, dtype, mode, layout, tier];
          const row = JSON.parse(execFileSync(process.execPath, args, { env, encoding: 'utf8', timeout: 120_000 }));
          assert.equal(row.diagnostic, true);
          const result = [row.flavor, row.input, row.statistics, row.normalized, row.output, row.checked];
          reference ??= result;
          assert.deepEqual(result, reference, [tier, dtype, layout, round, mode].join(' '));
          observations.push(row);
        }
      }
    }
  }
}
console.log(JSON.stringify(observations, null, 2));
