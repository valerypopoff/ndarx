#!/usr/bin/env node

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..');

function getCompatEntriesFromScript(compatScriptPath) {
  const content = readFileSync(compatScriptPath, 'utf-8');
  const marker = 'const COMPAT_ENTRIES =';
  const markerIdx = content.indexOf(marker);
  if (markerIdx === -1) {
    throw new Error('Could not find COMPAT_ENTRIES in generate-compat-matrix.mjs');
  }

  const arrayStart = content.indexOf('[', markerIdx);
  if (arrayStart === -1) {
    throw new Error('Could not find COMPAT_ENTRIES array start');
  }

  let depth = 0;
  let arrayEnd = -1;
  for (let i = arrayStart; i < content.length; i++) {
    const ch = content[i];
    if (ch === '[') depth += 1;
    if (ch === ']') {
      depth -= 1;
      if (depth === 0) {
        arrayEnd = i;
        break;
      }
    }
  }

  if (arrayEnd === -1) {
    throw new Error('Could not find COMPAT_ENTRIES array end');
  }

  const arrayLiteral = content.slice(arrayStart, arrayEnd + 1);
  return Function(`"use strict"; return (${arrayLiteral});`)();
}

function extractExportedSymbols(indexPath) {
  const src = readFileSync(indexPath, 'utf-8');
  const symbols = new Set();

  const exportBlocks = src.matchAll(/export\s*\{([\s\S]*?)\}\s*from\s*['"][^'"]+['"]/g);
  for (const block of exportBlocks) {
    const body = block[1].replace(/\/\/.*$/gm, '');
    const parts = body
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean)
      .filter((x) => !x.startsWith('//'));

    for (const part of parts) {
      if (part.startsWith('type ')) continue;
      const cleaned = part.replace(/\/\/.*$/, '').trim();
      if (!cleaned) continue;
      const aliasSplit = cleaned.split(/\s+as\s+/i);
      const exportedName = (aliasSplit[1] || aliasSplit[0]).trim();
      if (!exportedName) continue;
      if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(exportedName)) {
        symbols.add(exportedName);
      }
    }
  }

  return symbols;
}

function listTestFiles(dir) {
  const out = [];
  const walk = (cur) => {
    for (const entry of readdirSync(cur, { withFileTypes: true })) {
      const full = join(cur, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.endsWith('.test.ts')) {
        out.push(full);
      }
    }
  };
  walk(dir);
  return out;
}

function collectTestedSymbols(testFiles, symbols) {
  const tested = new Set();
  const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  for (const file of testFiles) {
    const content = readFileSync(file, 'utf-8');
    for (const symbol of symbols) {
      if (tested.has(symbol)) continue;
      const re = new RegExp(`\\b${escaped(symbol)}\\b`);
      if (re.test(content)) tested.add(symbol);
    }
  }

  return tested;
}

function isIntentionalOmission(entry) {
  if (entry.intentionalOmission === true) return true;
  const notes = String(entry.notes || '').toLowerCase();
  return notes.includes('intentional deviation') || notes.includes('not applicable to js runtime');
}

function symbolCandidatesFromEntry(entry) {
  const candidates = new Set();

  const numpyMatches = String(entry.numpy || '').match(/np\.([a-zA-Z_][a-zA-Z0-9_]*)/g) || [];
  for (const m of numpyMatches) {
    candidates.add(m.replace(/^np\./, '').split('.').pop());
  }

  const ndarx = String(entry.ndarx || '');
  const ndarxMatches = ndarx.match(/[a-zA-Z_][a-zA-Z0-9_]*(?=\()/g) || [];
  for (const name of ndarxMatches) {
    if (name !== 'a') candidates.add(name);
  }

  return [...candidates].filter(Boolean);
}

export function checkCompatDrift({
  indexPath = join(ROOT, 'js', 'index.ts'),
  compatScriptPath = join(ROOT, 'scripts', 'generate-compat-matrix.mjs'),
  testsDir = join(ROOT, 'tests'),
} = {}) {
  const entries = getCompatEntriesFromScript(compatScriptPath);
  const exported = extractExportedSymbols(indexPath);
  const testFiles = listTestFiles(testsDir);
  const tested = collectTestedSymbols(testFiles, exported);

  const findings = [];
  for (const entry of entries) {
    if (entry.status !== 'unsupported') continue;
    if (isIntentionalOmission(entry)) continue;

    const candidates = symbolCandidatesFromEntry(entry);
    const matched = candidates.find((name) => exported.has(name) && tested.has(name));
    if (!matched) continue;

    findings.push({
      numpy: entry.numpy,
      ndarx: entry.ndarx,
      symbol: matched,
      message: `${entry.numpy} is marked unsupported, but symbol "${matched}" is exported and covered by tests.`,
    });
  }

  return {
    findings,
    exportedCount: exported.size,
    testedCount: tested.size,
    testFileCount: testFiles.length,
  };
}

function main() {
  const report = checkCompatDrift();
  if (report.findings.length > 0) {
    console.error('Compatibility drift detected:');
    for (const f of report.findings) {
      console.error(`- ${f.message}`);
    }
    process.exit(1);
  }

  console.log(`Compatibility drift check passed (${report.exportedCount} exports scanned, ${report.testedCount} referenced in ${report.testFileCount} test files).`);
}

if (basename(process.argv[1] || '') === 'check-compat-drift.mjs') {
  main();
}
