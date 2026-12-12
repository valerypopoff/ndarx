/**
 * Benchmarks: Current reduction throughput at large sizes (C.1)
 *
 * Measures the current adaptive sumAll, meanAll, minAll, and maxAll kernels.
 * A native build with multiple Rayon workers may use parallel reduction above
 * its operation-specific threshold; a one-worker or unsupported path remains
 * scalar. This file does not claim to compare parallel and scalar kernels.
 *
 * Fixtures are created only for selected cases, outside warmup/run timing,
 * and shared by kind/size for this file, as in the original inventory.
 * A selected 100M case still needs 800 MB; selecting 1M must not allocate it. This lazy setup
 * differs from the old eagerly allocated inventory.
 */
import { bench, describe } from 'vitest';
import { ones, arange } from '../js/experimental.js';

import { registerReductionBenchmarks } from './register-reductions.js';

registerReductionBenchmarks({ describe, bench, ones, arange });
