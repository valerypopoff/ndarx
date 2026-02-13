# ndarx vX.Y.Z Release Notes

> **Date:** YYYY-MM-DD
> **Git tag:** vX.Y.Z

## Compatibility Changes

<!-- List any NumPy compatibility changes: new APIs, behavior changes, fixed deviations -->

| Change | NumPy equivalent | Status |
|--------|-----------------|--------|
| <!-- e.g. Added np.meshgrid --> | <!-- np.meshgrid --> | <!-- ✅ New --> |

### Compatibility Matrix Delta

<!-- Run `node scripts/generate-compat-matrix.mjs` and compare with previous release -->

- **New implementations:** <!-- count -->
- **Upgraded partial → implemented:** <!-- count -->
- **New tracked APIs:** <!-- count -->

## Performance Changes

<!-- Run benchmarks and compare against previous baseline -->
<!-- `node benchmarks/regression.mjs --threshold 10` -->

| KPI | Previous (ops/s) | Current (ops/s) | Delta |
|-----|------------------|-----------------|-------|
| <!-- e.g. sum_1M --> | <!-- --> | <!-- --> | <!-- +5% --> |

### Wasm Tier Report

<!-- Run `node benchmarks/wasm-report.mjs` and summarize native:wasm ratios -->

- **Median native:wasm ratio:** <!-- e.g. 1.8x -->
- **Worst-case ratio:** <!-- e.g. 4.2x for ... -->

## Tier Parity

<!-- List any native/wasm behavior differences introduced or resolved -->

| API | Native | Wasm | Notes |
|-----|--------|------|-------|
| <!-- e.g. fft --> | <!-- ✅ --> | <!-- ✅ --> | <!-- --> |

## New Features

<!-- Bullet list of new user-facing features -->

## Bug Fixes

<!-- Bullet list of bug fixes -->

## Breaking Changes

<!-- Any breaking changes to the public API -->

## Checklist

- [ ] `cargo test -p ndarx-core` passes
- [ ] `npm run test:ci` passes
- [ ] `npm run test:ci:wasm:all` passes
- [ ] `node benchmarks/regression.mjs --threshold 10` passes
- [ ] `node scripts/generate-compat-matrix.mjs` updated
- [ ] `node scripts/generate-perf-report.mjs` run
- [ ] Compatibility matrix reviewed for accuracy
