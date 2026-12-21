import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { parseArgs } from 'node:util';
import recipes from '../examples/recipes/run.cjs';
import { generateSupplyChainArtifacts } from './generate-supply-chain.mjs';
import { currentPlatformTarget, nativeBinaryName, platformPackageName, PLATFORM_LEGAL_FILES } from './package-contract.mjs';
import { resolveNpmCli, run } from './packed-consumer.mjs';

const root = resolve(import.meta.dirname, '..');
const { positionals, values } = parseArgs({ allowPositionals: true, options: { wasm: { type: 'boolean' } } });
const [directory, recipe = 'rank'] = positionals;
if (!directory || positionals.length > 2 || !Object.hasOwn(recipes, recipe)) {
  console.error('Usage: npm run create:app -- <new-directory> [recipe] [--wasm]');
  console.error('Recipes:', Object.keys(recipes).join(', '));
  process.exit(1);
}
const app = resolve(directory);
const tier = values.wasm ? 'wasm' : 'native';
if (!values.wasm && /^(1|true)$/i.test(process.env.NDARX_FORCE_WASM?.trim() ?? '')) {
  console.error('NDARX_FORCE_WASM is enabled. Add --wasm or unset it before creating a native app.');
  process.exit(1);
}
const target = currentPlatformTarget();
const binary = nativeBinaryName(target);
const required = values.wasm
  ? ['wasm-dist/ndarx_wasm.js', 'wasm-dist/ndarx_wasm_bg.wasm']
  : [binary, 'npm/' + target + '/package.json'];
for (const file of ['dist/index.js', 'dist/index.d.ts', 'index.js', ...required]) {
  if (!existsSync(join(root, file))) {
    console.error('Missing', file, 'in the checkout. Run npm ci and then',
      values.wasm ? 'npm run package:loader, npm run build:wasm and npm run build:ts.' : 'npm run build:debug.');
    process.exit(1);
  }
}
const cli = resolveNpmCli();
const npm = (args, cwd, capture = false) => run(process.execPath, [cli, ...args], { cwd, capture });
const vendor = join(app, 'vendor');
function pack(cwd) {
  const output = npm(['pack', '--ignore-scripts', '--json', '--pack-destination', vendor], cwd, true);
  return 'file:vendor/' + JSON.parse(output)[0].filename;
}

// Reserve a new directory atomically. Never merge into an existing project.
try {
  await mkdir(app);
} catch (error) {
  if (error.code === 'ENOENT') {
    console.error('The parent directory must exist. Choose a new directory under an existing parent.');
    process.exit(1);
  }
  if (error.code !== 'EEXIST') throw error;
  console.error('Destination already exists. Choose a new directory. No files were changed.');
  process.exit(1);
}
await mkdir(vendor);
const dependencies = {};
if (!values.wasm) {
  const stage = await mkdtemp(join(tmpdir(), 'ndarx-platform-'));
  try {
    await copyFile(join(root, 'npm', target, 'package.json'), join(stage, 'package.json'));
    await copyFile(join(root, binary), join(stage, binary));
    await copyFile(join(root, 'LICENSE'), join(stage, 'LICENSE'));
    const legal = await generateSupplyChainArtifacts({ root });
    for (const name of PLATFORM_LEGAL_FILES) await copyFile(join(legal.outputDirectory, name), join(stage, name));
    dependencies[platformPackageName('ndarx', target)] = pack(stage);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
dependencies.ndarx = pack(root);
const lock = JSON.parse(await readFile(join(root, 'package-lock.json'), 'utf8'));
const json = (file, data) => writeFile(join(app, file), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
await json('package.json', {
  private: true, type: 'module',
  scripts: { start: 'tsc -p . && node dist/main.js' },
  dependencies, devDependencies: { typescript: lock.packages['node_modules/typescript'].version },
});
await json('tsconfig.json', {
  compilerOptions: { target: 'ES2022', module: 'NodeNext', strict: true, noEmitOnError: true, outDir: 'dist' },
  include: ['main.ts'],
});
await copyFile(join(root, 'examples/recipes', recipe + '.ts'), join(app, 'main.ts'));
await writeFile(join(app, '.gitignore'), 'node_modules/\ndist/\nvendor/\n');
npm(['install', '--ignore-scripts', '--include=dev', '--omit=optional', '--no-audit', '--no-fund',
  '--package-lock=true', '--lockfile-version=3', '--prefer-offline'], app);
// npm 11.19 validates unresolved optional dependencies even with --omit=optional.
// Record absent platform siblings just as the retained offline consumer does.
// Preserve every resolved archive, including the explicitly installed addon.
const lockPath = join(app, 'package-lock.json');
const appLock = JSON.parse(await readFile(lockPath, 'utf8'));
const packages = appLock.packages;
for (const name of Object.keys(packages['node_modules/ndarx'].optionalDependencies)) {
  if (!packages['node_modules/' + name]) {
    packages['node_modules/ndarx/node_modules/' + name] ??= { optional: true };
  }
}
await writeFile(lockPath, JSON.stringify(appLock, null, 2) + '\n');
run(process.execPath, ['-e', `
  const assert = require('node:assert/strict');
  assert.equal(require('ndarx').tier, '${tier}');
  console.log('ndarx backend:', require('ndarx').tier);
`], { cwd: app });
npm(['start'], app);
console.log('Ready in', app);
console.log('Edit main.ts and run npm start in that directory. Keep vendor/ for local reinstalls.');
