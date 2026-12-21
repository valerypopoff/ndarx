/** Only the explicit preparation command may download the NumPy wheel. */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assertRealPathBelow } from '../scripts/artifact-provenance.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const cache = join(here, '..', 'target', 'pyodide');
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function distribution() {
  const resolvedEntry = assertRealPathBelow(join(here, 'node_modules'),
    fileURLToPath(import.meta.resolve('pyodide')), 'benchmark Pyodide');
  const packageRoot = dirname(resolvedEntry);
  const manifest = join(packageRoot, 'package.json');
  const { name, version } = readJson(manifest);
  if (name !== 'pyodide' || version !== readJson(join(here, 'package.json')).dependencies.pyodide) {
    throw new Error('Pyodide version mismatch. Run npm run bench:install');
  }
  const { info, packages: { numpy } } = readJson(join(packageRoot, 'pyodide-lock.json'));
  if (!/^numpy-[\w.-]+\.whl$/.test(numpy.file_name) || numpy.depends.length !== 0) {
    throw new Error('Expected a standalone NumPy wheel in the Pyodide lockfile');
  }
  return { resolvedEntry, packageRoot, manifest, version, info, numpy, path: join(cache, numpy.file_name) };
}

function verifyWheel(bytes, numpy) {
  if (sha256(bytes) !== numpy.sha256) throw new Error('NumPy wheel failed Pyodide lockfile SHA-256 verification');
}

async function prepare() {
  const { version, numpy, path } = distribution();
  if (!existsSync(path)) {
    const response = await fetch(`https://cdn.jsdelivr.net/pyodide/v${version}/full/${numpy.file_name}`,
      { signal: AbortSignal.timeout(90_000) });
    if (!response.ok) throw new Error(`NumPy wheel download failed with HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    verifyWheel(bytes, numpy);
    mkdirSync(cache, { recursive: true });
    writeFileSync(path, bytes, { flag: 'wx' });
  }
  verifyWheel(readFileSync(path), numpy);
  console.log(`Verified Pyodide ${version} / NumPy ${numpy.version} at ${path}`);
}

export async function loadBenchmarkNumpy() {
  const { resolvedEntry, packageRoot, manifest, info, numpy, path } = distribution();
  if (!existsSync(path)) throw new Error('Missing NumPy wheel. Run npm run bench:install:pyodide first');
  verifyWheel(readFileSync(path), numpy);
  const { loadPyodide } = await import(pathToFileURL(resolvedEntry).href);
  const py = await loadPyodide({ packageCacheDir: cache, packageBaseUrl: cache });
  await py.loadPackage('numpy', { messageCallback() {} });
  const numpyVersion = py.runPython('import numpy as np\nnp.__version__');
  const pythonVersion = py.runPython('import platform\nplatform.python_version()');
  if (numpyVersion !== numpy.version || pythonVersion !== info.python) {
    throw new Error('Loaded Python or NumPy version differs from the Pyodide lockfile');
  }
  return {
    py,
    source: { packageRoot, manifest, resolvedEntry, runtime: {
      backend: 'pyodide-wasm', pythonVersion, numpyVersion, wheelSha256: numpy.sha256,
    } },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--prepare') await prepare();
