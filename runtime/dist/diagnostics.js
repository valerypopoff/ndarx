"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.show_runtime = void 0;
exports.showRuntime = showRuntime;
const loader_js_1 = require("./loader.js");
/**
 * Return sanitized runtime and backend diagnostics suitable for bug reports.
 *
 * Native loader exception messages and filesystem paths are intentionally not
 * exposed. `nativeFallbackReason` is a stable category rather than raw error
 * text. `platform.package` names the platform package associated with an
 * active native tier; it is null for Wasm and does not expose a filesystem
 * loading path.
 */
function showRuntime() {
    return Object.freeze({
        package: Object.freeze({
            name: 'ndarx',
            version: loader_js_1.loaderRuntimeMetadata.packageVersion,
            buildIdentity: loader_js_1.loaderRuntimeMetadata.buildIdentity,
        }),
        backend: Object.freeze({
            tier: loader_js_1.loaderRuntimeMetadata.backend,
            wasmFlavor: loader_js_1.loaderRuntimeMetadata.wasmFlavor,
            nativeFallbackReason: loader_js_1.loaderRuntimeMetadata.nativeFallbackReason,
        }),
        platform: Object.freeze({
            target: loader_js_1.loaderRuntimeMetadata.platformTarget,
            package: loader_js_1.loaderRuntimeMetadata.platformPackage,
            os: process.platform,
            arch: process.arch,
        }),
        runtime: Object.freeze({
            engine: 'node',
            node: process.version,
            v8: process.versions.v8,
            napi: process.versions.napi ?? null,
            modules: process.versions.modules ?? null,
        }),
    });
}
/** Contracted snake_case compatibility alias. */
exports.show_runtime = showRuntime;
//# sourceMappingURL=diagnostics.js.map