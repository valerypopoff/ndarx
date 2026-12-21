# Optional alpha field feedback

Use this guide to submit voluntary feedback on an authorized release
candidate. No outside participants or forms are required for publication.
The separate [A5 application protocol](implementation/08-application-acceptance.md)
governs qualification. Report any observed safety or correctness failure.

## Before installing

The release operator supplies the exact candidate archive set, manifest SHA-256,
candidate SHA, expiry time, and an issue/report location. Verify the manifest
digest before installing. Do not substitute a source checkout, a rebuilt tarball,
or an archive from another candidate.

Use the candidate paths in [Getting started](getting-started.md#candidate-archive-installation):

- A native archive exercise explicitly installs the root archive and the one
  matching platform archive with optional dependencies omitted. This demonstrates
  that the installed native package loads naturally; it is not a proof of
  root-only registry optional-dependency selection.
- A fallback exercise installs only the root archive with optional dependencies
  omitted. Record the requested and loaded Wasm flavor from `showRuntime()`.
- The temporary-registry rehearsal and post-publication verification, not this
  archive procedure, prove root-only optional-dependency selection.

You should need Node.js and npm only. Rust, a source checkout, package rebuild,
and Python are not runtime requirements. Python is optional if you use it to
independently check a result.

## Suggested exercise

Run this in a new empty project using the exact installed candidate:

1. Verify CommonJS and ESM imports, and compile a small strict TypeScript file.
2. Copy `preprocess-contract.mjs` and `condition-columns.mjs` beside the worker, then copy and run
   `preprocess.mjs`, `preprocess-worker.mjs`, `interop.mjs`, and `matrix.mjs`
   from the candidate source bundle supplied by the operator. The worker
   example sends a JavaScript-owned `Float64Array` to an owned worker; it does
   not transfer native array handles.
3. Complete an application-specific Node.js numerical task within the documented
   Float64 contract. Record input shape/layout, an independent expected-result
   source, repeat-workload behavior, and the latency/memory acceptable for that
   task before deciding whether it passed.
4. Call `showRuntime()` and attach its sanitized output. Confirm the loaded tier
   and flavor match the path you exercised.

The primary workflow is copy-based JS interchange, axis statistics,
standardization, and matrix projection. It must use `ndarx`, not
`ndarx/experimental`. Review [alpha limitations](alpha-limitations.md) before
selecting a task. Use the [public reference](api-reference.md) for supported
dtype, layout and rank combinations. General batch broadcasting is excluded.

## What to report

If you choose to share a report, use the alpha field form and include

- the manifest digest, candidate SHA/tag, OS/architecture, Node/npm version,
  requested path, and actual `showRuntime()` result;
- the completed install/import/example/type checks;
- a sanitized description of the real task, shapes/layouts, independent oracle,
  expected versus actual result, repeat behavior, and observed latency/memory;
- installation friction, confusing behavior, issues, workarounds, and whether
  you would use the candidate again; and
- no private data payloads, secrets, account identifiers, native loader paths,
  or copied credentials.

Wrong results, crashes, installation failures on a promised target, TypeScript
breaks, or native/Wasm disagreement are release blockers. Do not work around a
primary-workflow failure by switching to experimental APIs. The maintainer
records impact, reproduction, owner and disposition for each issue.
