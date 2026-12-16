"use strict";
/**
 * Experimental persistence and text-I/O domain.
 *
 * This module owns the characterized file helpers. `p2-core` keeps named
 * compatibility re-exports so historical deep imports retain their identity.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.NpzFile = void 0;
exports.save = save;
exports.load = load;
exports.savez = savez;
exports.savez_compressed = savez_compressed;
exports.npzfile = npzfile;
exports.loadz = loadz;
exports.fromregex = fromregex;
exports.savetxt = savetxt;
exports.loadtxt = loadtxt;
exports.genfromtxt = genfromtxt;
exports.memmap = memmap;
exports.fromfunction = fromfunction;
exports.fromiter = fromiter;
exports.fromstring = fromstring;
const node_fs_1 = require("node:fs");
const node_zlib_1 = require("node:zlib");
const allocation_guards_js_1 = require("./allocation-guards.js");
const p2_internal_js_1 = require("./p2-internal.js");
function encodeNumberForSave(value) {
    if (Number.isNaN(value))
        return 'NaN';
    if (value === Number.POSITIVE_INFINITY)
        return 'Infinity';
    if (value === Number.NEGATIVE_INFINITY)
        return '-Infinity';
    return value;
}
function decodeNumberFromLoad(value, index) {
    if (typeof value === 'number')
        return value;
    if (value === 'NaN')
        return Number.NaN;
    if (value === 'Infinity')
        return Number.POSITIVE_INFINITY;
    if (value === '-Infinity')
        return Number.NEGATIVE_INFINITY;
    throw new Error(`load() file is malformed: data[${index}] must be a number or one of "NaN", "Infinity", "-Infinity"`);
}
function validateSerializedShape(shape, context) {
    if (!Array.isArray(shape) || !shape.every((dimension) => Number.isInteger(dimension) && dimension >= 0)) {
        throw new Error(`${context}: shape must be an array of non-negative integers`);
    }
    return (0, allocation_guards_js_1.validateShapeVector)(shape, `${context} shape`);
}
function save(path, a) {
    const payload = {
        format: 'ndarx.save.v1',
        shape: Array.from(a.shape),
        dtype: String(a.dtype),
        data: (0, p2_internal_js_1.flatData)(a).map(encodeNumberForSave),
    };
    (0, node_fs_1.writeFileSync)(path, JSON.stringify(payload));
}
function load(path) {
    const raw = (0, node_fs_1.readFileSync)(path, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || parsed.format !== 'ndarx.save.v1') {
        throw new Error('load() expected ndarx.save.v1 file');
    }
    if (!Array.isArray(parsed.shape) || !Array.isArray(parsed.data) || typeof parsed.dtype !== 'string') {
        throw new Error('load() file is malformed');
    }
    const shape = validateSerializedShape(parsed.shape, 'load() file is malformed');
    const expectedSize = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shape, 'load() file data');
    if (parsed.data.length !== expectedSize) {
        throw new Error(`load() file is malformed: data length ${parsed.data.length} does not match shape [${shape}] (expected ${expectedSize} elements)`);
    }
    const decodedData = parsed.data.map((value, i) => decodeNumberFromLoad(value, i));
    return (0, p2_internal_js_1.makeArray)(decodedData, shape, parsed.dtype);
}
function buildSavezPayload(arrays) {
    const payload = Object.create(null);
    for (const [key, a] of Object.entries(arrays)) {
        payload[key] = {
            format: 'ndarx.save.v1',
            shape: Array.from(a.shape),
            dtype: String(a.dtype),
            data: (0, p2_internal_js_1.flatData)(a).map(encodeNumberForSave),
        };
    }
    return payload;
}
function savez(path, arrays) {
    const payload = buildSavezPayload(arrays);
    (0, node_fs_1.writeFileSync)(path, JSON.stringify({ format: 'ndarx.savez.v1', arrays: payload }));
}
function savez_compressed(path, arrays) {
    const payload = buildSavezPayload(arrays);
    const raw = JSON.stringify({ format: 'ndarx.savez.v1', arrays: payload });
    (0, node_fs_1.writeFileSync)(path, (0, node_zlib_1.gzipSync)(raw));
}
function parseSavezFile(path) {
    const buf = (0, node_fs_1.readFileSync)(path);
    let parsed;
    try {
        parsed = JSON.parse(buf.toString('utf8'));
    }
    catch {
        parsed = JSON.parse((0, node_zlib_1.gunzipSync)(buf).toString('utf8'));
    }
    if (!parsed
        || typeof parsed !== 'object'
        || parsed.format !== 'ndarx.savez.v1'
        || !parsed.arrays
        || typeof parsed.arrays !== 'object'
        || Array.isArray(parsed.arrays)) {
        throw new Error('loadz() expected ndarx.savez.v1 file');
    }
    return parsed;
}
function validateSaveEntry(key, entry) {
    const context = `loadz() file is malformed for key '${key}'`;
    if (entry.format !== 'ndarx.save.v1') {
        throw new Error(`${context}: expected ndarx.save.v1 entry`);
    }
    if (!Array.isArray(entry.shape) || !Array.isArray(entry.data) || typeof entry.dtype !== 'string') {
        throw new Error(context);
    }
    const shape = validateSerializedShape(entry.shape, context);
    const expectedSize = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(shape, `${context} data`);
    if (entry.data.length !== expectedSize) {
        throw new Error(`${context}: data length ${entry.data.length} does not match shape [${shape}] (expected ${expectedSize} elements)`);
    }
    return { data: entry.data, dtype: entry.dtype, shape };
}
class NpzFile {
    entries;
    cache = new Map();
    constructor(path) {
        const parsed = parseSavezFile(path);
        this.entries = parsed.arrays ?? {};
    }
    get files() {
        return Object.keys(this.entries);
    }
    keys() {
        return this.files;
    }
    has(name) {
        return Object.prototype.hasOwnProperty.call(this.entries, name);
    }
    get(name) {
        if (!this.has(name)) {
            throw new Error(`NpzFile key '${name}' does not exist`);
        }
        const cached = this.cache.get(name);
        if (cached)
            return cached;
        const entry = validateSaveEntry(name, this.entries[name]);
        const arr = (0, p2_internal_js_1.makeArray)(entry.data.map((v, i) => decodeNumberFromLoad(v, i)), entry.shape, entry.dtype);
        this.cache.set(name, arr);
        return arr;
    }
    close() {
        this.cache.clear();
    }
}
exports.NpzFile = NpzFile;
function npzfile(path) {
    return new NpzFile(path);
}
function loadz(path) {
    const parsed = parseSavezFile(path);
    const result = {};
    for (const [key, entry] of Object.entries(parsed.arrays ?? {})) {
        const validated = validateSaveEntry(key, entry);
        const value = (0, p2_internal_js_1.makeArray)(validated.data.map((v, i) => decodeNumberFromLoad(v, i)), validated.shape, validated.dtype);
        Object.defineProperty(result, key, {
            configurable: true,
            enumerable: true,
            value,
            writable: true,
        });
    }
    return result;
}
function fromregex(path, regexp, dtype = 'float64') {
    const source = typeof regexp === 'string' ? regexp : regexp.source;
    const flags = typeof regexp === 'string' ? 'g' : regexp.flags.includes('g') ? regexp.flags : `${regexp.flags}g`;
    const rx = new RegExp(source, flags);
    const text = (0, node_fs_1.readFileSync)(path, 'utf8');
    const rows = [];
    let width = 0;
    for (const match of text.matchAll(rx)) {
        const fields = match.length > 1 ? match.slice(1) : [match[0]];
        if (width === 0)
            width = fields.length;
        if (fields.length !== width) {
            throw new Error(`fromregex: inconsistent capture group count, expected ${width} and got ${fields.length}`);
        }
        for (let i = 0; i < fields.length; i++) {
            const n = Number(fields[i]);
            if (Number.isNaN(n)) {
                throw new Error(`fromregex: capture '${fields[i]}' is not numeric`);
            }
            rows.push(n);
        }
    }
    if (width === 0)
        return (0, p2_internal_js_1.makeArray)([], [0, 1], dtype);
    return (0, p2_internal_js_1.makeArray)(rows, [rows.length / width, width], dtype);
}
function savetxt(path, a, opts = {}) {
    const delimiter = opts.delimiter ?? ' ';
    const data = (0, p2_internal_js_1.flatData)(a);
    const shape = Array.from(a.shape);
    const lines = [];
    if (opts.header)
        lines.push(opts.header);
    if (shape.length <= 1) {
        lines.push(data.join(delimiter));
    }
    else if (shape.length === 2) {
        const cols = shape[1];
        for (let r = 0; r < shape[0]; r++) {
            lines.push(data.slice(r * cols, (r + 1) * cols).join(delimiter));
        }
    }
    else {
        throw new Error('savetxt: only 1-D and 2-D arrays are supported');
    }
    if (opts.footer)
        lines.push(opts.footer);
    (0, node_fs_1.writeFileSync)(path, lines.join('\n') + '\n');
}
function loadtxt(path, opts = {}) {
    const delimiter = opts.delimiter ?? /\s+/;
    const skiprows = opts.skiprows ?? 0;
    const comments = opts.comments ?? '#';
    const raw = (0, node_fs_1.readFileSync)(path, 'utf8');
    const allLines = raw.split('\n');
    const dataLines = [];
    let skipped = 0;
    for (const line of allLines) {
        const trimmed = line.trim();
        if (trimmed.length === 0)
            continue;
        if (trimmed.startsWith(comments))
            continue;
        if (skipped < skiprows) {
            skipped++;
            continue;
        }
        const rawParts = trimmed.split(delimiter);
        const tokens = typeof delimiter === 'string' ? rawParts : rawParts.filter((s) => s.length > 0);
        const parts = tokens.map((token) => {
            const s = token.trim();
            return s.length === 0 ? Number.NaN : Number(s);
        });
        if (parts.some(Number.isNaN))
            throw new Error(`loadtxt: non-numeric data in line '${trimmed}'`);
        dataLines.push(parts);
    }
    if (dataLines.length === 0)
        return (0, p2_internal_js_1.makeArray)([], [0], 'float64');
    const cols = dataLines[0].length;
    for (let i = 1; i < dataLines.length; i++) {
        if (dataLines[i].length !== cols)
            throw new Error(`loadtxt: inconsistent column count at row ${i}`);
    }
    const flat = dataLines.flat();
    if (cols === 1)
        return (0, p2_internal_js_1.makeArray)(flat, [dataLines.length], 'float64');
    return (0, p2_internal_js_1.makeArray)(flat, [dataLines.length, cols], 'float64');
}
function genfromtxt(path, opts = {}) {
    const delimiter = opts.delimiter ?? /\s+/;
    const skipHeader = opts.skip_header ?? 0;
    const comments = opts.comments ?? '#';
    const fillVal = opts.filling_values ?? Number.NaN;
    const missingSet = new Set(opts.missing_values ?? ['', 'nan', 'NaN', 'NA', 'N/A']);
    const raw = (0, node_fs_1.readFileSync)(path, 'utf8');
    const allLines = raw.split('\n');
    const dataLines = [];
    let skipped = 0;
    for (const line of allLines) {
        const trimmed = line.trim();
        if (trimmed.length === 0)
            continue;
        if (trimmed.startsWith(comments))
            continue;
        if (skipped < skipHeader) {
            skipped++;
            continue;
        }
        const rawParts = trimmed.split(delimiter);
        const tokens = typeof delimiter === 'string' ? rawParts : rawParts.filter((s) => s.length > 0);
        const parts = tokens.map((token) => {
            const s = token.trim();
            if (missingSet.has(s))
                return fillVal;
            const n = Number(s);
            return Number.isNaN(n) ? fillVal : n;
        });
        dataLines.push(parts);
    }
    if (dataLines.length === 0)
        return (0, p2_internal_js_1.makeArray)([], [0], 'float64');
    const cols = dataLines.reduce((max, row) => Math.max(max, row.length), 0);
    const flat = [];
    for (const row of dataLines) {
        for (let c = 0; c < cols; c++)
            flat.push(row[c] ?? fillVal);
    }
    if (cols === 1)
        return (0, p2_internal_js_1.makeArray)(flat, [dataLines.length], 'float64');
    return (0, p2_internal_js_1.makeArray)(flat, [dataLines.length, cols], 'float64');
}
// memmap is inherently OS-level and not practical in JS, but we provide a stub
function memmap(_path, _opts) {
    throw new Error('memmap is not supported in ndarx (no native memory-mapped file support in Node.js). Use load() or fromStream() instead.');
}
// np.fromfunction
function fromfunction(fn, shape, dtype) {
    const outShape = (0, allocation_guards_js_1.validateShapeVector)(shape, 'fromfunction shape');
    const size = (0, allocation_guards_js_1.checkedJsNumberStagingSize)(outShape, 'fromfunction output');
    const data = new Array(size);
    for (let flat = 0; flat < size; flat++) {
        const idx = (0, p2_internal_js_1.unflattenIndex)(flat, outShape);
        data[flat] = fn(...idx);
    }
    return (0, p2_internal_js_1.makeArray)(data, outShape, dtype ?? 'float64');
}
// np.fromiter
function fromiter(iter, dtype, count = -1) {
    if (!Number.isSafeInteger(count) || count < -1) {
        throw new Error(`fromiter count must be -1 or a non-negative integer, got ${count}`);
    }
    if (count >= 0)
        (0, allocation_guards_js_1.checkedJsNumberStagingSize)([count], 'fromiter output');
    if (count === 0)
        return (0, p2_internal_js_1.makeArray)([], [0], dtype ?? 'float64');
    const data = [];
    let n = 0;
    for (const v of iter) {
        if (count >= 0 && n >= count)
            break;
        if (typeof v !== 'number') {
            throw new Error(`fromiter expected numeric values, got ${typeof v}`);
        }
        if (count < 0 && data.length === allocation_guards_js_1.MAX_JS_NUMBER_STAGING_ELEMENTS) {
            (0, allocation_guards_js_1.checkedJsNumberStagingSize)([data.length + 1], 'fromiter output');
        }
        data.push(v);
        n++;
    }
    return (0, p2_internal_js_1.makeArray)(data, [data.length], dtype ?? 'float64');
}
// np.fromstring
function fromstring(str, opts = {}) {
    const sep = opts.sep ?? /\s+/;
    const parts = str.trim().split(sep).filter((s) => s.length > 0).map(Number);
    return (0, p2_internal_js_1.makeArray)(parts, [parts.length], opts.dtype ?? 'float64');
}
//# sourceMappingURL=p2-io.js.map