"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * Benchmarks: Reduction operations at various array sizes.
 *
 * Covers: sum, mean, min, max, argmin, argmax, prod (full + axis)
 * Sizes: 1K, 100K, 10M elements
 */
const vitest_1 = require("vitest");
const index_js_1 = require("../js/index.js");
const sizes = [1_000, 100_000, 10_000_000];
const labels = ['1K', '100K', '10M'];
const arrs1d = sizes.map((n) => (0, index_js_1.arange)(n));
// 2D arrays for axis reductions (only up to 100K to avoid excessive memory)
const arr2d_small = (0, index_js_1.array)(Array.from({ length: 1000 }, (_, i) => i), [100, 10]);
const arr2d_med = (0, index_js_1.array)(Array.from({ length: 100_000 }, (_, i) => i), [1000, 100]);
(0, vitest_1.describe)('Reduction — sumAll', () => {
    for (let i = 0; i < sizes.length; i++) {
        (0, vitest_1.bench)(labels[i], () => {
            arrs1d[i].sumAll();
        });
    }
});
(0, vitest_1.describe)('Reduction — meanAll', () => {
    for (let i = 0; i < sizes.length; i++) {
        (0, vitest_1.bench)(labels[i], () => {
            arrs1d[i].meanAll();
        });
    }
});
(0, vitest_1.describe)('Reduction — minAll', () => {
    for (let i = 0; i < sizes.length; i++) {
        (0, vitest_1.bench)(labels[i], () => {
            arrs1d[i].minAll();
        });
    }
});
(0, vitest_1.describe)('Reduction — maxAll', () => {
    for (let i = 0; i < sizes.length; i++) {
        (0, vitest_1.bench)(labels[i], () => {
            arrs1d[i].maxAll();
        });
    }
});
(0, vitest_1.describe)('Reduction — argminAll', () => {
    for (let i = 0; i < sizes.length; i++) {
        (0, vitest_1.bench)(labels[i], () => {
            arrs1d[i].argminAll();
        });
    }
});
(0, vitest_1.describe)('Reduction — argmaxAll', () => {
    for (let i = 0; i < sizes.length; i++) {
        (0, vitest_1.bench)(labels[i], () => {
            arrs1d[i].argmaxAll();
        });
    }
});
(0, vitest_1.describe)('Reduction — prodAll', () => {
    // Only 1K (prod overflows quickly on large arrays)
    (0, vitest_1.bench)('1K', () => {
        arrs1d[0].prodAll();
    });
});
(0, vitest_1.describe)('Reduction — sumAxis(0) on 2D', () => {
    (0, vitest_1.bench)('100×10', () => {
        arr2d_small.sumAxis(0);
    });
    (0, vitest_1.bench)('1000×100', () => {
        arr2d_med.sumAxis(0);
    });
});
(0, vitest_1.describe)('Reduction — sumAxis(1) on 2D', () => {
    (0, vitest_1.bench)('100×10', () => {
        arr2d_small.sumAxis(1);
    });
    (0, vitest_1.bench)('1000×100', () => {
        arr2d_med.sumAxis(1);
    });
});
(0, vitest_1.describe)('Reduction — meanAxis(0) on 2D', () => {
    (0, vitest_1.bench)('100×10', () => {
        arr2d_small.meanAxis(0);
    });
    (0, vitest_1.bench)('1000×100', () => {
        arr2d_med.meanAxis(0);
    });
});
//# sourceMappingURL=reductions.bench.js.map