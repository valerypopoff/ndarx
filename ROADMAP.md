# ndarx Alpha-to-Beta Roadmap

Last reviewed: 2026-09-23 (A1.4/A2 source work is DONE locally. Committed
`c247570` passed its own clean-source A3 matrix; the subsequent package/publication snapshot
source repair reopens A3. Hosted archives, canaries and
publication remain unverified.)

2026-09-27 local-first update: the prospective Q1 stability-repair comparator
and documentation are implemented, but a fresh current-source sum pair stopped
on 7.87% candidate within-run MAD at 1M. Under the bounded retry rule Q1
measured acceptance is blocked, not a speed win. Self-run packed native and
forced-Wasm consumer smokes pass on Windows/Node 22; they do not replace a
new exact-SHA A3, hosted A4 or independent A5 reports. No paid rehearsal or
publication was started. See the active status in `plan.md`.

This is the concise milestone and release-gate view after the pre-alpha recovery.
[`PRODUCT.md`](PRODUCT.md) owns the product and support contract; the
[remaining-work map in `plan.md`](plan.md#remaining-work-implementation-map) is the detailed
status ledger. The focused documents under [`docs/`](docs/) own implementation, testing,
compatibility, performance, and release procedures. A milestone status change is valid only when
this file and `plan.md` agree. The staged work for closing measured native and Wasm performance
gaps without regressing current strengths lives in
[`docs/performance-catch-up-plan.md`](docs/performance-catch-up-plan.md).

The [forward execution plan](docs/alpha-execution-plan.md) connects a newly validated
hardened source SHA to hosted archives and independent applications, then to current competitor
measurements, a supported bottleneck improvement and evidence-backed beta scope.

## Recommendation

Do not label the next release beta. Ship a deliberately narrow `0.1.0-alpha.1`, use it to validate installation and semantics with real consumers, then earn `0.1.0-beta.1` through API stability, full target-dtype evidence, repeated releases, and a measured soak period.

The active delivery milestone is **OPEN**: one immutable, installable candidate used
successfully by two independent developers in real workflows, followed by a reviewed
publish/no-publish decision. The [alpha delivery plan](docs/alpha-delivery-plan.md) owns
packets A0–A5: readiness, bounded contract/workflow work, performance dispositions,
clean source freeze, hosted archives and independent integrations. A6 is separately
authorized publication and seven-day validation. Verified completed product slices and A1.4
scorecard tooling remain DONE locally; neither planning nor local tests complete
candidate-specific release gates. Q1/Q2 remain
the performance track, without making universal NumPy parity an alpha requirement.

The shortest credible path is:

1. review and freeze the implemented API, numeric, type and package contract at one full SHA;
2. run that SHA through hosted quality, detectors, archive consumers and required observations;
3. retain the single validated candidate bundle;
4. give that bundle to canary users and promote it after their success;
5. publish an alpha and operate it through several feedback releases; and
6. freeze the contract and complete the stronger beta evidence.

Alpha should be smaller than the prototype. Beta should be more stable, not merely larger.

## Current implementation checkpoint

The source tree now contains the local alpha-candidate implementation. It is
still **not an alpha release or an alpha-ready retained artifact**: hosted
detector evidence, protected release authority, independent canaries,
publication, and time-based soak gates cannot be manufactured in a source
checkout.

The September implementation closed the remaining source gaps in the release lifecycle:
candidate schema 2 now binds the complete retained alpha observation set, and candidate version
validation accepts the recovery `alpha.N` line while keeping alpha.1 bootstrap and later-alpha
OIDC authority separate. The controlled benchmark workflow still needs R5.1-B1–B3 before it can
enforce beta retained-report floors; provisioning a runner alone cannot complete that work.

The completed source packet is documented in
[`alpha candidate lifecycle closure`](docs/alpha-candidate-lifecycle-plan.md). Its fixed
four-report profile, portable candidate schema 2, and follow-up-alpha authority now await their
first hosted rehearsal and the separate external release gates.

All package and Cargo manifests are now synchronized at <!-- ndarx-claim: checkout-package-version -->`0.1.0-alpha.1`<!-- /ndarx-claim -->. That is a
source-controlled candidate version, not evidence that an immutable candidate
exists or that any package is publishable. The release-channel guard still
rejects `0.0.1` and every invalid channel. The first actual candidate must be
created by a reviewed `release.yml` rehearsal at one exact SHA and then be
promoted only through its retained evidence record; the `contractVersion` in
the public manifest names the intended contract, not a completed external
release. The intended first external candidate remains
<!-- ndarx-claim: planned-alpha-version -->`0.1.0-alpha.1`<!-- /ndarx-claim -->.

| Area | Implemented in this checkout | Evidence still required outside this checkout |
|---|---|---|
| Product and API | `ndarx` is a machine-checked alpha surface, `ndarx/experimental` owns the prototype long tail, and the generated reference is driven by the public-contract and Tier-1 manifests. | Review the final candidate contract against real canary use before freezing it. |
| Numeric semantics | Integer add/subtract/multiply/power paths use exact modular typed kernels across contiguous, strided, broadcast, scalar, `out=`, and in-place paths. Integer reductions use checked exact accumulation and reject unsafe JavaScript scalar results. The supported alpha facade deliberately restricts broader arithmetic to recorded dtype roles. | Run the same immutable candidate under the hosted native/Wasm and detector matrices. BigInt-backed 64-bit integer arithmetic remains outside alpha. |
| Compatibility | The Tier-1 manifest has <!-- ndarx-claim: tier1-operation-count -->57<!-- /ndarx-claim --> records: <!-- ndarx-claim: parity-tested-count -->50<!-- /ndarx-claim --> `parity-tested`, <!-- ndarx-claim: supported-subset-count -->3<!-- /ndarx-claim --> `supported subset`, and <!-- ndarx-claim: intentional-analogue-count -->4<!-- /ndarx-claim --> `intentional analogue`; no stable-root operation is presence-only. The direct <!-- ndarx-claim: direct-alpha-selection-count -->204<!-- /ndarx-claim -->-case alpha selection and a separate deterministic <!-- ndarx-claim: randomized-case-count -->336<!-- /ndarx-claim -->-case, <!-- ndarx-claim: randomized-family-count -->8<!-- /ndarx-claim -->-family randomized corpus run through the supported root in native and forced-Wasm processes. All three packaged Wasm flavors cover the compact workflow. | Attach hosted results for every retained runtime class to the candidate. |
| Types and errors | Supported declarations are separately generated and checked for `any`, invalid overloads have negative compile tests, and supported calls normalize failures to documented `NdarxError` codes. | Verify declarations and error codes again from the exact retained archives and public registry installs. |
| Safety and memory | Miri/ASan/fuzz workflows, three bounded targets with reviewed seed corpora, checked metadata arithmetic, the temporary 1 GiB per-array limit, and a repeat-workload RSS/allocation-failure check are wired into release prerequisites. | Hosted pinned Miri, full scalar ASan, pull-request fuzz smokes, the longer scheduled campaigns, and review of any detector artifacts must be green on one immutable SHA. |
| Distribution | One seven-target contract owns platform manifests, Node <!-- ndarx-claim: node-engine-range -->`>=22 <23 || >=24 <25`<!-- /ndarx-claim -->, explicit OS/ABI floors, retained native/Wasm archive tests, root-only optional selection, temporary-registry rehearsal, supply-chain metadata, and post-publication verification. | The full retained-artifact matrix must complete in hosted CI; local platform evidence is not a substitute for the other six native targets. |
| Release authority | Quality and extended safety workflows are hard prerequisites; local policy, archive validation, temporary-registry, bootstrap/OIDC, root-last, post-publish, containment machinery, and a 30-day candidate-record/promotion firewall exist. `release.yml` now rehearses only, while `publish-candidate.yml` consumes the named prior-run artifact without rebuilding. | Run and retain the first hosted candidate, configure protected GitHub/npm authority, have reviewers approve the exact run/attempt/tag/digest tuple, and perform the real bootstrap. |
| Documentation and diagnostics | Focused install, runtime, API, limitations, release, and example documentation exists; diagnostics report version, backend, Wasm flavor, target, package, build identity, and a sanitized fallback reason. | Two independent users must install the same retained digest and complete the documented examples before publication. |
| Performance and users | Functional regression tooling, a bounded alpha memory check, and a manifest-driven operation-aligned ndarx/NumPy/JavaScript report exist. Clean build identities, emitted-JavaScript closure digests, installed package-root isolation, shared retained comparison/Wasm/memory provenance, and retained-runner isolation tests are implemented. Stable metadata/binary dispatch, core output construction, cumulative/concatenate paths, and matmul dispatch have been hardened. No current ratio is a release claim. | Measure one immutable candidate under fixed-one-thread and inherited-thread policies on a controlled host, protect reviewed baselines for beta acceptance, and complete the M7 adoption/30-day gates. Local diagnostic optimization follows the active plan without claiming protected acceptance. |

The recovery baseline included four known wrong-result classes: `uint32`
multiplication through floating traversal, layout-dependent integer overflow,
saturating integer power, and unsafe-number weak-integer classification. They
now have deterministic regressions and one layout-independent rule. Keeping
those examples here records why M2 remains a release gate: any future recurrence
is a severity-1 failure, not an experimental-surface allowance.

### Milestone status

| Milestone | Checkout status | What remains |
|---|---|---|
| M0 | Automation implemented; local format, lint, unit, audit, and contract checks are available. | One immutable hosted SHA and captured CI/safety evidence. |
| M1 | Implemented locally. | Final candidate review and retained-package confirmation. |
| M2 | Implemented locally for the alpha contract and the explicitly retained integer semantics. | Hosted cross-backend confirmation on the immutable candidate. |
| M3 | Direct and deterministic bounded randomized Tier-1 conformance, safety harnesses, and CI policy are implemented locally. | Hosted detectors/extended fuzz on the candidate and artifact review. |
| M4 | Initial release/registry/supply-chain machinery, retained observation binding, follow-up-alpha policy, retention and promotion firewall implemented locally. | Protected authority and exact hosted execution. |
| M5 | Documentation, generated reference, examples, diagnostics, limitations, checklist and bounded current-claim checking DONE locally. | Empty-project canaries and exact retained link/sample evidence. |
| M6 | Version synchronization and candidate machinery exist; `c247570` passed a historical clean-SHA A3. The later package/publication snapshot repair has focused checks but no new A3. | Freeze and run A3 on the successor, then obtain authorization and run hosted A4 on that exact source, retain its archives/observations, complete two canaries, and obtain separate publication approval, trusted-publisher setup, public verification and seven-day validation. |
| M7 | Not started. | Multiple real alpha releases, external adoption, operational feedback, and the 30-day clean window. |
| M8 | Not started. | Contract freeze, selected interchange, full beta dtype matrix, protected performance/memory gates, and `beta.1` release approval. |

## Release stages

| Stage | Meaning | Required evidence |
|---|---|---|
| Current pre-alpha | Source-checkout development; broad changes are allowed. | Local correctness and recovery evidence. |
| Invited-test candidate (A4) | One validated archive bundle is ready for independent testing. | Clean source validation, hosted prerequisite/runtime/archive/registry rehearsal, four valid alpha observations and passing alpha memory. Independent canaries follow in A5. |
| Alpha-ready candidate (A5) | The same immutable bundle is ready for a publish decision. | All pre-publication alpha gates below, including two successful same-digest independent integrations and explicit issue dispositions. |
| `0.1.0-alpha.1` | Public, narrow preview on npm tag `next`; API changes remain expected. | Verified publication, root-only registry installs, and clear known limitations. |
| Alpha-validated | The release process and contract have survived real use. | At least a seven-day public soak with no open severity-0 or severity-1 issue. |
| `0.1.0-beta.1` | Feature-frozen `v0.1` contract; only corrective breaking changes remain acceptable. | Multiple alphas, full beta matrix, external adoption, support operations, protected performance/memory evidence, and a 30-day stability window. |
| `0.1.0-rc.1` | Exact stable candidate. | No planned contract changes; upgrade, release, and rollback rehearsals pass. |
| `0.1.0` | First supported release on npm tag `latest`. | Separate stable-release approval after the release candidate succeeds. |

Severity vocabulary used by the gates:

- **Severity 0:** memory unsafety, data corruption, compromised release authority, malicious package contents, or a broadly unusable release.
- **Severity 1:** a wrong Tier-1 result, crash, invalid declarations, failed install on a supported target, or backend-specific contract break.
- **Severity 2:** bounded performance regression, confusing diagnostics, or a documented feature limitation with a viable workaround.
- **Severity 3:** polish, discoverability, or unsupported-surface requests.

## Product decisions to lock before implementation

### 1. Supported and experimental entry points

The root `ndarx` entry point should contain only the alpha contract, product diagnostics, and the types needed to use it. Move the broad prototype to `ndarx/experimental` and do not import that module from the root as a side effect.

In particular:

- false `__dlpack__` feature detection, Array API placeholders, `memmap`, introspection stubs, private JSON/gzip “npz” analogues, and raw binding helpers must not appear on the supported root;
- address-derived helpers such as `bufferPtr()` must be removed from the supported interface or replaced with a non-address identity token; `sharesMemory()` is the public aliasing query;
- `NdArray` prototypes must not be patched with non-protocol experimental methods when the root is imported;
- every root runtime export and public method must map to an explicit support or diagnostic record; and
- every experimental export must be clearly typed and documented as unstable, without NumPy parity language.

### 2. Staged dtype contract

The final `v0.1` target remains the nine real dtypes in [`PRODUCT.md`](PRODUCT.md). The first alpha should promise less:

- `float64` for the full alpha arithmetic, reduction, joining, and linear-algebra workflow;
- `bool` for masks, predicates, and comparison results;
- exact, explicitly scoped integer index and shape results; and
- any additional real dtype only after its complete declared operation/layout/error matrix passes.

`float16`, `int64`, `uint64`, `complex64`, and `complex128` remain experimental. The TypeScript surface must distinguish alpha dtypes from experimental labels. If integer arithmetic is not completed for alpha, supported operations must reject those combinations rather than silently route them through lossy `f64` traversal.

Beta must either complete the promised `bool`, 8/16/32-bit signed/unsigned integer, `float32`, and `float64` matrix or deliberately revise the final `v0.1` contract before the beta freeze.

### 3. Golden workflow and exact operation list

The documented preprocessing workflow is the product spine. Promote its real behavior—nested construction, axis mean and standard deviation, broadcasting arithmetic, and nested conversion—into the manifest. Add the intended TypedArray and Buffer exchange paths because they are part of the product statement.

No alpha-root operation may remain `exists`. Promote it with exact evidence, narrow it to a documented subset, or move it to `ndarx/experimental`.

### 4. Backend and platform support

Native remains primary and Node-targeted Wasm remains fallback. Both must share public identity, dtype, shape, values, mutability, aliasing, and error codes for every contracted case.

Support only the Node majors and OS/ABI floors that are actually tested. The
checkout now declares `>=22 <23 || >=24 <25`, so odd-numbered and future Node
majors are not implied. Node 22 and 24 are the current LTS targets; re-evaluate
the matrix at beta freeze against the [official Node release schedule](https://nodejs.org/en/about/previous-releases).

### 5. Scope exclusions

Do not make complete NumPy coverage, complex arithmetic, BigInt-backed 64-bit integers, genuine DLPack, Array API conformance, browser support, GPU support, Windows arm64, OpenBLAS/MKL, or bit-for-bit cross-backend floating reductions alpha blockers.

For beta, choose one real ecosystem interchange based on canary demand. Prefer genuine `.npy`/`.npz` if Python exchange dominates, or Arrow if Node data pipelines dominate; do not ship both as shallow name analogues.

## Critical path

```mermaid
flowchart LR
  L["A1/A2 and historical c247570 A3 DONE locally"] --> RC["New-source A3, then operator-approved A4 rehearsal"]
  A0["A0 operator/access and tester scheduling"] --> H
  RC --> H["R1 + R2 hosted proof and one retained bundle"]
  H --> M6["M6 Canaries on the same manifest bytes"]
  M6 --> P["Protected no-rebuild promotion"]
  P --> A1["0.1.0-alpha.1"]
  A1 --> M7["M7 Alpha operation and feedback"]
  M7 --> M8["M8 Beta hardening and freeze"]
  M8 --> B1["0.1.0-beta.1"]
  R5A["R5.1-A provenance DONE locally"] --> R5B["Controlled baselines and trusted enforcement"]
  R5B --> M8
```

Architecture cleanup and performance work run alongside the alpha critical path only when they
reduce contract risk. R4.3 claim tooling and R5.1-A retained provenance are already DONE
locally; fresh candidate-specific validation is still required. Retained provenance is
mandatory for A4 even without a speed claim. Controlled comparative acceptance is additional
only for quantitative speed claims and remains a beta prerequisite. Large mechanical rewrites
must not delay semantic evidence.

**Next packet:** the [exact `c247570` A3 evidence](docs/alpha-candidate-evidence.md)
qualifies that historical source locally, not the later package/publication snapshot repair or
a hosted archive. Review/freeze the repair and rerun A3 on its new SHA. The
intended operator can then arrange authorized hosted A4, retain the root plus seven native
archives and four original archive-bound observations, then hand that same
unexpired bundle to two independent real-application canaries.
A1's product/scorecard tooling is DONE locally, not a proven 80% result. The no-speed-claim alpha may leave Q1/Q2 and the current
scorecard open; the A4 observations and A5 canaries remain mandatory.

M0-M5 remain the evidence categories below, but they are not a license to collect final release
proof from a mutable pre-candidate checkout. A hosted readiness run before the version change is
useful diagnosis only. After the release-candidate commit changes any source, manifest,
documentation, generated contract, or workflow input, the final M0/M3/M4/M5 evidence must be
rerun on that exact SHA through the R1/R2 campaign.

## M0 - Prove the recovery baseline in hosted systems

Priority: P0

Dependency: none for a readiness run; the alpha-go proof depends on the frozen M6 candidate SHA

Work:

- put the exact readiness or release-candidate SHA through main CI on Linux, macOS, and Windows;
- run the pinned Miri, AddressSanitizer, and bounded fuzz workflow on that SHA;
- confirm `0.0.1` is intentionally rejected by publication policy and use the implemented,
  explicitly non-publishable rehearsal mode for the full candidate matrix;
- capture workflow links, toolchain versions, audit results, and any accepted warning in one baseline issue; and
- treat detector, cross-platform, or clean-checkout failures as product failures, not infrastructure noise, until diagnosed.

Exit:

- every main CI and safety job is green on one immutable SHA;
- npm audits have no high-severity finding;
- RustSec has no vulnerability or unsoundness advisory, with only explicitly reviewed informational warnings; and
- policy tests still reject `0.0.1` and invalid release channels. For alpha go, all preceding
  evidence must be from the frozen `0.1.0-alpha.1` candidate, not an earlier readiness SHA.

## M1 - Make the alpha contract mechanically enforceable

Priority: P0

Dependency: product decisions above; can overlap M0

Work:

1. Split `ndarx` and `ndarx/experimental` at the package `exports` boundary.
2. Extend the Tier-1 manifest into a versioned public-contract manifest that records:
   - every supported root value and method;
   - support category and related compatibility record;
   - dtype roles, arguments, layouts, outputs, errors, and backends;
   - stability level and known deviations; and
   - the exact golden-workflow step that consumes it, when applicable.
3. Add CI snapshots for CommonJS, ESM, and generated declarations. A root export not in the contract must fail CI.
4. Reconcile current mismatches:
   - nested `array(data, dtype?)` versus the legacy flat-array manifest record;
   - `std` and `variance` in the golden workflow;
   - TypedArray/Buffer import and export;
   - `copy`, `stack`, `vstack`, and `hstack` presence-only records; and
   - diagnostics such as `tier`, `wasmTierFlavor`, and `show_runtime`.
5. Remove false protocols and eager prototype patching from the supported import graph.
6. Define a stable `SupportedDType` separately from experimental dtype labels and make supported signatures use it; expand the union only when evidence promotes a dtype.
7. Replace `any` at Tier-1 loader boundaries with an explicit binding interface.
8. Fix reduction overloads so options without an axis do not claim an array result, and add negative compile tests for invalid calls.

Exit:

- every root export is supported or an explicit diagnostic;
- no root record is `exists`, `stub`, or knowingly misleading;
- importing the root does not load the experimental long tail or advertise false protocols;
- supported declarations contain no explicit or inferred `any` at the public boundary;
- CommonJS and ESM export snapshots agree; and
- the exact golden workflow is composed entirely of contracted operations.

## M2 - Establish one numeric and error contract

Priority: P0

Dependency: M1 contract decisions

Work:

- replace integer generic traversal through `f64` with typed kernels or explicit rejection for every unsupported combination;
- make contiguous, transposed, negative-stride, broadcast, scalar, and `out=` paths use the same arithmetic and overflow rules;
- choose one weak-scalar rule; the recommended rule accepts only `Number.isSafeInteger` as an integer scalar and otherwise rejects or promotes deliberately;
- define exact integer reduction accumulators, output dtypes, and JS scalar extraction; reject results that cannot be represented under the alpha contract;
- centralize promotion and casting rules so Rust core, native adapter, Wasm adapter, and TypeScript do not each infer them;
- keep Tier-1 semantics in the Rust core; adapters validate and translate rather than reimplement;
- define backend-independent error classes and stable error codes while allowing messages to remain descriptive; and
- add deterministic regressions for all discovered wrong-result cases before broader randomized tests.

Exit:

- integer min/max/overflow examples are exact and layout-independent or explicitly rejected;
- no contracted reduction silently loses integer precision or produces an experimental output dtype;
- unsafe JavaScript integer boundaries, NaN, infinity, and fractional scalars have explicit tests;
- every contracted operation has one identified semantic owner; and
- native and Wasm return the same dtype, shape, values, mutability, alias behavior, and error code.

## M3 - Build manifest-driven conformance, safety, and memory evidence

Priority: P0

Dependencies: M1 and M2

Local conformance status: **DONE.** The manifest owns exact direct fixture IDs
plus 336 deterministic randomized cases across every `parity-tested` API. Both
corpora run through the stable root in native and forced-Wasm processes; the
randomized schema, seeds, family/API budgets, scenario classes, canonical
ordering, and size bounds fail closed. Hosted candidate detector and artifact
evidence below remains open.

Work:

### Conformance

- generate cases from the contract rather than hand-selecting only convenient fixtures;
- cover scalar, empty, 1-D, 2-D, and representative higher-rank shapes;
- cover C-contiguous, transposed/F-like, negative-stride, and zero-stride broadcast layouts where supported;
- cover positive and negative axes, tuples, `keepdims`, NaN/infinity, overflow boundaries, aliasing, and documented errors;
- compare against pinned NumPy fixtures only for cases classified `parity-tested`;
- run serialized cases in separate native and forced-Wasm processes; and
- test scalar, SIMD, and relaxed-SIMD Wasm selection at least at the compact Tier-1 workflow level.

### Safety

- extend Miri cases to raw-parts validation, byte access, overlap, view lifetime, and generic scalar traversal;
- run the full `ndarx-core --no-default-features` suite under ASan rather than only the focused storage target; any technically impossible case needs a named exclusion and equivalent focused coverage;
- add bounded fuzz targets for metadata/index/view construction, ufunc/reduction sequences, facade coercion, and only the Buffer/stream parsers included in the alpha contract; fuzz the selected Arrow or `.npy`/`.npz` interchange in M8;
- check in small reviewed seed corpora and turn every failure into a deterministic regression; and
- keep short pull-request fuzz smokes while running longer scheduled campaigns.

### Memory

- audit Tier-1 caller-size-derived `Vec` capacity, clone, resize, snapshot, and temporary workspace allocations;
- use fallible reservation and aggregate-operation preflight instead of relying only on the 1 GiB per-array cap;
- add repeat-workload tests that record peak RSS, post-GC steady state, and allocation-failure behavior; and
- lower the temporary product limit if a credible recoverable failure model requires it.

Exit:

- every promised contract cell maps to a specific generated or reviewed case;
- native/Wasm differential results are identical within the documented floating tolerance;
- pinned hosted Miri and ASan jobs pass;
- every fuzz target has a reviewed corpus and one longer clean campaign;
- no unresolved crash, timeout, OOM, leak, or sanitizer finding remains; and
- no Tier-1 allocation derived from caller-controlled size uses an unaudited infallible path.

## M4 - Harden release authority and exact-artifact distribution

Priority: P0

Dependencies: M0 for proof; M1 for the package contract

Work:

### Release gate

- make ordinary format, lint, Rust, JS, compatibility, docs, audit, and safety results a hard prerequisite of publication;
- add an explicitly non-publishable manual rehearsal mode that accepts the synchronized pre-alpha version, builds the full matrix, and can never reach npm or GitHub release jobs; this removes the need to weaken the real alpha channel guard;
- use the implemented protected promotion mode: it accepts the approved rehearsal run ID and
  attempt, tag, and manifest SHA-256, downloads that exact retained bundle, verifies its
  source/package/archive identities, and cannot invoke compilation or packing. Its 30-day
  `candidate-evidence` artifact is source-owned evidence only until a hosted rehearsal exists;
- use a protected GitHub environment with explicit approval for npm publication;
- make alpha/beta GitHub releases explicitly prereleases and never `latest`;
- update and SHA-pin required release actions after reviewing their current runtime and behavior; and
- require a versioned changelog section and known-limitations section before tag approval.

R2.1-B/C bind the required retained alpha reports into the candidate record and use the
shared recovery-alpha policy for later `alpha.N` records. Review this implemented source
before candidate freeze. The historical alpha.1-only record restriction is removed;
bootstrap publication authority remains exclusive to `alpha.1`.

### Runtime matrix

- retain the exact Node 22/24 engine contract and keep untested majors outside it unless matching evidence is deliberately added;
- retain the explicit glibc, musl, macOS, and Windows floors in the package contract instead of promising an unbounded OS family;
- test the oldest supported runtime where native ABI compatibility matters;
- add retained native Node 22 coverage and full Tier-1 Wasm coverage on Node 22;
- run a compact golden workflow, not only `zeros()`, on every declared native target; and
- rehearse root-only installation through a temporary registry so optional dependency selection is exercised as users will experience it.

### Registry and authority

- re-check all eight package names immediately before the release decision;
- implement one explicit `0.1.0-alpha.1` bootstrap session because npm requires a package to exist before a trusted publisher can be configured: require all eight names to be absent when the session first starts, bind approval to the retained manifest, and permit an interrupted session to publish only missing archives after every existing package matches that exact version and integrity; use a granular time-limited credential and require reapproval if it expires before completion;
- after the first publication, configure npm trusted publishing for every package with a pinned compatible npm CLI, remove the bootstrap secret from the workflow, and revoke the credential;
- decide repository visibility before relying on provenance: npm trusted publishing can remove the token, but public provenance attestations require the conditions in the [official npm provenance guide](https://docs.npmjs.com/generating-provenance-statements/);
- follow the [official trusted-publishing setup](https://docs.npmjs.com/trusted-publishers/) and verify the real workflow identity; the ordinary publisher must reject long-lived-token mode after bootstrap.

### Supply chain and recovery

- generate a dependency-license report, fail on unknown or disallowed licenses, and include the reviewed notices/SBOM in the root plus every independently published native archive;
- add negative tests for archive links, duplicate and unsafe paths, PAX size/sparse overrides, hidden trailing data, wrong identities, checksum changes, partial registry state, and publish-before-validation;
- document and rehearse how to remove or retarget `next`, deprecate a broken version, forward-fix all eight packages, and mark a GitHub prerelease withdrawn; and
- add post-publication checks for package versions, dist-tags, integrity/provenance, root-only installation, and runtime diagnostics.

Exit:

- an arbitrary tag or unapproved job cannot publish;
- one immutable candidate passes the exact retained-archive matrix on every declared runtime class;
- the canary-tested manifest is the only bundle the protected publisher can consume, with no
  rebuild or repack between approval and publication;
- a temporary-registry root install selects the correct native optional package and falls back cleanly when optionals are omitted;
- a bootstrap session can start only for `0.1.0-alpha.1` while all eight packages are absent; a resume can only complete the same approved manifest after integrity-matching every existing package; and the ordinary post-bootstrap path accepts only short-lived OIDC authority;
- all required licenses are accounted for; and
- a simulated broken prerelease can be contained without moving `latest`.

## M5 - Make documentation and diagnostics sufficient for alpha users

Priority: P1, but alpha-blocking before M6

Dependencies: M1 contract and M4 support matrix

Work:

- prepare a dual-path alpha install guide: retained archive or temporary-registry installation for invited pre-publication canaries, plus a clearly labelled `npm install ndarx@next` path that becomes active only after M6 publishes;
- generate an API reference from the supported declaration/contract graph instead of hand-maintaining the 409-name prototype surface;
- provide three executable, retained-package examples: preprocessing, TypedArray/Buffer interchange, and a small matrix workflow;
- document exact dtype roles, deviations, copy/view behavior, mutation, errors, native/Wasm selection, platform floors, and the 1 GiB limit;
- keep the large historical manual subordinate to focused canonical documents and stop adding phase-history material to it;
- extend `show_runtime()` to report ndarx version, backend, Wasm flavor, platform package target, build identity, and a sanitized native-fallback reason;
- add issue forms that request the diagnostic report, Node/OS details, reproduction, and native-versus-Wasm behavior; and
- publish a concise alpha limitations page and release checklist.

Exit:

- an invited user can install the exact retained candidate from an empty directory or temporary registry and finish every supported example without reading repository internals;
- every user-facing link and code sample is checked in CI;
- the generated reference contains exactly the supported root surface; and
- one diagnostic report is sufficient to identify version, target, backend, and fallback path.

## M6 - Produce and validate `0.1.0-alpha.1`

Priority: P0 release gate

Dependencies: local M1-M5 implementation gates. The final M0/M3/M4/M5 hosted proof is rerun
inside this milestone after step 1 freezes the candidate.

Work:

1. Review the implemented R2.1-B/C closure and synchronized version, rehearsal/promotion firewall,
   changelog, limitations and checklist. Freeze the final full SHA after this source closure.
2. Dispatch the non-publishing release rehearsal against that exact SHA. It reruns quality and
   extended safety, builds the root plus seven platform archives once, validates them, and retains
   the R2.1-B representative alpha observations and one candidate record, manifest, archive and
   report bundle with explicit retention. The report integration is source complete;
   the first hosted rehearsal is the remaining evidence gate.
3. Give those exact archives to at least two independent canary users on different environments before public publication.
4. Have each canary install into an empty project and complete the documented preprocessing workflow; at least one must exercise natural native loading and one the Wasm fallback.
5. Resolve every severity-0/1 issue and repeat on new retained archives after any code change.
6. Tag only the immutable, approved candidate SHA and bind the protected approval to the retained
   run ID, attempt, manifest digest and both canary reports before evidence expires. The current
   candidate validator does not itself validate canary reports; reviewers own that check.
7. Promote the already-tested bundle without rebuilding. Publish platform packages first and root
   last with npm tag `next`. Start a protected bootstrap only after verifying that all eight names
   are absent; if interrupted, resume only the same integrity-checked manifest and missing archives.
8. Configure and list the trusted GitHub publisher for all eight packages, remove the bootstrap secret, and revoke the credential.
9. Run automated post-publication root-only installs and verify versions, dist-tags, integrity, diagnostics, CommonJS, ESM, and declarations.
10. Activate and verify the public `npm install ndarx@next` documentation path in a later source commit after those checks pass.

Alpha-ready exit before publication:

- every M0-M5 exit is satisfied;
- both retained-artifact canaries complete the workflow;
- no open severity-0/1 issue remains; and
- known severity-2/3 limitations are explicit in the release notes.

Alpha-validated exit after publication:

- all eight exact versions are visible and `next` points to the root alpha;
- registry installs work across the declared matrix;
- trusted-publisher records exist for all eight packages and the bootstrap credential and workflow secret no longer exist;
- provenance or its documented repository-visibility limitation is truthful; and
- seven days pass without an unresolved severity-0/1 issue.

## M7 - Operate the alpha instead of immediately expanding it

Priority: P1

Dependency: public alpha

Work:

- make `0.1.0-alpha.2` the first OIDC-only publication, then ship focused `alpha.N` corrections through that same tokenless path; do not batch unrelated feature breadth;
- triage reports by contract cell, backend, platform, and severity;
- track installation success, fallback reasons, memory/throughput observations, API confusion, and requested interoperability;
- keep compatibility and export snapshots versioned so accidental contract growth is visible;
- establish a reproducible native performance snapshot and repeat-workload memory baseline on a controlled host;
- run the operation-aligned comparison manifest under both fixed-one-thread
  and inherited-thread policies from the same immutable release build,
  preserving separate reports, recording the inherited environment exactly,
  and accepting no missing or mismatched case provenance;
- run at least one withdrawal/forward-fix drill on a non-current test prerelease;
- use canary evidence to select the one beta interoperability investment;
- keep weekly npm, Cargo, and GitHub Actions update PRs operating, perform the
  documented monthly manual pin/RustSec review, and repeat the Node LTS/EOL plus
  deployment-floor review quarterly and at beta freeze; and
- collect the real deployment targets of canary applications, including libc,
  macOS, Windows, container/serverless, and cloud-distribution versions; before
  beta, either keep the narrow alpha floors deliberately or rebuild and test
  against older ABI baselines. Hosted-runner availability is not market
  evidence and must not silently define the beta support matrix.

Exit to beta hardening:

- at least three alpha releases have used the real release pipeline successfully;
- at least two of those releases, including `alpha.2`, were published exclusively through the configured trusted publisher;
- at least five external applications have exercised three OS families and both supported Node majors;
- a continuous 30-day window has no open severity-0/1 issue; a new such issue restarts it after verified resolution;
- the supported export list and error taxonomy have stopped changing structurally; and
- user evidence, not namespace similarity, determines the remaining beta scope.

## M8 - Earn `0.1.0-beta.1`

Priority: P1

Dependency: M7 exit for beta approval. Evidence-driven design and implementation may proceed during alpha operation.

Work:

### Contract freeze

- freeze the supported root API, dtype rules, error codes, file/interchange formats, and platform policy;
- publish SemVer and deprecation rules; after beta, breaking changes require a correctness/security justification and migration note;
- change and test the release policy so `0.1.0-beta.N` is accepted on `next` while stable versions remain separately gated;
- add upgrade tests from the earliest supported alpha data/configuration surface to beta; and
- decide whether each final `v0.1` dtype is supported, delayed, or removed from the contract.

### Full beta evidence

- complete the promised nine-real-dtype promotion, casting, arithmetic, reduction, indexing, and round-trip matrix;
- finish the selected real interchange path with malformed-input, size-limit, security, and round-trip tests;
- enforce reviewed native performance and bounded-memory baselines on a stable host; missing or incomparable evidence must fail closed;
- select, package, and test a tuned production matmul backend for every native
  target included in beta performance claims. OpenBLAS, faer, or another
  evidenced backend may satisfy this, but enabling the current `mkl` feature
  alone does not: MKL-only builds still use `matrixmultiply` for matmul;
- attach third-party notices, build metadata, an SBOM, and available attestations to every release;
- automate registry health checks and repeat the rollback/withdrawal drill; and
- publish realistic security-support versions and acknowledgement/triage targets.

Beta exit:

- the beta contract is feature-frozen and fully represented by machine-readable evidence;
- exact-package Tier-1 conformance passes on every supported architecture/libc/runtime class;
- every final `v0.1` dtype has exact scalar, promotion, overflow, reduction, and interop semantics;
- trusted publishing is active for all eight packages and long-lived write tokens are disabled;
- controlled performance and memory gates are enforced;
- five or more external applications and the 30-day clean window satisfy the M7 exit;
- no severity-0/1 issue is open; and
- release, post-publish verification, withdrawal, and forward-fix procedures have all been exercised.

## Architecture cleanup policy

The current large files (`js/stable-api.ts`, `js/p2-core.ts`, `src/lib.rs`, and
several core modules) are maintainability risks, but line count is not itself a
release gate. The alpha facade is especially drift-prone because it currently
repeats contract dtypes, layouts, ranks, options, and evidence scopes in runtime
guards.

Refactor only along proven ownership seams:

- supported semantics live in focused Rust core modules;
- native and Wasm adapters share a generated capability/type contract and only translate;
- the supported facade normalizes public arguments, types, and errors;
- once alpha behavior is characterized, split the facade along array,
  construction, ufunc, reduction/statistics, joining/linalg, and interop seams;
  derive capability tables, runtime checks, type tests, and reference rows from
  one contract owner instead of hand-copying scope constants;
- experimental modules do not execute or patch prototypes on a root import; and
- dead Lite dispatch and duplicate promotion logic are removed once contract tests prove they are unnecessary.

Require behavior-preserving characterization tests before moving code. Split the long tail incrementally after the root/experimental boundary exists; do not combine a giant file move with numeric-semantic changes.

Architecture exit for beta:

- every supported operation has one semantic owner;
- no supported adapter binding is typed `any`;
- native/Wasm capability drift fails generation or CI;
- no experimental module is in the root import graph; and
- new Tier-1 cases can be added without editing unrelated monolithic registries.

## Performance policy by stage

Alpha requires evidence against catastrophic regression, not a marketing claim:

- record a reviewed native and Wasm snapshot for representative creation, elementwise, reduction, indexing, matrix, and golden-workflow families;
- record the canonical operation-aligned report with exact manifest, NumPy
  2.2.6, thread, output-lifecycle, API-surface, native-backend, and source
  provenance; retain fixed-one-thread and inherited-thread observations
  separately, with the inherited environment recorded exactly;
- record environment, compiler, target features, backend, warmup, sample policy, variability, peak RSS, and steady-state memory;
- use `npm run bench:diagnostic:slices` for threshold-adjacent investigation only; generated custom manifests and their layout sidecars remain report-only and never become canonical cases automatically;
- fail functional release checks when a required snapshot is absent, but keep noisy hosted-runner comparisons report-only; and
- do not block alpha on beating NumPy or another JavaScript library.

The required report-to-candidate wiring above is DONE locally under R2.1-B. Weekly checkout outputs and
successful collection logs cannot replace reports bound to the retained candidate. The alpha
job must enforce report validity, values, identities and the existing alpha memory limits;
hosted throughput ratios and timing variance remain observations for review.

Beta requires a controlled protected gate:

- use a stable dedicated host or equivalent controlled runner;
- dispatch `.github/workflows/benchmark-gate.yml` only on the explicitly labelled `self-hosted, ndarx-benchmark` host; it has no hosted-runner fallback;
- accept baselines only in separate reviewed changes;
- fail on missing, incomparable, unstable, or regressed workload-family results;
- run the exact release package with its tuned matmul backend rather than a
  checkout-only feature combination;
- protect a repeat-workload memory budget as well as latency/throughput; and
- rerun correctness, safety, and memory checks after each accepted optimization.

The current manual gate remains a checkout/schema-2 implementation with strict individual
measurement preflight and fixed-threshold evaluation. Retained native, memory and per-flavor
Wasm collectors, offline evaluators and required-backend composition are DONE locally;
native comparison's pre-cleanup artifact binding and digest-pinned baseline-set preflight
are also DONE locally. Whole-attempt collection/measurement-lease coordination is now
DONE locally, with exact inventory, original-byte revalidation and failure rollback tests.
Trusted workflow integration remains OPEN; local validation is not accepted baseline evidence.
Matched JS/core add probes, the 90-case localized layout/matmul catalog and the bounded
29-case creation/view runner are also DONE locally. R5.1-B still requires trusted
collector/gate integration, independent controlled candidate/baseline observations and
causal profiling before B4 accepts the real baseline.
The source work is PARTIAL; controlled-host execution is a separate dependency.

**Immediate product priority (2026-09-07):** follow Q1–Q5 at the top of
[`plan.md`](plan.md): establish reliable current-build reductions and decide the worker-aware
candidate, resolve the measured
pool latency/absolute-memory trade-off, then optimize allocating Add and matmul from fresh
evidence. Preserve large concatenate and experimental cumsum strengths; do not use July's
best ratios as current facts. Use bounded focused experiments before full benchmark runs.
Q0's localized-runner health work is DONE locally. Q1's TLS-safe matched packages and
untimed scalar-sum checks are also DONE locally; performance acceptance still awaits a
quiet-window packet. Reuse those packages while their source/build contract remains
current. A rejected optimization may close a decision; noisy evidence may not be promoted
to a speed claim. Reproduced correctness defects take priority without waiting for timing.
The owned required-backend coordinator is DONE locally; the trusted workflow is the next
parallel release-integration packet. Both remain required for protected performance acceptance, but do not block local
correctness fixes or explicitly diagnostic candidate evaluation. No beta threshold changes.

The beta performance gates are per-case; they do not create a global library
score. The initial quantitative policy is:

| Gate | Candidate threshold | Scope and interpretation |
|---|---:|---|
| Controlled-baseline regression | At least 90% of the accepted baseline after stability passes | Proposed replacement for the legacy unbounded RSD adjustment; uncertainty requires more evidence and cannot relax the floor. Review before accepting baselines under R5.1-B1. |
| Stable-facade overhead | Stable at least 95% of experimental | Exact cases that exercise the same supported raw kernel on both entry points. This detects facade overhead without treating experimental-only operations as product support. |
| Matched JavaScript bulk baseline | Stable at least 100% | Each supported manifest case with at least 100K elements where a dtype/allocation-equivalent JavaScript baseline exists. |
| NumPy bulk floor | Stable at least 80%; 100% is the optimization target | Supported add/reduction/join cases at 100K or larger and matmul at 256x256 or larger, under the one-thread policy. Matmul counts only from the actual tuned release backend. |
| Measurement stability | Median absolute deviation at most 5% | Every ratio used by a beta decision; noisier cases are rerun or excluded with a reviewed reason, never averaged into a pass. |
| Repeat-workload memory | No more than 10% above the accepted steady-state/peak-RSS budget | Same process lifecycle, workload sequence, and release artifact as the accepted baseline. |

These are future acceptance thresholds, not statements that the current
checkout has passed them. One-thousand-element and other boundary cases remain
protected against regression, but their NumPy ratio is not a beta speed floor:
fixed Node/N-API call overhead would make that an API-shape decision rather than
a bulk-kernel comparison. Experimental cases become release gates only if their
operation is promoted into the supported beta contract.

All Vitest benchmarks remain one-shot: use `npm run bench`, `npm run bench:elementwise`, or `vitest bench --run ...`.

## Original implementation tranche — status reconciled

This is the original recovery sequence, not a queue to reopen from item 1. R2.1-B/C are
implemented locally; the next external step is exact hosted evidence and retained canaries.
The immediate performance source track follows the active reduction/pool/product queue;
R5.1-B's trusted collector/gate integration and reviewed memory/flavor decisions proceed
as a separate release track. Matched JS/core add and
broader layout diagnostics, retained collectors and offline evaluators are implemented,
not protected acceptance proof.

| Order | Original issue | Current status and remaining boundary |
|---:|---|---|
| 1 | Hosted recovery candidate evidence | OPEN execution. Source workflows exist; require quality and extended safety on the new frozen candidate SHA. |
| 2 | Alpha contract decision record | DONE locally. Product/public/Tier-1/runtime contracts declare the supported scope and exclusions. |
| 3 | Root versus experimental entry-point split | DONE locally. Root allowlist and import-isolation tests enforce the boundary. |
| 4 | Public declaration hardening | DONE locally. Declaration snapshots and positive/negative consumer tests enforce Tier-1 types. |
| 5 | Golden workflow manifest reconciliation | DONE locally. Manifest, selected oracle fixtures and supported examples agree. |
| 6 | Typed integer traversal and weak scalars | DONE locally for alpha. Supported cases are exact or explicitly rejected, not a claim of complete NumPy dtype support. |
| 7 | Reduction exactness and stable errors | DONE locally for alpha. Native/Wasm semantic and normalized-error tests cover the declared contract. |
| 8 | Manifest-driven conformance generator | DONE locally. R4.1/R4.2 shared direct/randomized runners and freshness enforcement exist. |
| 9 | Expanded safety and allocation proof | PARTIAL overall. Source guards, detector workflows and tests exist; exact hosted detector/campaign proof remains R1. |
| 10 | Protected release and registry rehearsal | PARTIAL. Candidate source machinery, retained observations and follow-up-alpha policy are DONE; R2.2–R2.4 external execution remains. |
| 11 | Generated alpha reference and diagnostics | DONE locally under R4.3/M5. Public installation activation and verification wait for publication. |
| 12 | Retained-artifact canaries and alpha release | OPEN execution. Two exact-bundle canaries, publication, verification and seven-day public validation remain. |

Earlier six-to-ten-week alpha and eight-to-twelve-week beta estimates described the original
recovery scope, not remaining work. Re-estimate source packets after their contract tests are
scoped; track hosted authority, canary availability and operational soak separately. Seven-day
alpha validation and the M7 continuous 30-day clean window are evidence requirements, not coding
estimates, and can overlap only when all conditions for both are met.

## Risk register

| Risk | Consequence | Mitigation |
|---|---|---|
| Broad root surface survives alpha | Users depend on unsupported names and beta cannot freeze cleanly. | Enforce root allowlist and experimental subpath before publication. |
| Integer fixes expand into BigInt/complex work | Alpha stalls in dtype-system redesign. | Keep alpha role-based and reject unsupported exactness cases; defer 64-bit/complex semantics. |
| Refactoring large files changes behavior | New regressions hide inside cleanup. | Characterize first, move one ownership seam at a time, and keep semantic changes separate. |
| Native/Wasm facade parity hides adapter drift | A fallback works in tests but raw behavior diverges. | Generated capability contract plus process-isolated differential cases. |
| Package names are claimed | Intended unscoped release family becomes unavailable. | Re-check early and immediately before bootstrap; make naming/ownership a release decision. |
| Private repository blocks public provenance | Release either fails or makes a false supply-chain claim. | Decide visibility early and test the exact official trusted-publishing/provenance path. |
| Hosted runner changes invalidate ABI/perf evidence | A green build does not establish supported floors or comparable speed. | Define oldest OS/ABI floors and use controlled performance hosts. |
| First public users find missing workflow operations | Alpha does not validate the intended product. | Make the exact golden workflow the manifest spine and candidate acceptance test. |
| Performance work consumes correctness time | Fast paths preserve or introduce semantic bugs. | Freeze speculative tuning until contract and detector gates are green. |
| Sole-maintainer operations are too ambitious | Security or release promises become unrealistic. | Publish modest response targets, automate evidence collection, and keep beta scope narrow. |

## Go/no-go summary

### Alpha go

- hosted CI, Miri, ASan, fuzz, audits, and all retained-artifact jobs are green on one SHA;
- root and experimental APIs are separated and snapshot-enforced;
- the golden workflow and every alpha contract cell have direct native/Wasm evidence;
- known integer/layout/weak-scalar wrong results are fixed or explicitly rejected;
- supported TypeScript declarations contain no `any` and match runtime results;
- Node, OS, ABI, npm authority, license, provenance, prerelease, and withdrawal policies are explicit and rehearsed;
- two retained-artifact canaries succeed; and
- there is no open severity-0/1 issue.

### Beta go

- all alpha-go evidence remains green on exact published packages;
- at least three alpha releases, five external applications, three OS families, both Node majors, and a 30-day clean window provide operational evidence;
- the API/error/platform contract is frozen with SemVer and deprecation rules;
- the final nine-real-dtype contract is complete or deliberately narrowed before freeze;
- controlled performance and memory baselines are protected;
- trusted publishing, notices/SBOM, post-publish health, and withdrawal operations are established; and
- there is no open severity-0/1 issue.

## Release blockers that remain absolute

No prerelease may ship while any of these is true:

- known memory unsafety, silent data corruption, or wrong Tier-1 arithmetic remains;
- supported behavior depends on layout, backend, dispatch size, or Wasm flavor without documentation and evidence;
- the root advertises a false standard protocol or unsupported stable-looking API;
- packed artifacts or declarations fail from an empty consumer;
- the publishing job is not bound to the validated candidate and approved release authority;
- compatibility percentages are inferred from the broad 467-name analogue inventory; or
- current documentation describes an aspirational behavior as already supported.
