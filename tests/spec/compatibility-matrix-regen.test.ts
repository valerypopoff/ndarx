import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test, expect } from 'vitest';
import { countTestDefinitions } from '../../scripts/count-test-definitions.mjs';

test('counts static test declarations without counting methods, comments or source strings', () => {
  expect(countTestDefinitions(`
    // test('ignored', fn)
    const source = "it('ignored', fn)";
    if (/x/.test(source)) obj.test(source);
    it('simple', fn);
    test('another', fn);
    it.each([1, 2])('table', fn);
    it.runIf(enabled)('conditional', fn);
    test.skipIf(!enabled)('conditional', fn);
  `)).toBe(5);
});

type CompatEntry = {
  numpy: string;
  ndarx: string;
  category: string;
  status: 'implemented' | 'partial' | 'unsupported';
  notes: string;
  intentionalOmission?: boolean;
};

type CompatJson = {
  totalTracked: number;
  implemented: number;
  partial: number;
  unsupported: number;
  unsupportedOnly: number;
  intentionallyOmitted: number;
  entries: CompatEntry[];
};

const ROOT = process.cwd();
const MATRIX_MD_PATH = join(ROOT, 'docs', 'compatibility-matrix.md');
const MATRIX_JSON_PATH = join(ROOT, 'docs', 'compatibility-matrix.json');

function isIntentionalOmission(entry: CompatEntry): boolean {
  if (entry.intentionalOmission === true) return true;
  const notes = String(entry.notes || '').toLowerCase();
  return notes.includes('intentional deviation') || notes.includes('not applicable to js runtime');
}

function percent(count: number, total: number): string {
  if (total === 0) return '0.0%';
  return `${(count / total * 100).toFixed(1)}%`;
}

describe('compatibility matrix regeneration invariants', () => {
  test('markdown and json summary stay internally consistent', () => {
    const md = readFileSync(MATRIX_MD_PATH, 'utf-8');
    const jsonRaw = readFileSync(MATRIX_JSON_PATH, 'utf-8');
    const data = JSON.parse(jsonRaw) as CompatJson;

    const implemented = data.entries.filter((e) => e.status === 'implemented').length;
    const partial = data.entries.filter((e) => e.status === 'partial').length;
    const unsupported = data.entries.filter((e) => e.status === 'unsupported').length;
    const intentionallyOmitted = data.entries.filter(
      (e) => e.status === 'unsupported' && isIntentionalOmission(e),
    ).length;
    const unsupportedOnly = unsupported - intentionallyOmitted;

    expect(data.totalTracked).toBe(data.entries.length);
    expect(data.implemented).toBe(implemented);
    expect(data.partial).toBe(partial);
    expect(data.unsupported).toBe(unsupported);
    expect(data.intentionallyOmitted).toBe(intentionallyOmitted);
    expect(data.unsupportedOnly).toBe(unsupportedOnly);

    expect(implemented + partial + unsupported).toBe(data.totalTracked);

    expect(md).toContain(`Analogue exists | ${implemented} | ${percent(implemented, data.totalTracked)} |`);
    expect(md).toContain(`Supported subset or intentional analogue | ${partial} | ${percent(partial, data.totalTracked)} |`);
    expect(md).toContain(`| ❌ Unsupported (not intentionally omitted) | ${unsupportedOnly} | ${percent(unsupportedOnly, data.totalTracked)} |`);
    expect(md).toContain(`Intentionally omitted / out of scope | ${intentionallyOmitted} | ${percent(intentionallyOmitted, data.totalTracked)} |`);

    expect(md.includes('Not supported in ndarx (or intentionally omitted for JS runtime constraints).')).toBe(false);
  });
});
