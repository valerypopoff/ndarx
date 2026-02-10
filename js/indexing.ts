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

/** Sentinel for np.newaxis (equivalent to Python's None in indexing). */
export const newaxis = Symbol('newaxis');

/** Sentinel for ellipsis (...) in indexing. */
export const ellipsis = Symbol('ellipsis');

/** A slice specification: start:stop:step */
export interface Slice {
  start?: number;
  stop?: number;
  step?: number;
}

/** Types that can appear as an index component. */
export type IndexKey =
  | number                    // scalar integer index
  | Slice                     // slice object
  | typeof newaxis            // insert new axis
  | typeof ellipsis           // expand remaining axes
  | boolean[]                 // boolean mask (Phase 3, step 5)
  | number[];                 // integer array / fancy index (Phase 3, step 6)

/**
 * Template literal tag for creating slice expressions.
 *
 * Usage: np.s`1:3, ::2` -> parsed slice array
 */
export function s(strings: TemplateStringsArray, ...values: unknown[]): IndexKey[] {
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
 * - TODO: newaxis
 */
export function parseIndexString(s: string): IndexKey[] {
  const parts = s.split(',').map((p) => p.trim());
  return parts.map(parseOneIndex);
}

function parseOneIndex(s: string): IndexKey {
  if (s === '...' || s === 'Ellipsis') {
    return ellipsis;
  }

  // Check if it's a slice (contains ':')
  if (s.includes(':')) {
    return parseSlice(s);
  }

  // Otherwise, treat as integer index
  const n = parseInt(s, 10);
  if (isNaN(n)) {
    throw new Error(`Invalid index: '${s}'`);
  }
  return n;
}

function parseSlice(s: string): Slice {
  const parts = s.split(':');
  if (parts.length < 2 || parts.length > 3) {
    throw new Error(`Invalid slice syntax: '${s}'`);
  }

  const parseNum = (p: string): number | undefined => {
    const trimmed = p.trim();
    if (trimmed === '') return undefined;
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
