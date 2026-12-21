// Run against the installed client, with the independent reference from this checkout.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkModel } from './array-reference.mjs';

const client = resolve(process.argv[2], 'array-apps/regression.mjs');
const { fitPowerModel } = await import(pathToFileURL(client));
const rows = JSON.parse(readFileSync(new URL('./worker-observations.json', import.meta.url), 'utf8'));
assert.equal(rows.length, 120);
assert.ok(rows.every(([count, ms], i) => count === (i % 2 ? 1000000 : 100000) && Number.isFinite(ms) && ms > 0));
const x = Float64Array.from(rows, row => row[0]);
const y = Float64Array.from(rows, row => row[1]);
const train = [x.subarray(0, 80), y.subarray(0, 80)];
const holdout = [x.subarray(80), y.subarray(80)];
const original = [x.slice(), y.slice()];
const model = fitPowerModel(...train);
assert.throws(() => model.run(holdout[0], new Float64Array(40).fill(NaN)), /finite/);
const result = model.run(...holdout);
assert.deepEqual([x, y], original);
const verify = output => checkModel([...train, ...holdout], output);
verify(result);
const wrong = result.predictions.slice();
wrong[wrong.length - 1] += 1;
assert.throws(() => verify({ ...result, predictions: wrong }), assert.AssertionError);
console.log('Observed worker regression, 40 held-out predictions, RMSE (ms)', result.rmse);
