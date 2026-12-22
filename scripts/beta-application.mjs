import assert from 'node:assert/strict';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import recipes from '../examples/recipes/run.cjs';
import { applicationExpectations } from './beta-policy.mjs';
import { alphaWorkflowSmokeSource } from './alpha-workflow-smoke.mjs';
import { copyConsumerExamples, run, runConsumerSuites } from './packed-consumer.mjs';

const root = resolve(import.meta.dirname, '..');
const compiler = join(root, 'node_modules/typescript/bin/tsc');

export function installedApplication(cwd, env, tier, revision) {
  const exec = args => run(process.execPath, args, { cwd, env, capture: true });
  const readme = readFileSync(join(cwd,'node_modules/ndarx/README.md'), 'utf8').replaceAll('\r\n','\n');
  assert.equal(readme, readFileSync(join(root,'README.md'), 'utf8').replaceAll('\r\n','\n'));
  assert.match(readme, /^npm install --save-exact ndarx@0\.1\.0-beta\.1$/m);
  const example = readme.match(/```js\n([\s\S]+?)\n```/)[1];
  writeFileSync(join(cwd, 'readings.mjs'), example);
  assert.equal(exec(['readings.mjs']).trim(), tier + ' 20');
  writeFileSync(join(cwd, 'readings.ts'), example);
  const common = readFileSync(join(root, 'docs/getting-started.md'),'utf8').replaceAll('\r\n','\n')
    .match(/```js\n([\s\S]+?)\n```/)[1];
  writeFileSync(join(cwd, 'readings.cjs'), common);
  assert.equal(exec(['readings.cjs']).replaceAll('\r\n','\n').trim(), '20\n' + tier);
  exec(['-e', alphaWorkflowSmokeSource({ expectedTier: tier, expectedBuildIdentity: revision })]);
  const names = Object.keys(recipes);
  const expected = applicationExpectations(revision);
  assert.equal(names.length, expected.recipes);
  for (const name of names) copyFileSync(join(root, 'examples/recipes',name+'.ts'), join(cwd, name+'.ts'));
  exec([compiler, '--strict', '--target','ES2022','--module','NodeNext','--outDir','dist',
    'readings.ts', ...names.map(n => n+'.ts')]);
  assert.equal(exec(['dist/readings.js']).trim(), tier + ' 20');
  for (const name of names) {
    const text = run(process.execPath, ['dist/'+name+'.js'], { cwd, env: {...env, NDARX_EXPECT_TIER:tier}, capture:true });
    assert.ok(text.includes(name + ' |'), name);
  }
  copyConsumerExamples(root, cwd);
  const counts = [];
  runConsumerSuites(cwd, {...env, NDARX_EXPECT_TIER:tier}, (log, output) => {
    counts.push(Number(output.match(/^# pass (\d+)/m)?.[1]));
  });
  assert.deepEqual(counts, expected.counts);
  const observed = exec([join(root, 'tests/support/check-observed-regression.mjs'),cwd]);
  assert.match(observed, /40 held-out predictions/);
  return { tier, examples: ['esm','commonjs','typescript'], recipes: names.length, counts, observed: observed.trim() };
}
