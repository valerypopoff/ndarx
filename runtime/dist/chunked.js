"use strict";
/**
 * Chunked operations for very large arrays (P3-C).
 *
 * Processes a 1-D array in fixed-size chunks and writes each processed chunk
 * into a preallocated output array. This bounds peak memory while preserving
 * dtype and shape semantics.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.chunked = chunked;
exports.chunkedAsync = chunkedAsync;
const ndarray_lite_js_1 = require("./ndarray-lite.js");
const loader_js_1 = require("./loader.js");
function assertChunkResult(processed, fnName, chunkStart, chunkEnd) {
    if (processed === null ||
        processed === undefined ||
        typeof processed !== 'object') {
        throw new Error(`${fnName}: callback must return an NdArray-like object for chunk [${chunkStart}:${chunkEnd}]`);
    }
}
function validateChunkInput(a, chunkSize, fnName) {
    if (a.ndim !== 1) {
        throw new Error(`${fnName}: input must be 1-D, got ${a.ndim}-D array with shape [${a.shape}]`);
    }
    if (!Number.isInteger(chunkSize) || chunkSize <= 0) {
        throw new Error(`${fnName}: chunkSize must be a positive integer, got ${chunkSize}`);
    }
}
function validateChunkOutput(processed, expectedLen, fnName, chunkStart, chunkEnd, outDtype) {
    if (processed.ndim !== 1) {
        throw new Error(`${fnName}: callback must return a 1-D array, got ${processed.ndim}-D for chunk [${chunkStart}:${chunkEnd}]`);
    }
    if (processed.size !== expectedLen) {
        throw new Error(`${fnName}: callback output size must match input chunk size (${expectedLen}), got ${processed.size} for chunk [${chunkStart}:${chunkEnd}]`);
    }
    if (outDtype && processed.dtype !== outDtype) {
        throw new Error(`${fnName}: callback output dtype must stay consistent across chunks (expected ${outDtype}, got ${processed.dtype})`);
    }
}
/**
 * Process a 1-D array in fixed-size chunks.
 *
 * The callback must return a 1-D array with the same length as the input chunk.
 * Output dtype is inferred from the first callback result and must be stable.
 */
function chunked(a, chunkSize, fn_) {
    validateChunkInput(a, chunkSize, 'chunked');
    const totalSize = a.size;
    if (totalSize === 0) {
        const processed = fn_(a);
        assertChunkResult(processed, 'chunked', 0, 0);
        validateChunkOutput(processed, 0, 'chunked', 0, 0);
        return (0, ndarray_lite_js_1.promote)(processed);
    }
    let out = null;
    let outDtype;
    let offset = 0;
    while (offset < totalSize) {
        const end = Math.min(offset + chunkSize, totalSize);
        const chunk = a.sliceAxis(0, offset, end, 1);
        const processed = fn_(chunk);
        assertChunkResult(processed, 'chunked', offset, end);
        validateChunkOutput(processed, end - offset, 'chunked', offset, end, outDtype);
        if (out === null) {
            out = (0, loader_js_1.empty)([totalSize], processed.dtype);
            outDtype = processed.dtype;
        }
        out.setSliceArray(`${offset}:${end}`, processed);
        offset = end;
    }
    return out;
}
/**
 * Async variant of `chunked()`.
 *
 * The callback may be sync or async. Execution yields to the event loop between
 * chunks to keep long runs responsive and allow GC progress.
 */
async function chunkedAsync(a, chunkSize, fn_) {
    validateChunkInput(a, chunkSize, 'chunkedAsync');
    const totalSize = a.size;
    if (totalSize === 0) {
        const processed = await fn_(a);
        assertChunkResult(processed, 'chunkedAsync', 0, 0);
        validateChunkOutput(processed, 0, 'chunkedAsync', 0, 0);
        return (0, ndarray_lite_js_1.promote)(processed);
    }
    let out = null;
    let outDtype;
    let offset = 0;
    while (offset < totalSize) {
        const end = Math.min(offset + chunkSize, totalSize);
        const chunk = a.sliceAxis(0, offset, end, 1);
        const processed = await fn_(chunk);
        assertChunkResult(processed, 'chunkedAsync', offset, end);
        validateChunkOutput(processed, end - offset, 'chunkedAsync', offset, end, outDtype);
        if (out === null) {
            out = (0, loader_js_1.empty)([totalSize], processed.dtype);
            outDtype = processed.dtype;
        }
        out.setSliceArray(`${offset}:${end}`, processed);
        offset = end;
        await new Promise((resolve) => setImmediate(resolve));
    }
    return out;
}
//# sourceMappingURL=chunked.js.map