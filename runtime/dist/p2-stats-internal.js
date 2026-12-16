"use strict";
/** Private numeric helpers shared by the experimental statistics owner. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.minMaxNumbers = minMaxNumbers;
function minMaxNumbers(values, emptyMin, emptyMax) {
    if (values.length === 0)
        return [emptyMin, emptyMax];
    let min = values[0];
    let max = values[0];
    for (let i = 1; i < values.length; i++) {
        const value = values[i];
        if (value < min)
            min = value;
        if (value > max)
            max = value;
    }
    return [min, max];
}
//# sourceMappingURL=p2-stats-internal.js.map