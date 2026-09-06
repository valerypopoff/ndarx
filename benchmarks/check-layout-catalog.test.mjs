import assert from 'node:assert/strict';
import test from 'node:test';
import { LAYOUT_CASES, LAYOUT_FIXTURE_ID, LAYOUT_CONTRACT_VERSION } from './layout-cases.mjs';
import { main, validateCoreLayoutCatalog } from './check-layout-catalog.mjs';

const original = () => ({ contractVersion: LAYOUT_CONTRACT_VERSION, fixtureId: LAYOUT_FIXTURE_ID, cases: structuredClone(LAYOUT_CASES) });
test('core catalog parity includes every ordered operation, shape, layout and payload contract', () => {
  assert.equal(validateCoreLayoutCatalog(JSON.stringify(original())), 90);
  for (const edit of [(value) => { value.cases.pop(); }, (value) => { value.cases.reverse(); },
    (value) => { value.fixtureId = 'old'; }, (value) => { value.cases[0].aShape[0] += 1; },
    (value) => { value.cases[0].outputPayloadBytes += 8; }]) {
    const value = original(); edit(value); assert.throws(() => validateCoreLayoutCatalog(JSON.stringify(value)));
  }
  assert.throws(() => validateCoreLayoutCatalog('x'.repeat(1024 * 1024 + 1)), /1 MiB/);
});
test('catalog launcher is bounded and runs only --list, never a timing profile', async () => {
  const run = async (command, args, options) => {
    assert.equal(command, 'cargo');
    assert.deepEqual(args, ['run', '--quiet', '--locked', '-p', 'ndarx-core', '--example', 'layout_matmul', '--', '--list']);
    assert.equal(options.timeout, 180000); assert.equal(options.maxBuffer, 1024 * 1024);
    return { status: 0, signal: null, stdout: JSON.stringify(original()) };
  };
  assert.equal(await main([], { run }), 90);
  await assert.rejects(main(['--iterations', '1'], { run }), /no arguments/);
  await assert.rejects(main([], { run: async () => ({ status: 1, signal: null, stdout: JSON.stringify(original()) }) }), /child failed/);
});
