/**
 * P1 milestone benchmark coverage:
 * - Reductions: nanquantile/nanvar/nancumsum/histogram_bin_edges
 * - Linalg: matrix_power/svdvals/vdot
 * - FFT: fftshift/hfft
 * - Random: exponential/standard_t/multivariate_normal + Generator helpers
 */
import { bench, describe } from 'vitest';
import {
  array,
  default_rng,
  fftshift,
  hfft,
  histogram_bin_edges,
  linalg,
  nancumsum,
  nanquantile,
  nanvar,
  random,
  vdot,
} from '../js/experimental.js';

const arr1m = array(
  Array.from({ length: 200_000 }, (_, i) => (i % 97 === 0 ? Number.NaN : i % 1024)),
  [200_000],
);
const arr2d = array(
  Array.from({ length: 200_000 }, (_, i) => (i % 53 === 0 ? Number.NaN : i % 1000)),
  [1000, 200],
);
const arrHist = array(
  Array.from({ length: 20_000 }, (_, i) => (i % 37 === 0 ? Number.NaN : i % 4096)),
  [20_000],
);
const mat4 = array([1, 2, 0, 0, 1, 0, 0, 0, 1], [3, 3]);
const matSvd = array(
  Array.from({ length: 128 * 64 }, (_, i) => Math.sin(i * 0.01)),
  [128, 64],
);
const vecA = array(Array.from({ length: 50_000 }, (_, i) => i % 17), [50_000]);
const vecB = array(Array.from({ length: 50_000 }, (_, i) => i % 19), [50_000]);
const fftInput = array(Array.from({ length: 1 << 12 }, (_, i) => Math.sin(i * 0.01)), [1 << 12]);
const hermitianPacked = array(
  Array.from({ length: (1 << 12) / 2 + 1 }, (_, i) => Math.cos(i * 0.02)),
  [(1 << 12) / 2 + 1],
);

describe('P1 reductions', () => {
  bench('nanquantile_200K_q50', () => {
    nanquantile(arr1m, 0.5);
  });

  bench('nanvar_axis_2d', () => {
    nanvar(arr2d, { axis: 1 });
  });

  bench('nancumsum_200K', () => {
    nancumsum(arr1m);
  });

  bench('histogram_bin_edges_20K_sturges', () => {
    histogram_bin_edges(arrHist, 'sturges');
  });

  bench('histogram_bin_edges_20K_auto', () => {
    histogram_bin_edges(arrHist, 'auto');
  });
});

describe('P1 linalg', () => {
  bench('matrix_power_3x3_exp32', () => {
    linalg.matrix_power(mat4, 32);
  });

  bench('svdvals_128x64', () => {
    linalg.svdvals(matSvd);
  });

  bench('vdot_50K', () => {
    vdot(vecA, vecB);
  });
});

describe('P1 fft', () => {
  bench('fftshift_4K', () => {
    fftshift(fftInput);
  });

  bench('hfft_4K_from_packed', () => {
    hfft(hermitianPacked, 1 << 12);
  });
});

describe('P1 random', () => {
  random.seed(42);
  const rng = default_rng(42);
  const mean = array([0, 1, -1], [3]);
  const cov = array([1, 0.2, 0, 0.2, 2, 0.1, 0, 0.1, 1.5], [3, 3]);
  const permutedInput = array(Array.from({ length: 8_000 }, (_, i) => i), [2_000, 4]);

  bench('random.exponential_100K', () => {
    random.exponential(2, [100_000]);
  });

  bench('random.standard_t_100K', () => {
    random.standard_t(5, [100_000]);
  });

  bench('random.multivariate_normal_10Kx3', () => {
    random.multivariate_normal(mean, cov, [10_000]);
  });

  bench('Generator.bytes_100K', () => {
    rng.bytes(100_000);
  });

  bench('Generator.permuted_2Kx4', () => {
    rng.permuted(permutedInput, 0);
  });
});
