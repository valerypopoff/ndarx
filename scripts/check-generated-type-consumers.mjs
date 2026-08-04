#!/usr/bin/env node

import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const DIST_INDEX = resolve(ROOT, 'dist', 'index.d.ts');
const DIST_EXPERIMENTAL = resolve(ROOT, 'dist', 'experimental.d.ts');
const TYPES_TSCONFIG = resolve(ROOT, 'tests', 'types', 'tsconfig.json');
const require = createRequire(import.meta.url);
const ts = require('typescript');

if (!existsSync(DIST_INDEX) || !existsSync(DIST_EXPERIMENTAL)) {
  throw new Error('generated declarations are missing; run npm run build:ts before npm run api:check');
}

const tsconfig = ts.readConfigFile(TYPES_TSCONFIG, ts.sys.readFile);
if (tsconfig.error) {
  throw new Error(ts.flattenDiagnosticMessageText(tsconfig.error.messageText, '\n'));
}
const parsedConfig = ts.parseJsonConfigFileContent(
  tsconfig.config,
  ts.sys,
  dirname(TYPES_TSCONFIG),
  undefined,
  TYPES_TSCONFIG,
);
if (parsedConfig.errors.length > 0) {
  throw new Error(
    parsedConfig.errors
      .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
      .join('\n'),
  );
}

const program = ts.createProgram(parsedConfig.fileNames, {
  ...parsedConfig.options,
  baseUrl: ROOT,
  noEmit: true,
  paths: {
    ndarx: [DIST_INDEX],
    'ndarx/experimental': [DIST_EXPERIMENTAL],
  },
  skipLibCheck: false,
});
const diagnostics = ts.getPreEmitDiagnostics(program);
if (diagnostics.length > 0) {
  for (const diagnostic of diagnostics) {
    const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
    if (!diagnostic.file || diagnostic.start === undefined) {
      console.error(message);
      continue;
    }
    const location = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
    console.error(
      `${relative(ROOT, diagnostic.file.fileName)}:${location.line + 1}:${location.character + 1}: ${message}`,
    );
  }
  process.exit(1);
}

console.log('Generated stable and experimental declaration consumers OK.');
