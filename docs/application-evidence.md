# Application evidence for protected promotion

[The acceptance protocol](implementation/08-application-acceptance.md#p45-verify-the-evidence-before-promotion)
owns the requirements. [Releasing](releasing.md#application-acceptance-before-publication)
owns authority. This procedure is for an authorized operator after a successful
A4 rehearsal. The local Windows kit cannot enter this path. Local verification
does not authorize a push, paid job, publication or registry change.

## What promotion consumes

A4 retains its schema-2 record, eight archives and four observations intact.
A5 produces one separate UTF-8 JSON file, `application-evidence.json`, up to
32 MiB. Keep the exact compact bytes including the final LF. A different
serialization requires a new review. The release job reads only data from
this file. It never executes submitted JavaScript.

The active profile fixes Windows 11 x64 build 26100 or newer and Debian 12
x64 with glibc 2.36. Windows Server alone cannot satisfy it. These are
application environments within the wider A4 platform matrix.

| Host and Node | Installs | Application cases | Ordinary controls | Blind session |
| --- | ---: | ---: | ---: | --- |
| Windows 11, Node 22 | Native and root-only Wasm | 10 | 14 | Native projection and copy ownership |
| Windows 11, Node 24 | Native | 0 | 16 | None |
| Debian 12, Node 24 | Native and root-only Wasm | 10 | 0 | Wasm worker statistics and recovery |

Each install also runs ten checks covering CommonJS, ESM, strict TypeScript,
four documented examples and the three installed test suites without skips.
The 20 application cases cover 12 task/environment/backend combinations
because T and B run in both precisions. F uses Float64. Preserve natural
selection and all [worker limits](runtime-support.md#node-targeted-wasm).
A5 uses bounded fallback inputs. Large repeated jobs require native.
A4 still has separate detector, runtime-floor, scalar and SIMD requirements.

Before collecting, check the [local setup findings](a5-local-rehearsal-2026-12-15.md#evidence-boundary-and-setup-findings).
Use a named Linux account that resolves a home directory even with `HOME`
unset. Keep access logs outside the frozen trial and grading directories.

## Local preflight for Release 32

On 16 December 2026, clean checkouts of
`e518d17a59c4d12cacbce0db7851f6a282c7cff0` passed offline tooling checks.
No A5 plan, candidate installations, blind sessions or approval came from
this preflight. Keep the [A4 campaign](qualification-campaign.md#authorized-execution-only)
and [ledger](alpha-candidate-evidence.md) as the entry gate.

| Environment | Offline checks | Private log under `target/a5-e518d17-prep/` |
| --- | --- | --- |
| Windows 11 Pro x64 build 26300, Node 22.22.3 | Consumer dependencies and 16/16 tests | `windows-22.log` |
| Same Windows host, Node 24.15.0 | Consumer dependencies and 16/16 tests | `windows-24.log` |
| Debian 12 x64, glibc 2.36, Node 24.22.3 | Consumer dependencies and 16/16 tests | `debian-offline.log` |

The three suites cover evidence replay, the application matrix and blind
grading. Run them with `node --test --test-concurrency=1 scripts/application-evidence.test.mjs tests/support/application-matrix.test.mjs tests/support/blind/blind.test.mjs`.
The locked project install alone missed a consumer dependency on both
hosts. The lock pins `@types/node` 22.20.1 and a clean install from the
cached metadata selected 22.20.8. Keep both tarballs in the offline cache.
Run the dependency probe **inside** an empty project with only the root
runtime dependencies. Using `npm install --prefix` from the checkout on
Node 22 also linked the checkout. Discard that probe for acceptance.

### Resume after verified A4

1. Use a clean clone owned by the Windows collection account. Verify the
   SHA and clean status under that account. Git rejected the preflight
   clone owned by the sandbox. Leave global Git trust settings unchanged.
   Use `target/product-20261026-input-1m.csv` from the development repository.
   Its SHA-256 matched `csvHash` in the frozen `scripts/application-evidence.mjs`.
   Use the matching npm for each Node major and keep installation offline.
2. Recreate the disposable Debian host from the private `offline.tar`
   (SHA-256 `9f61a6e0d477ac8f0a0031c3174e68b6f3a7a7e0761e7f36800ee89feed5c810`).
   Use the local image ID in `image.txt` as user `node` with networking
   disabled. Extract the verified tar into an empty writable `/tmp` and run
   `bash /tmp/prepare.sh`. It clones the bundled source into `/tmp/ndarx`,
   installs locked tooling and repeats the checks. Keep the new host and
   original inbox through grading and export the complete workspace before
   removing it. The initial `debian.tar` lacks the consumer tarball.
3. Extract the original artifact to `candidate-evidence/` on each host.
   Verify the retained record with `node scripts/candidate-record.mjs verify`
   using the ledger's repository, full SHA, actual run ID, attempt and both
   manifest hashes. For the Windows checkout soak extract the verified
   root's **`package/index.js` and `package/dist/`**, including the complete
   build identity sidecar. Place `index.js` and the Windows package's
   `ndarx.win32-x64-msvc.node` beside the checkout's `dist/` directory.
   Confirm `require('./dist/index.js').showRuntime()` loads the native
   tier at the exact release revision before starting collection.
   A separate replay on #30 verified the sidecar and binding and rejected
   a mismatched revision and attempt. Never copy historical files into #32.
4. After those setup checks, create one new plan as described below.
   Before starting either blind clock, confirm two isolated contexts with
   the frozen profile (`gpt-6.3-astra`, high reasoning). Arrange for one
   public packet read per session and capture the original tool and reply logs.
   Check the [verified relay record](alpha-candidate-evidence.md#blind-results-for-release-32)
   for the original #32 session and host boundaries.

On 16 December the first #32 Windows collection stopped before writing
any group. The installed consumer loaded correctly, but the checkout soak
could not resolve the generated root `index.js`. The sidecar and binding
checks alone had passed. A direct import reproduced the missing loader.
The failed run is preserved in `target/a5-49750877257-1/win22.log` and
`win22/`. After restoring the archived loader, both Node majors matched
the A4 loader digest and native revision. The [fresh collection](alpha-candidate-evidence.md#a5-on-run-49750877257)
used the same plan and unexpired bytes. Both hosts replayed all 100 records
with identical summaries. No blind session had started at the time of repair.

## Prepare once on the exact source

1. Verify the selected run and attempt, tag, expiry and SHA against the
   [candidate ledger](alpha-candidate-evidence.md). Use fresh clean checkouts
   at that revision on both hosts. Extract the original artifact to
   `candidate-evidence/` in each checkout. Install locked tooling with
   `npm ci --ignore-scripts` and warm the offline project cache
   `target/npm-cache` for the consumer dependencies. Use a credential-free
   account. Keep all collection output outside the checkout.
2. The separate Windows checkout soak needs the verified root distribution
   and matching Windows binding in their normal checkout locations. Use
   the retained files, including the build identity sidecar. The collector
   compares the executable binding hash and compiled closures to A4.
   Keep the original million-row input from the
   [precision controls](testing.md#application-precision-controls).
3. Create an empty private evidence folder. From the repository root run
   the following once. Distribute the same plan privately to both hosts.
   Record and verify its printed hash before execution. Never give this
   plan to a blind session. It fixes both hidden seeds, the source and
   fixture hashes, the numerical and memory limits and the exact A4 tuple.

```powershell
$e = 'C:\private\a5'
node scripts/application-promotion.mjs prepare $e
```

Every command must succeed. Stop on the first failure. Retain partial
attempts, diagnostics, timestamps, issue IDs and fixes in the private ledger.
Reproduce failures under the [retry rules](implementation/08-application-acceptance.md#p44-evaluate-the-public-instructions-blind).
A new candidate requires a new plan and all rows. Never overwrite an
attempt, edit the expiry or combine successful subsets from different plans.

## Collect and replay

Serialize the heavy work. Use a fresh workspace path for each collection.
From Windows Node 22, then Windows Node 24, run the matching command.
The second command assumes that the executable named by `$node24` runs
Node 24 and has a matching adjacent npm installation.

```powershell
$csv = 'C:\private\telemetry-1m.csv'
node scripts/collect-applications.mjs collect $e C:\private\consumer22 $csv
& $node24 scripts/collect-applications.mjs collect $e C:\private\consumer24 $csv
```

On Linux use Node 24 and the copy of the plan under the private folder.

```bash
node scripts/collect-applications.mjs collect /private/a5 /private/consumer24
```

Preserve the full original workspaces. Transfer only the five generated
group JSON files into the same private evidence folder as the plan.
The collector verifies each group against the selected archives and replays
the numerical results. The Windows checks include three fresh CSV processes
per dtype and major, one 100-job batch per dtype and major, installed and
checkout soaks, both export layouts in both precisions and two additional
Node 24 Float64 contiguous exports. Parent and worker RSS samples can occur
at different instants. Both must stay below 1 GiB and warm growth below
128 MiB.

## Blind evaluation

For [#32](alpha-candidate-evidence.md#a5-on-run-49750877257), both fresh
subagents and new projectless desktop chats received prior ndarx memory.
The memory-disabled CLI rejected the required model. The successful
sessions used fresh projectless desktop chats with memory disabled for
the duration of the tests. Before a new attempt,
confirm the evaluation environment supports the frozen model and excludes
automatic memory injection. Stop on exposure, preserve the session logs
and invalidate the attempt even if no packet read occurred.

Use [the blind protocol](testing.md#blind-integration-evaluations) with
two new contexts. Replace the preview-only prepare commands with the
following on the respective hosts. Keep the original plans in place
throughout the attempts.

```powershell
node tests/support/blind/run.mjs prepare-a5 $native native "$e/plan.json"
```

```bash
node tests/support/blind/run.mjs prepare-a5 "$wasm" wasm /private/a5/plan.json
```

Give the assigned session only the verified public packet. The Linux
equivalent of the permitted PowerShell read is
`cat -- /tmp/ndarx-p44-inbox-<id>-wasm/public.txt`. Preserve the original
tool and communication logs. Use the same start, reviewed action, submission,
verification and invalidation procedure. No execution of unreviewed
submissions on a release host. Confirm the actual single read, packet
hash, model profile, absence of hints and exact relay of every reply.
Export the normalized access log for each session. Keep the original inbox
in place. The collector checks its public packet against the recorded hash.
Run on the original host with the same Node executable.

```powershell
node scripts/collect-applications.mjs blind $e $native $nativeAccessLog
```

```bash
node scripts/collect-applications.mjs blind /private/a5 "$wasm" "$wasmAccessLog"
```

Transfer `blind-native.json` and `blind-wasm.json` into the private evidence
folder. Preserve original logs separately. Promotion recomputes the hidden
answers, checks observed calls and compares them with plain execution.
The audit still relies on trustworthy session records and operator review.

## Review, seal and approve

Review all original evidence including failed attempts against the ledger.
Write `review.json` with exactly the following fields.

| Field | Required value |
| --- | --- |
| reviewer | Nonempty reviewer identity |
| decidedAt | UTC ISO timestamp with milliseconds after all executions and before A4 expiry |
| decision | Only `approved` can seal |
| limitations | Array of nonempty statements covering outstanding limitations |
| issues | Array of records with `id`, integer `severity` 0–3, `status`, `disposition` and `evidence` (SHA-256 of supporting evidence) |

A severity 0 or 1 issue must be `verified` after resolution. Only lesser
issues may be `deferred` with a documented disposition. Use empty arrays
only when justified. Run `node scripts/application-promotion.mjs seal <folder>`
from the clean tagged checkout. This revalidates A4, all 100 run records,
both blind submissions and the review. Record the printed SHA-256.

The promotion transport uses a separate Git blob accessible to a full
checkout of the same repository. This keeps the A4 artifact and release
tag unchanged. The report includes task source, commands and synthetic
test results. Check for secrets, personal data, private paths and
nonredistributable material before any transfer. Keep original machine logs
private. If the report cannot be shared under repository visibility rules,
stop and arrange an approved private evidence channel before proceeding.

1. Only under separate authorization, retain the exact file on a dedicated
   evidence branch. Keep the blob reachable throughout promotion and recovery.
   Prevent line-ending conversion. Compare `git hash-object --no-filters <file>`
   with the blob ID from `git rev-parse <evidence-commit>:application-evidence.json`.
   Independently check the SHA-256 of the actual blob bytes.
2. After review, the release administrator sets the repository Actions
   variable `NDARX_APPROVED_A5_BLOB` to the exact 40-character Git object ID.
   Limit variable administration and protected approvals to authorized
   operators. A dispatcher cannot select a different blob through an input.
3. The promotion dispatch supplies `application_sha256` alongside
   `candidate_run_id`, `candidate_run_attempt`, `tag` and `manifest_sha256`.
   Compare them to the ledger before protected approval. Review the binding
   again on resume. A different blob, missing variable, inaccessible object,
   expired record or failed verification stops the release.

The preapproval job, protected job, publisher and prerelease job recheck
the evidence. The publisher also enforces expiry immediately before each
package write or dist-tag repair. A partial publication still requires
the existing [recovery procedure](releasing.md). No automatic retry.
The blob and digest authenticate the reviewed bytes under the repository
trust model. They cannot independently prove that an operator recorded
a truthful log or reported every incident.
