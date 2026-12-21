import assert from 'node:assert/strict';

function close(value, target, absolute, relative) {
  assert.ok(Number.isFinite(value) && Math.abs(value - target) <= absolute + relative * Math.abs(target),
    `expected ${target}, received ${value}`);
}

export function checkSignal(samples, result) {
  assert.ok(result.amplitudes instanceof Float64Array);
  assert.equal(result.amplitudes.length, 25);
  assert.equal(result.bin, 15);
  assert.equal(result.hz, 60);
  for (let k = 8; k <= 32; k++) {
    let real = 0, imaginary = 0;
    for (let t = 0; t < samples.length; t++) {
      const phase = -2 * Math.PI * ((t * k) % samples.length) / samples.length;
      real += samples[t] * Math.cos(phase);
      imaginary += samples[t] * Math.sin(phase);
    }
    close(result.amplitudes[k - 8], 2 * Math.hypot(real, imaginary) / samples.length, 1e-10, 1e-10);
  }
}

export function checkImage({ pixels, width, height }, result) {
  assert.deepEqual([result.width, result.height, result.order], [width, height, 'RGB']);
  assert.ok(result.pixels instanceof Uint8ClampedArray);
  assert.equal(result.pixels.length, width * height * 3);
  assert.notEqual(result.pixels.buffer, pixels.buffer);
  for (let i = 0; i < pixels.length; i += 3) {
    const red = pixels[i], green = pixels[i + 1], blue = pixels[i + 2];
    const expected = Uint8ClampedArray.of(red + (red - green) / 8, green, blue + (blue - green) / 16);
    for (let c = 0; c < 3; c++) assert.equal(result.pixels[i + c], expected[c]);
  }
}

export function checkModel([x, y, testX, testY], result) {
  // Pair differences give the slope independently of the centered dot products.
  let xy = 0, xx = 0;
  for (let i = 0; i < x.length; i++) {
    for (let j = 0; j < i; j++) {
      xy += (x[i] - x[j]) * (y[i] - y[j]);
      xx += (x[i] - x[j]) ** 2;
    }
  }
  const slope = xy / xx;
  const intercept = y.reduce((s, v, i) => s + v - slope * x[i], 0) / x.length;
  const compare = (value, target) => close(value, target, 1e-9, 1e-11);
  compare(result.slope, slope);
  compare(result.intercept, intercept);
  for (const v of [result.predictions, result.residuals]) {
    assert.ok(v instanceof Float64Array);
    assert.equal(v.length, testX.length);
  }
  let total = 0;
  for (let i = 0; i < testX.length; i++) {
    const expected = slope * testX[i] + intercept;
    compare(result.predictions[i], expected);
    compare(result.residuals[i], testY[i] - expected);
    total += (testY[i] - expected) ** 2;
  }
  compare(result.rmse, Math.sqrt(total / testX.length));
}
