import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

type CapabilitySection = Record<string, string[]>;
type CapabilityManifest = {
  schemaVersion: number;
  categories: Record<string, string>;
  topLevelExports: CapabilitySection;
  ndArrayPrototype: CapabilitySection;
};
type Snapshot = {
  flavor?: 'scalar' | 'simd' | 'relaxed-simd';
  topLevelExports: Array<{ name: string; kind: string }>;
  ndArrayPrototype: Array<{ name: string; kind: string }>;
  safety: {
    toF64View: {
      present: boolean;
      returnsNull: boolean;
    };
  };
};
type CheckerModule = {
  canonicalCapabilityKey(key: PropertyKey): string;
  validateAdapterCapabilitiesData(
    manifest: unknown,
    snapshots: unknown,
  ): { errors: string[] };
};

const ROOT = process.cwd();
const MANIFEST_PATH = join(ROOT, 'docs', 'adapter-capabilities.json');
let checker: CheckerModule;

beforeAll(async () => {
  checker = await import('../../scripts/check-adapter-capabilities.mjs') as CheckerModule;
});

const loadManifest = (): CapabilityManifest => JSON.parse(
  readFileSync(MANIFEST_PATH, 'utf8'),
) as CapabilityManifest;

const namesFor = (section: CapabilitySection): string[] => Object.values(section).flat();

const descriptors = (names: readonly string[]) => names.map((name) => ({
  name,
  kind: 'function',
}));

const syntheticSnapshots = (manifest: CapabilityManifest): {
  native: Snapshot;
  wasm: Snapshot;
} => {
  const requiredTop = manifest.topLevelExports.required;
  const optionalTop = manifest.topLevelExports['optional-accelerator'];
  const diagnosticTop = manifest.topLevelExports['native-only-diagnostic'];
  const requiredProto = manifest.ndArrayPrototype.required;
  const optionalProto = manifest.ndArrayPrototype['optional-accelerator'];
  const diagnosticProto = manifest.ndArrayPrototype['native-only-diagnostic'];
  return {
    native: {
      topLevelExports: descriptors([...requiredTop, ...optionalTop, ...diagnosticTop]),
      ndArrayPrototype: descriptors([...requiredProto, ...optionalProto, ...diagnosticProto]),
      safety: { toF64View: { present: true, returnsNull: true } },
    },
    wasm: {
      flavor: 'scalar',
      topLevelExports: descriptors([...requiredTop, ...optionalTop.slice(0, 2)]),
      ndArrayPrototype: descriptors([...requiredProto, ...optionalProto.slice(0, 2)]),
      safety: { toF64View: { present: false, returnsNull: true } },
    },
  };
};

describe('raw adapter capability manifest', () => {
  it('requires the owned Float64 typed-array conversion on both adapters', () => {
    const manifest = loadManifest();
    expect(manifest.ndArrayPrototype.required).toContain('toF64TypedArray');

    const snapshots = syntheticSnapshots(manifest);
    snapshots.wasm.ndArrayPrototype = snapshots.wasm.ndArrayPrototype
      .filter((entry) => entry.name !== 'toF64TypedArray');
    const result = checker.validateAdapterCapabilitiesData(manifest, snapshots);
    expect(result.errors.some((error) => error.includes('toF64TypedArray')
      && error.includes('wasm'))).toBe(true);
  });

  it('names the well-known dispose symbol independently of Node version', () => {
    const manifest = loadManifest();
    expect(manifest.ndArrayPrototype['optional-accelerator']).toContain('symbol:dispose');
    expect(checker.canonicalCapabilityKey(Symbol.dispose)).toBe('symbol:dispose');
    expect(checker.canonicalCapabilityKey(Symbol('nodejs.dispose'))).toBe('symbol:nodejs.dispose');
  });

  it('accepts a complete native/Wasm classification with asymmetric optional surfaces', () => {
    const manifest = loadManifest();
    const result = checker.validateAdapterCapabilitiesData(
      manifest,
      syntheticSnapshots(manifest),
    );
    expect(result.errors).toEqual([]);
  });

  it.each(['simd', 'relaxed-simd'] as const)('requires the dense XYZ function on %s Wasm', flavor => {
    const manifest = loadManifest();
    const snapshots = syntheticSnapshots(manifest);
    snapshots.wasm.flavor = flavor;
    const errors = () => checker.validateAdapterCapabilitiesData(manifest, snapshots).errors;
    expect(errors()).toContainEqual(expect.stringContaining('selectDenseXYZ'));
    const descriptor = { name: 'selectDenseXYZ', kind: 'object' };
    snapshots.wasm.topLevelExports.push(descriptor);
    expect(errors()).toContainEqual(expect.stringContaining('selectDenseXYZ'));
    descriptor.kind = 'function';
    expect(errors()).toEqual([]);
  });

  it('rejects SIMD-only exports on scalar Wasm or native and requires an identified flavor', () => {
    const manifest = loadManifest();
    const snapshots = syntheticSnapshots(manifest);
    const errors = () => checker.validateAdapterCapabilitiesData(manifest, snapshots).errors;
    snapshots.native.topLevelExports.push({ name: 'selectDenseXYZ', kind: 'function' });
    snapshots.wasm.topLevelExports.push({ name: 'selectDenseXYZ', kind: 'function' });
    expect(errors()).toContainEqual(expect.stringMatching(/selectDenseXYZ.*native/));
    expect(errors()).toContainEqual(expect.stringMatching(/selectDenseXYZ.*scalar/));
    delete snapshots.wasm.flavor;
    expect(errors()).toContainEqual(expect.stringContaining('snapshots.wasm.flavor'));
  });

  it('rejects an observed export without an explicit classification', () => {
    const manifest = loadManifest();
    const snapshots = syntheticSnapshots(manifest);
    snapshots.wasm.topLevelExports.push({ name: 'newRawExport', kind: 'function' });
    const result = checker.validateAdapterCapabilitiesData(manifest, snapshots);
    expect(result.errors.some((error) => error.includes('newRawExport')
      && error.includes('unclassified'))).toBe(true);
  });

  it('rejects a required capability missing from one adapter', () => {
    const manifest = loadManifest();
    const snapshots = syntheticSnapshots(manifest);
    const required = manifest.ndArrayPrototype.required[0];
    snapshots.wasm.ndArrayPrototype = snapshots.wasm.ndArrayPrototype
      .filter((entry) => entry.name !== required);
    const result = checker.validateAdapterCapabilitiesData(manifest, snapshots);
    expect(result.errors.some((error) => error.includes(`required capability "${required}"`)
      && error.includes('wasm'))).toBe(true);
  });

  it('rejects required capabilities whose descriptor kinds diverge', () => {
    const manifest = loadManifest();
    const snapshots = syntheticSnapshots(manifest);
    const required = manifest.topLevelExports.required[0];
    const descriptor = snapshots.wasm.topLevelExports.find((entry) => entry.name === required);
    expect(descriptor).toBeDefined();
    descriptor!.kind = 'accessor';
    const result = checker.validateAdapterCapabilitiesData(manifest, snapshots);
    expect(result.errors.some((error) => error.includes(`required capability "${required}"`)
      && error.includes('descriptor kind'))).toBe(true);
  });

  it('rejects required exports with a non-callable descriptor kind', () => {
    const manifest = loadManifest();
    const snapshots = syntheticSnapshots(manifest);
    const required = manifest.topLevelExports.required[0];
    const descriptor = snapshots.native.topLevelExports.find((entry) => entry.name === required);
    expect(descriptor).toBeDefined();
    descriptor!.kind = 'object';
    const result = checker.validateAdapterCapabilitiesData(manifest, snapshots);
    expect(result.errors.some((error) => error.includes(`required capability "${required}"`)
      && error.includes('unsupported descriptor kind'))).toBe(true);
  });

  it('rejects duplicate classifications and stale manifest names', () => {
    const manifest = loadManifest();
    const snapshots = syntheticSnapshots(manifest);
    const duplicate = manifest.topLevelExports.required[0];
    manifest.topLevelExports['optional-accelerator'].push(duplicate);
    manifest.ndArrayPrototype['native-only-diagnostic'].push('staleRawMember');
    const result = checker.validateAdapterCapabilitiesData(manifest, snapshots);
    expect(result.errors.some((error) => error.includes(`${duplicate}`)
      && error.includes('more than once'))).toBe(true);
    expect(result.errors.some((error) => error.includes('staleRawMember')
      && error.includes('absent from both'))).toBe(true);
  });

  it('rejects unknown manifest categories and malformed or ambiguous observed descriptors', () => {
    const manifest = loadManifest();
    const snapshots = syntheticSnapshots(manifest);
    (manifest.topLevelExports as Record<string, unknown>).future = [];
    snapshots.native.topLevelExports[0] = { name: snapshots.native.topLevelExports[0].name, kind: '' };
    const duplicate = snapshots.native.ndArrayPrototype[0];
    snapshots.native.ndArrayPrototype.push({ ...duplicate });
    const result = checker.validateAdapterCapabilitiesData(manifest, snapshots);
    expect(result.errors.some((error) => error.includes('future')
      && error.includes('not a recognized'))).toBe(true);
    expect(result.errors.some((error) => error.includes('.kind')
      && error.includes('non-empty'))).toBe(true);
    expect(result.errors.some((error) => error.includes('duplicate observed name')
      && error.includes(duplicate.name))).toBe(true);
  });

  it('rejects missing or unknown category descriptions', () => {
    const manifest = loadManifest();
    const snapshots = syntheticSnapshots(manifest);
    delete (manifest as unknown as { categories?: unknown }).categories;
    let result = checker.validateAdapterCapabilitiesData(manifest, snapshots);
    expect(result.errors.some((error) => error.includes('manifest.categories')
      && error.includes('must describe'))).toBe(true);

    const restored = loadManifest();
    (restored.categories as Record<string, unknown>).future = 'not supported';
    result = checker.validateAdapterCapabilitiesData(restored, syntheticSnapshots(restored));
    expect(result.errors.some((error) => error.includes('manifest.categories.future')
      && error.includes('not a recognized'))).toBe(true);
  });

  it('rejects a raw live toF64View probe', () => {
    const manifest = loadManifest();
    const snapshots = syntheticSnapshots(manifest);
    snapshots.native.safety.toF64View.returnsNull = false;
    const result = checker.validateAdapterCapabilitiesData(manifest, snapshots);
    expect(result.errors.some((error) => error.includes('live storage views are forbidden')))
      .toBe(true);
  });

  it('rejects contradictory toF64View probe fields', () => {
    const manifest = loadManifest();
    const snapshots = syntheticSnapshots(manifest);
    snapshots.wasm.safety.toF64View = { present: false, returnsNull: false };
    const result = checker.validateAdapterCapabilitiesData(manifest, snapshots);
    expect(result.errors.some((error) => error.includes('returnsNull=true')
      && error.includes('absent'))).toBe(true);
  });

  it('keeps the checked-in manifest categories disjoint', () => {
    const manifest = loadManifest();
    for (const section of [manifest.topLevelExports, manifest.ndArrayPrototype]) {
      const all = namesFor(section);
      expect(new Set(all).size).toBe(all.length);
    }
  });
});
