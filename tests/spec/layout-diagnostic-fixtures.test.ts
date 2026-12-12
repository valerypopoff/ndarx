import { createRequire } from 'node:module';
import { setImmediate } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { createLayoutCaseLayers, LAYOUT_CASES } from '../../benchmarks/layout-cases.mjs';

const forcedWasm = ['1', 'true'].includes((process.env.NDARX_FORCE_WASM ?? '').trim().toLowerCase());
const require = createRequire(import.meta.url);
const compiled = (name: string) => import(pathToFileURL(fileURLToPath(new URL(`../../dist/${name}.js`, import.meta.url))).href);

// These are the native diagnostic's actual compiled three entry points, not a
// fake timing backend. Forced-Wasm product runs deliberately do not load native.
describe.skipIf(forcedWasm)('compiled native layout diagnostic fixtures (correctness only)', () => {
  let stable: any, experimental: any, raw: any;
  beforeAll(async () => {
    stable = await compiled('index');
    experimental = await compiled('experimental');
    raw = require(fileURLToPath(new URL('../../index.js', import.meta.url)));
    expect(stable.tier).toBe('native');
    expect(experimental.tier).toBe('native');
    expect(experimental.add).not.toBe(raw.add);
    // The loader adds promotion/error/arena handling; this is a distinct seam.
    expect(experimental.matmul).not.toBe(raw.matmul);
  });

  for (const spec of LAYOUT_CASES) {
    it(`${spec.id}: exact logical result, full backing integrity and independent live outputs`, async () => {
      const fixture = createLayoutCaseLayers(spec, { stable, experimental, raw });
      for (const layer of fixture.layers) {
        layer.validatePair(layer.run(), layer.run());
        await setImmediate(); // Let Vitest report progress between exhaustive scans.
      }
      fixture.validateInputs();
      expect(fixture.metadata.outputPayloadBytes).toBe(spec.outputPayloadBytes);
      if (spec.operation === 'copy') {
        expect(fixture.aliases).toEqual([{
          name: 'experimental', target: 'raw', reason: 'identical shared backend array.copy method',
        }]);
      }
    }, 60_000); // Bounded full-million-element verification, not a timing gate.
  }

  it('selected-only raw and experimental-copy cases do not create stable fixtures', () => {
    const unusedStable = new Proxy({}, { get() { throw new Error('unused stable API accessed'); } });
    for (const spec of [
      LAYOUT_CASES.find((entry: any) => entry.id === 'add-1000-by-1000-contiguous'),
      LAYOUT_CASES.find((entry: any) => entry.id === 'copy-1000-contiguous'),
    ]) {
      const requestedLayers = [spec.operation === 'copy' ? 'experimental' : 'raw'];
      const fixture = createLayoutCaseLayers(spec, { stable: unusedStable, experimental, raw, requestedLayers });
      expect(fixture.layers.map((entry: any) => entry.name)).toEqual(['raw']);
      expect(fixture.metadata.inputs.map((entry: any) => entry.owner)).toEqual(['experimental/raw']);
      fixture.layers[0].validatePair(fixture.layers[0].run(), fixture.layers[0].run());
    }
  });

  it('stable handles supported strided arithmetic while retaining explicit unsupported-view and batch boundaries', () => {
    const vector = stable.fromFloat64Array(Float64Array.from({ length: 15 }, (_, index) => index), [15]);
    for (const [view, expected] of [
      [vector.getItem('1:14:2'), [2, 6, 10, 14, 18, 22, 26]],
      [vector.getItem('13:0:-2'), [26, 22, 18, 14, 10, 6, 2]],
    ]) {
      // The input view intentionally cannot be materialized through the
      // stable tolist boundary; arithmetic must nevertheless produce a dense
      // independent result with the view's logical ordering.
      expect(stable.add(view, view).tolist()).toEqual(expected);
      const copy = view.copy();
      expect(copy.sharesMemory(view)).toBe(false);
      expect(copy.tolist()).toEqual(expected.map((value: number) => value / 2));
      expect(() => view.tolist()).toThrow(/contiguous/);
      expect(() => view.reshape([7, 1])).toThrow(/contiguous/);
    }
    const matrix = stable.fromFloat64Array(
      Float64Array.from({ length: 64 * 64 }, (_, index) => index),
      [64, 64],
    ).T;
    const doubledTranspose = stable.add(matrix, matrix).tolist();
    expect(doubledTranspose).toHaveLength(64);
    expect(doubledTranspose[0]).toHaveLength(64);
    expect(doubledTranspose[0][1]).toBe(128);
    expect(doubledTranspose[1][0]).toBe(2);
    expect(stable.matmul(matrix, matrix).shape).toEqual([64, 64]);
    expect(() => matrix.copy()).not.toThrow();
    const a = stable.fromFloat64Array(new Float64Array(2 * 16 * 32), [2, 16, 32]);
    const b = stable.fromFloat64Array(new Float64Array(2 * 32 * 24), [2, 32, 24]);
    // The matching layout fixture above independently validates this documented
    // equal-batch case through stable, experimental, and raw entry points.
    expect(stable.matmul(a, b).shape).toEqual([2, 16, 24]);
    const unequalBatch = stable.fromFloat64Array(new Float64Array(32 * 24), [1, 32, 24]);
    expect(() => stable.matmul(a, unequalBatch)).toThrow(/equal batch dimensions/);
  });
});
