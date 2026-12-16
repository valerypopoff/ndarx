"use strict";
/**
 * Indexing support for ndarx arrays.
 *
 * Provides both Proxy-based (string key) and method-based indexing.
 *
 * Implementation order (from plan section 3.3):
 * 1. Basic slicing -> view
 * 2. Scalar integer indexing -> dimension reduction
 * 3. Ellipsis -> expands remaining dims
 * 4. NewAxis -> inserts length-1 dim
 * 5. Boolean mask -> copy
 * 6. Integer array (fancy) -> copy
 * 7. Mixed basic + advanced -> LAST
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ellipsis = exports.newaxis = void 0;
exports.s = s;
exports.parseIndexString = parseIndexString;
exports.toSpecObjects = toSpecObjects;
/** Sentinel for np.newaxis (equivalent to Python's None in indexing). */
exports.newaxis = Symbol('newaxis');
/** Sentinel for ellipsis (...) in indexing. */
exports.ellipsis = Symbol('ellipsis');
/**
 * Template literal tag for creating slice expressions.
 *
 * Usage: np.s`1:3, ::2` -> parsed slice array
 */
function s(strings, ...values) {
    let raw = strings[0];
    for (let i = 0; i < values.length; i++) {
        raw += String(values[i]) + strings[i + 1];
    }
    return parseIndexString(raw);
}
/**
 * Parse a NumPy-style index string like "1:3, ::2, ..." into IndexKey[].
 *
 * Supports:
 * - Integer indices: "2", "-1"
 * - Slices: "1:3", "::2", "::-1"
 * - Ellipsis: "..."
 * - Newaxis: "newaxis", "None"
 */
function parseIndexString(s) {
    const parts = s.split(',').map((p) => p.trim());
    return parts.map(parseOneIndex);
}
function parseOneIndex(s) {
    if (s === '...' || s === 'Ellipsis') {
        return exports.ellipsis;
    }
    if (s === 'newaxis' || s === 'None') {
        return exports.newaxis;
    }
    // Check if it's a slice (contains ':')
    if (s.includes(':')) {
        return parseSlice(s);
    }
    // Otherwise, treat as integer index
    if (s.length === 0) {
        throw new Error(`Invalid index: '${s}'`);
    }
    const n = Number(s);
    if (!Number.isFinite(n) || !Number.isInteger(n)) {
        throw new Error(`Invalid index: '${s}'`);
    }
    return n;
}
/**
 * Convert an IndexKey[] to an array of spec objects for the native binding.
 *
 * This is used by the `.get()` / `.set()` methods to pass structured
 * index specifications to the Rust core via `getItemSpecs`.
 */
function toSpecObjects(keys) {
    return keys.map((key) => {
        if (key === exports.ellipsis) {
            return { type: 'ellipsis' };
        }
        if (key === exports.newaxis) {
            return { type: 'newaxis' };
        }
        if (typeof key === 'number') {
            return { type: 'index', value: key };
        }
        // Slice object — an object that is not an array and is not a symbol.
        // A bare `{}` (no start/stop/step) represents a full slice (`:`).
        if (typeof key === 'object' &&
            key !== null &&
            !Array.isArray(key)) {
            const spec = { type: 'slice' };
            if (key.start !== undefined)
                spec.start = key.start;
            if (key.stop !== undefined)
                spec.stop = key.stop;
            if (key.step !== undefined)
                spec.step = key.step;
            return spec;
        }
        // boolean[] or number[] — not handled via spec objects (use booleanMask/take)
        throw new Error('boolean[] and number[] indices must be passed via booleanMask() or take()');
    });
}
function parseSlice(s) {
    const parts = s.split(':');
    if (parts.length < 2 || parts.length > 3) {
        throw new Error(`Invalid slice syntax: '${s}'`);
    }
    const parseNum = (p) => {
        const trimmed = p.trim();
        if (trimmed === '')
            return undefined;
        const n = Number(trimmed);
        if (!Number.isFinite(n) || !Number.isInteger(n)) {
            throw new Error(`Invalid slice component: '${trimmed}' (must be an integer)`);
        }
        return n;
    };
    const step = parts.length === 3 ? parseNum(parts[2]) : undefined;
    if (step === 0) {
        throw new Error('slice step cannot be zero');
    }
    return {
        start: parseNum(parts[0]),
        stop: parseNum(parts[1]),
        step,
    };
}
//# sourceMappingURL=indexing.js.map