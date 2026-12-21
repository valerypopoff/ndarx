import { loaderRuntimeMetadata } from './loader.js';

export type NativeFallbackReason =
  | 'forced-wasm'
  | 'native-package-missing'
  | 'native-binary-incompatible'
  | 'native-load-failed';

export interface RuntimeInfo {
  readonly package: {
    readonly name: 'ndarx';
    readonly version: string;
    readonly buildIdentity: string | null;
  };
  readonly backend: {
    readonly tier: 'native' | 'wasm';
    readonly wasmFlavor: 'scalar' | 'simd' | 'relaxed-simd' | null;
    readonly nativeFallbackReason: NativeFallbackReason | null;
  };
  readonly platform: {
    readonly target: string;
    readonly package: string | null;
    readonly os: NodeJS.Platform;
    readonly arch: string;
  };
  readonly runtime: {
    readonly engine: 'node';
    readonly node: string;
    readonly v8: string;
    readonly napi: string | null;
    readonly modules: string | null;
  };
}

/**
 * Return sanitized runtime and backend diagnostics suitable for bug reports.
 *
 * Native loader exception messages and filesystem paths are intentionally not
 * exposed. `nativeFallbackReason` is a stable category rather than raw error
 * text. `platform.package` names the platform package associated with an
 * active native tier; it is null for Wasm and does not expose a filesystem
 * loading path.
 */
export function showRuntime(): RuntimeInfo {
  return Object.freeze({
    package: Object.freeze({
      name: 'ndarx' as const,
      version: loaderRuntimeMetadata.packageVersion,
      buildIdentity: loaderRuntimeMetadata.buildIdentity,
    }),
    backend: Object.freeze({
      tier: loaderRuntimeMetadata.backend,
      wasmFlavor: loaderRuntimeMetadata.wasmFlavor,
      nativeFallbackReason: loaderRuntimeMetadata.nativeFallbackReason,
    }),
    platform: Object.freeze({
      target: loaderRuntimeMetadata.platformTarget,
      package: loaderRuntimeMetadata.platformPackage,
      os: process.platform,
      arch: process.arch,
    }),
    runtime: Object.freeze({
      engine: 'node' as const,
      node: process.version,
      v8: process.versions.v8,
      napi: process.versions.napi ?? null,
      modules: process.versions.modules ?? null,
    }),
  });
}

/** Contracted snake_case compatibility alias. */
export const show_runtime: typeof showRuntime = showRuntime;
