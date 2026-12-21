/**
 * Experimental persistence and text-I/O domain.
 *
 * This module owns the characterized file helpers. `p2-core` keeps named
 * compatibility re-exports so historical deep imports retain their identity.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import type { DTypeLike } from './dtypes.js';
import {
  MAX_JS_NUMBER_STAGING_ELEMENTS,
  checkedJsNumberStagingSize,
  validateShapeVector,
} from './allocation-guards.js';
import type { NdArrayLike } from './p2-internal.js';
import { flatData, makeArray, unflattenIndex } from './p2-internal.js';

type SavePayloadV1 = {
  format: 'ndarx.save.v1';
  shape: number[];
  dtype: string;
  data: Array<number | 'NaN' | 'Infinity' | '-Infinity'>;
};

type ValidSaveEntry = Omit<SavePayloadV1, 'format'>;

function encodeNumberForSave(value: number): number | 'NaN' | 'Infinity' | '-Infinity' {
  if (Number.isNaN(value)) return 'NaN';
  if (value === Number.POSITIVE_INFINITY) return 'Infinity';
  if (value === Number.NEGATIVE_INFINITY) return '-Infinity';
  return value;
}

function decodeNumberFromLoad(value: unknown, index: number): number {
  if (typeof value === 'number') return value;
  if (value === 'NaN') return Number.NaN;
  if (value === 'Infinity') return Number.POSITIVE_INFINITY;
  if (value === '-Infinity') return Number.NEGATIVE_INFINITY;
  throw new Error(
    `load() file is malformed: data[${index}] must be a number or one of "NaN", "Infinity", "-Infinity"`,
  );
}

function validateSerializedShape(shape: unknown, context: string): number[] {
  if (!Array.isArray(shape) || !shape.every((dimension) => Number.isInteger(dimension) && dimension >= 0)) {
    throw new Error(`${context}: shape must be an array of non-negative integers`);
  }
  return validateShapeVector(shape, `${context} shape`);
}

export function save(path: string, a: NdArrayLike): void {
  const payload: SavePayloadV1 = {
    format: 'ndarx.save.v1',
    shape: Array.from(a.shape),
    dtype: String(a.dtype),
    data: flatData(a).map(encodeNumberForSave),
  };
  writeFileSync(path, JSON.stringify(payload));
}

export function load(path: string): NdArrayLike {
  const raw = readFileSync(path, 'utf8');
  const parsed = JSON.parse(raw) as Partial<SavePayloadV1> | null;
  if (!parsed || typeof parsed !== 'object' || parsed.format !== 'ndarx.save.v1') {
    throw new Error('load() expected ndarx.save.v1 file');
  }
  if (!Array.isArray(parsed.shape) || !Array.isArray(parsed.data) || typeof parsed.dtype !== 'string') {
    throw new Error('load() file is malformed');
  }
  const shape = validateSerializedShape(parsed.shape, 'load() file is malformed');
  const expectedSize = checkedJsNumberStagingSize(shape, 'load() file data');
  if (parsed.data.length !== expectedSize) {
    throw new Error(
      `load() file is malformed: data length ${parsed.data.length} does not match shape [${shape}] (expected ${expectedSize} elements)`,
    );
  }
  const decodedData = parsed.data.map((value, i) => decodeNumberFromLoad(value, i));
  return makeArray(decodedData, shape, parsed.dtype);
}

function buildSavezPayload(arrays: Record<string, NdArrayLike>): Record<string, SavePayloadV1> {
  const payload = Object.create(null) as Record<string, SavePayloadV1>;
  for (const [key, a] of Object.entries(arrays)) {
    payload[key] = {
      format: 'ndarx.save.v1',
      shape: Array.from(a.shape),
      dtype: String(a.dtype),
      data: flatData(a).map(encodeNumberForSave),
    };
  }
  return payload;
}

export function savez(path: string, arrays: Record<string, NdArrayLike>): void {
  const payload = buildSavezPayload(arrays);
  writeFileSync(path, JSON.stringify({ format: 'ndarx.savez.v1', arrays: payload }));
}

export function savez_compressed(path: string, arrays: Record<string, NdArrayLike>): void {
  const payload = buildSavezPayload(arrays);
  const raw = JSON.stringify({ format: 'ndarx.savez.v1', arrays: payload });
  writeFileSync(path, gzipSync(raw));
}

type SavezEnvelope = { format?: string; arrays?: Record<string, Partial<SavePayloadV1>> };

function parseSavezFile(path: string): SavezEnvelope {
  const buf = readFileSync(path);
  let parsed: SavezEnvelope | null;
  try {
    parsed = JSON.parse(buf.toString('utf8')) as SavezEnvelope | null;
  } catch {
    parsed = JSON.parse(gunzipSync(buf).toString('utf8')) as SavezEnvelope | null;
  }
  if (
    !parsed
    || typeof parsed !== 'object'
    || parsed.format !== 'ndarx.savez.v1'
    || !parsed.arrays
    || typeof parsed.arrays !== 'object'
    || Array.isArray(parsed.arrays)
  ) {
    throw new Error('loadz() expected ndarx.savez.v1 file');
  }
  return parsed;
}

function validateSaveEntry(key: string, entry: Partial<SavePayloadV1>): ValidSaveEntry {
  const context = `loadz() file is malformed for key '${key}'`;
  if (entry.format !== 'ndarx.save.v1') {
    throw new Error(`${context}: expected ndarx.save.v1 entry`);
  }
  if (!Array.isArray(entry.shape) || !Array.isArray(entry.data) || typeof entry.dtype !== 'string') {
    throw new Error(context);
  }
  const shape = validateSerializedShape(entry.shape, context);
  const expectedSize = checkedJsNumberStagingSize(shape, `${context} data`);
  if (entry.data.length !== expectedSize) {
    throw new Error(
      `${context}: data length ${entry.data.length} does not match shape [${shape}] (expected ${expectedSize} elements)`,
    );
  }
  return { data: entry.data, dtype: entry.dtype, shape };
}

export class NpzFile {
  private readonly entries: Record<string, Partial<SavePayloadV1>>;
  private readonly cache = new Map<string, NdArrayLike>();

  constructor(path: string) {
    const parsed = parseSavezFile(path);
    this.entries = parsed.arrays ?? {};
  }

  get files(): string[] {
    return Object.keys(this.entries);
  }

  keys(): string[] {
    return this.files;
  }

  has(name: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.entries, name);
  }

  get(name: string): NdArrayLike {
    if (!this.has(name)) {
      throw new Error(`NpzFile key '${name}' does not exist`);
    }
    const cached = this.cache.get(name);
    if (cached) return cached;
    const entry = validateSaveEntry(name, this.entries[name]);
    const arr = makeArray(
      entry.data.map((v, i) => decodeNumberFromLoad(v, i)),
      entry.shape,
      entry.dtype,
    );
    this.cache.set(name, arr);
    return arr;
  }

  close(): void {
    this.cache.clear();
  }
}

export function npzfile(path: string): NpzFile {
  return new NpzFile(path);
}

export function loadz(path: string): Record<string, NdArrayLike> {
  const parsed = parseSavezFile(path);
  const result: Record<string, NdArrayLike> = {};
  for (const [key, entry] of Object.entries(parsed.arrays ?? {})) {
    const validated = validateSaveEntry(key, entry);
    const value = makeArray(
      validated.data.map((v, i) => decodeNumberFromLoad(v, i)),
      validated.shape,
      validated.dtype,
    );
    Object.defineProperty(result, key, {
      configurable: true,
      enumerable: true,
      value,
      writable: true,
    });
  }
  return result;
}

export function fromregex(
  path: string,
  regexp: RegExp | string,
  dtype: DTypeLike | string = 'float64',
): NdArrayLike {
  const source = typeof regexp === 'string' ? regexp : regexp.source;
  const flags = typeof regexp === 'string' ? 'g' : regexp.flags.includes('g') ? regexp.flags : `${regexp.flags}g`;
  const rx = new RegExp(source, flags);
  const text = readFileSync(path, 'utf8');

  const rows: number[] = [];
  let width = 0;
  for (const match of text.matchAll(rx)) {
    const fields = match.length > 1 ? match.slice(1) : [match[0]];
    if (width === 0) width = fields.length;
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

  if (width === 0) return makeArray([], [0, 1], dtype);
  return makeArray(rows, [rows.length / width, width], dtype);
}

export function savetxt(path: string, a: NdArrayLike, opts: { delimiter?: string; header?: string; footer?: string; fmt?: string } = {}): void {
  const delimiter = opts.delimiter ?? ' ';
  const data = flatData(a);
  const shape = Array.from(a.shape);
  const lines: string[] = [];
  if (opts.header) lines.push(opts.header);
  if (shape.length <= 1) {
    lines.push(data.join(delimiter));
  } else if (shape.length === 2) {
    const cols = shape[1];
    for (let r = 0; r < shape[0]; r++) {
      lines.push(data.slice(r * cols, (r + 1) * cols).join(delimiter));
    }
  } else {
    throw new Error('savetxt: only 1-D and 2-D arrays are supported');
  }
  if (opts.footer) lines.push(opts.footer);
  writeFileSync(path, lines.join('\n') + '\n');
}

export function loadtxt(path: string, opts: { delimiter?: string; skiprows?: number; comments?: string } = {}): NdArrayLike {
  const delimiter = opts.delimiter ?? /\s+/;
  const skiprows = opts.skiprows ?? 0;
  const comments = opts.comments ?? '#';
  const raw = readFileSync(path, 'utf8');
  const allLines = raw.split('\n');
  const dataLines: number[][] = [];
  let skipped = 0;
  for (const line of allLines) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    if (trimmed.startsWith(comments)) continue;
    if (skipped < skiprows) { skipped++; continue; }
    const rawParts = trimmed.split(delimiter);
    const tokens = typeof delimiter === 'string' ? rawParts : rawParts.filter((s) => s.length > 0);
    const parts = tokens.map((token) => {
      const s = token.trim();
      return s.length === 0 ? Number.NaN : Number(s);
    });
    if (parts.some(Number.isNaN)) throw new Error(`loadtxt: non-numeric data in line '${trimmed}'`);
    dataLines.push(parts);
  }
  if (dataLines.length === 0) return makeArray([], [0], 'float64');
  const cols = dataLines[0].length;
  for (let i = 1; i < dataLines.length; i++) {
    if (dataLines[i].length !== cols) throw new Error(`loadtxt: inconsistent column count at row ${i}`);
  }
  const flat = dataLines.flat();
  if (cols === 1) return makeArray(flat, [dataLines.length], 'float64');
  return makeArray(flat, [dataLines.length, cols], 'float64');
}

export function genfromtxt(path: string, opts: {
  delimiter?: string;
  skip_header?: number;
  comments?: string;
  filling_values?: number;
  missing_values?: string[];
} = {}): NdArrayLike {
  const delimiter = opts.delimiter ?? /\s+/;
  const skipHeader = opts.skip_header ?? 0;
  const comments = opts.comments ?? '#';
  const fillVal = opts.filling_values ?? Number.NaN;
  const missingSet = new Set(opts.missing_values ?? ['', 'nan', 'NaN', 'NA', 'N/A']);
  const raw = readFileSync(path, 'utf8');
  const allLines = raw.split('\n');
  const dataLines: number[][] = [];
  let skipped = 0;
  for (const line of allLines) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    if (trimmed.startsWith(comments)) continue;
    if (skipped < skipHeader) { skipped++; continue; }
    const rawParts = trimmed.split(delimiter);
    const tokens = typeof delimiter === 'string' ? rawParts : rawParts.filter((s) => s.length > 0);
    const parts = tokens.map((token) => {
      const s = token.trim();
      if (missingSet.has(s)) return fillVal;
      const n = Number(s);
      return Number.isNaN(n) ? fillVal : n;
    });
    dataLines.push(parts);
  }
  if (dataLines.length === 0) return makeArray([], [0], 'float64');
  const cols = dataLines.reduce((max, row) => Math.max(max, row.length), 0);
  const flat: number[] = [];
  for (const row of dataLines) {
    for (let c = 0; c < cols; c++) flat.push(row[c] ?? fillVal);
  }
  if (cols === 1) return makeArray(flat, [dataLines.length], 'float64');
  return makeArray(flat, [dataLines.length, cols], 'float64');
}

// memmap is inherently OS-level and not practical in JS, but we provide a stub
export function memmap(_path: string, _opts?: { dtype?: string; shape?: number[]; mode?: string }): never {
  throw new Error('memmap is not supported in ndarx (no native memory-mapped file support in Node.js). Use load() or fromStream() instead.');
}

// np.fromfunction
export function fromfunction(fn: (...indices: number[]) => number, shape: number[], dtype?: string): NdArrayLike {
  const outShape = validateShapeVector(shape, 'fromfunction shape');
  const size = checkedJsNumberStagingSize(outShape, 'fromfunction output');
  const data = new Array<number>(size);
  for (let flat = 0; flat < size; flat++) {
    const idx = unflattenIndex(flat, outShape);
    data[flat] = fn(...idx);
  }
  return makeArray(data, outShape, dtype ?? 'float64');
}

// np.fromiter
export function fromiter(iter: Iterable<number>, dtype?: string, count = -1): NdArrayLike {
  if (!Number.isSafeInteger(count) || count < -1) {
    throw new Error(`fromiter count must be -1 or a non-negative integer, got ${count}`);
  }
  if (count >= 0) checkedJsNumberStagingSize([count], 'fromiter output');
  if (count === 0) return makeArray([], [0], dtype ?? 'float64');

  const data: number[] = [];
  let n = 0;
  for (const v of iter) {
    if (count >= 0 && n >= count) break;
    if (typeof v !== 'number') {
      throw new Error(`fromiter expected numeric values, got ${typeof v}`);
    }
    if (count < 0 && data.length === MAX_JS_NUMBER_STAGING_ELEMENTS) {
      checkedJsNumberStagingSize([data.length + 1], 'fromiter output');
    }
    data.push(v);
    n++;
  }
  return makeArray(data, [data.length], dtype ?? 'float64');
}

// np.fromstring
export function fromstring(str: string, opts: { dtype?: string; sep?: string } = {}): NdArrayLike {
  const sep = opts.sep ?? /\s+/;
  const parts = str.trim().split(sep).filter((s) => s.length > 0).map(Number);
  return makeArray(parts, [parts.length], opts.dtype ?? 'float64');
}
