import { expect, it } from 'vitest';
import { removeOffset } from '../../examples/recipes/filter.js';

it('centers finite frames without losing small residuals or overflowing the sum', () => {
  const max = Number.MAX_VALUE, tiny = Number.MIN_VALUE, offset = 2 ** 53;
  const cases = [
    [[max, max, max], [0, 0, 0]],
    [[offset, offset + 2], [-1, 1]],
    [[-offset, -offset - 2], [1, -1]],
    [[max, max, -max, -max], [max, max, -max, -max]],
    [[max, 3, -max], [max, 2, -max]],
    [[tiny, 3 * tiny], [-tiny, tiny]],
    [[0, 0, 0, 0], [0, 0, 0, 0]],
  ];
  for (const [values, expected] of cases) {
    const frame = Float64Array.from(values);
    const out = new Float64Array(frame.length);
    expect(removeOffset(frame, out)).toBe(out);
    expect(out).toEqual(Float64Array.from(expected));
    expect(frame).toEqual(Float64Array.from(values));
  }
});

it('rejects invalid frames before writing and recovers with the same output', () => {
  const max = Number.MAX_VALUE;
  const out = Float64Array.of(1, 2, 3);
  for (const bad of [[1, NaN, 2], [Infinity, 1, 2], [-max, max, max], [1]]) {
    expect(() => removeOffset(Float64Array.from(bad), out)).toThrow(RangeError);
  }
  expect(() => removeOffset(out, out)).toThrow(RangeError);
  expect(out).toEqual(Float64Array.of(1, 2, 3));
  expect(removeOffset(Float64Array.of(1, 2, 3), out)).toEqual(Float64Array.of(-1, 0, 1));
});
