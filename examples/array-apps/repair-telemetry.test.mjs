import test from 'node:test';
import assert from 'node:assert/strict';
import * as np from 'ndarx';
import { repairTelemetry } from './repair-telemetry.mjs';

for (const Type of [Float32Array, Float64Array]) {
  test(Type.name + ' counts saturated frames once and keeps saved repairs independent', () => {
    const input = Type.of(Infinity, -Infinity, NaN, -0);
    const saved = repairTelemetry(np, input, 2);
    const out = new Type(4);
    assert.equal(repairTelemetry(np, input, 2, out).samples, out);
    assert.deepEqual(out, saved.samples);
    repairTelemetry(np, new Type(4), 2, out);
    assert.deepEqual(saved, { samples: Type.of(16, -16, 0, -0), high: 1, low: 1, missing: 1, saturatedFrames: 1 });
    assert.deepEqual(input, Type.of(Infinity, -Infinity, NaN, -0));
  });
}
