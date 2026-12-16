"use strict";
/** Private scalar helpers shared by the miscellaneous owner and deferred core code. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.i0Scalar = i0Scalar;
function i0Scalar(x) {
    if (Number.isNaN(x))
        return Number.NaN;
    if (!Number.isFinite(x))
        return Number.POSITIVE_INFINITY;
    const ax = Math.abs(x);
    let sum = 1;
    let term = 1;
    const x2Over4 = (ax * ax) / 4;
    for (let k = 1; k <= 25; k++) {
        term *= x2Over4 / (k * k);
        sum += term;
    }
    return sum;
}
//# sourceMappingURL=p2-misc-internal.js.map