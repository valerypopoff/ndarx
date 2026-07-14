import { execFileSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

import { array, arrayFromFlat, tolist } from '../../js/experimental.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = join(__dirname, '..', '..');
const DIST_INDEX = join(__dirname, '..', '..', 'dist', 'index.js');
const DIST_INDEX_URL = pathToFileURL(DIST_INDEX).href;
const DIST_DECL = join(__dirname, '..', '..', 'dist', 'index.d.ts');
const BUILD_INPUTS = [
  join(__dirname, '..', '..', 'tsconfig.json'),
  join(__dirname, '..', '..', 'js', 'index.ts'),
  join(__dirname, '..', '..', 'js', 'api.ts'),
  join(__dirname, '..', '..', 'js', 'loader.ts'),
  join(__dirname, '..', '..', 'js', 'ndarray.ts'),
];

const needsTscBuild = (): boolean => {
  if (!existsSync(DIST_INDEX) || !existsSync(DIST_DECL)) {
    return true;
  }

  const distMtimeMs = Math.min(
    statSync(DIST_INDEX).mtimeMs,
    statSync(DIST_DECL).mtimeMs,
  );
  for (const inputPath of BUILD_INPUTS) {
    if (statSync(inputPath).mtimeMs > distMtimeMs) {
      return true;
    }
  }
  return false;
};

if (needsTscBuild()) {
  const tscCli = join(REPO_ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
  execFileSync(process.execPath, [tscCli], {
    cwd: REPO_ROOT,
    stdio: 'ignore',
  });
}

describe('Phase A - array constructor contract', () => {
  it('array() accepts nested input as primary NumPy-style entrypoint', () => {
    const a = array([[1, 2, 3], [4, 5, 6]]);
    expect(a.shape).toEqual([2, 3]);
    expect(a.dtype).toBe('float64');
    expect(a.toF64Array()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('array() accepts scalar input', () => {
    const a = array(42);
    expect(a.shape).toEqual([]);
    expect(a.item([])).toBe(42);
  });

  it('array() supports dtype in nested mode', () => {
    const a = array([[1, 2], [3, 4]], 'int32');
    expect(a.dtype).toBe('int32');
    expect(a.shape).toEqual([2, 2]);
  });

  it('array() preserves backward-compatible flat + shape signature', () => {
    const a = array([1, 2, 3, 4], [2, 2], 'int32');
    expect(a.dtype).toBe('int32');
    expect(a.shape).toEqual([2, 2]);
    expect(a.toF64Array()).toEqual([1, 2, 3, 4]);
  });

  it('arrayFromFlat() is exported as explicit low-level constructor', () => {
    const a = arrayFromFlat([1, 2, 3, 4, 5, 6], [2, 3], 'float32');
    expect(a.shape).toEqual([2, 3]);
    expect(a.dtype).toBe('float32');
  });
});

describe('Phase A - tolist method contract', () => {
  it('NdArray.prototype.tolist() returns nested JS arrays', () => {
    const a = array([[1, 2, 3], [4, 5, 6]]);
    expect(typeof a.tolist).toBe('function');
    expect(a.tolist()).toEqual([[1, 2, 3], [4, 5, 6]]);
  });

  it('free tolist(a) remains a convenience wrapper', () => {
    const a = array([[1, 2], [3, 4]]);
    expect(tolist(a)).toEqual(a.tolist());
  });

  it('tolist() works for non-contiguous views', () => {
    const t = array([[1, 2, 3], [4, 5, 6]]).T;
    expect(t.tolist()).toEqual([[1, 4], [2, 5], [3, 6]]);
  });
});

describe('Phase A - import contract', () => {
  it('ESM named import works against package entrypoint', () => {
    const out = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { array, arrayFromFlat, zeros } from ${JSON.stringify(DIST_INDEX_URL)}; const a = array([[1,2],[3,4]]); const b = arrayFromFlat([1,2,3,4],[2,2]); console.log(JSON.stringify({ zeros: typeof zeros, arrayFromFlat: typeof arrayFromFlat, shape: a.shape, tolist: typeof b.tolist }));`,
      ],
      { encoding: 'utf8' },
    ).trim();

    expect(JSON.parse(out)).toEqual({
      zeros: 'function',
      arrayFromFlat: 'function',
      shape: [2, 2],
      tolist: 'function',
    });
  });

  it('ESM namespace import works against package entrypoint', () => {
    const out = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import * as np from ${JSON.stringify(DIST_INDEX_URL)}; const a = np.array([[1,2],[3,4]]); const b = np.arrayFromFlat([1,2,3,4],[2,2]); console.log(JSON.stringify({ array: typeof np.array, arrayFromFlat: typeof np.arrayFromFlat, shape: a.shape, tolist: typeof b.tolist }));`,
      ],
      { encoding: 'utf8' },
    ).trim();

    expect(JSON.parse(out)).toEqual({
      array: 'function',
      arrayFromFlat: 'function',
      shape: [2, 2],
      tolist: 'function',
    });
  });

  it('CommonJS require works against package entrypoint', () => {
    const out = execFileSync(
      process.execPath,
      [
        '-e',
        `const np = require(${JSON.stringify(DIST_INDEX)}); const a = np.array([[1,2],[3,4]]); const b = np.arrayFromFlat([1,2,3,4],[2,2]); console.log(JSON.stringify({ array: typeof np.array, arrayFromFlat: typeof np.arrayFromFlat, shape: a.shape, tolist: typeof b.tolist }));`,
      ],
      { encoding: 'utf8' },
    ).trim();

    expect(JSON.parse(out)).toEqual({
      array: 'function',
      arrayFromFlat: 'function',
      shape: [2, 2],
      tolist: 'function',
    });
  });
});
