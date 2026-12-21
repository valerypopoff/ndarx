import assert from 'node:assert/strict';
import { nanToNumWithCounts, rmsColumns } from 'ndarx';

// Two accelerometer channels per frame. The device clips at +/-16 g.
const samples = Float32Array.of(3, NaN, 4, Infinity, 0, -Infinity, 0, 0);
const width = 2;
const out = new Float32Array(samples.length);
const limits = { nan: 0, posinf: 16, neginf: -16 };

const report = nanToNumWithCounts(samples, width, limits, out);
assert.equal(report.values, out);
assert.equal(report.nanCount, 1);
assert.equal(report.posinfCount, 1);
assert.equal(report.neginfCount, 1);
// Counts above are per sample. A row with both signs counts only once here.
assert.equal(report.infiniteRows, 2);

// Reduce before reusing out. The two RMS values have their own storage.
const levels = rmsColumns(report.values, width);
nanToNumWithCounts(new Float32Array(samples.length), width, limits, out);
assert.deepEqual(levels, Float32Array.of(2.5, Math.sqrt(128)));
const { nanCount, posinfCount, neginfCount, infiniteRows } = report;
console.log('repair | RMS in g', levels, { nanCount, posinfCount, neginfCount, infiniteRows });
