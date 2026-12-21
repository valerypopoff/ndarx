# Alpha candidate evidence ledger

**16 December 2026.** Public alpha delivery is on hold. Preserve these
results as historical evidence. Follow the [local product queue](../plan.md#execution-queue).

This is the human-readable index for the alpha delivery milestone. It is
not a release authority, a substitute for `candidate-record.json`, or evidence
that a candidate exists. Machine-validated archive and observation records stay
owned by the release workflow described in [`releasing.md`](releasing.md).

**Policy update, 2026-12-13.** [A5](implementation/08-application-acceptance.md#p45-verify-the-evidence-before-promotion)
now requires automated application checks and blind integrations. Earlier
references to tester requirements describe the policy at the time. The
[local Windows qualification](developer-preview.md#windows-qualification-6f8c108)
does not supply a hosted candidate. [Release #32](#a5-decision-for-release-32)
has local A5 approval.

See [release progress](development.md#release-progress) for candidate roles
and pending gates. Paths under `target/` refer to retained local evidence.

## A3 successor a023622

**16 December 2026. Clean local A3 passed.** The five-file change on
`codex/operator-browser` is commit `a02362287f1ae498d19beb2a8417b59c2f07fdd7`,
tree `8277be287013e71a3cbadc9b9ae441a712ee3bed`, parent [#32](#a3-successor-e518d17).
The isolated npm process now sets `npm_config_browser=false` for login and
subsequent verification links on all platforms. The maintainer opens each
link privately. npm keeps polling without invoking the Windows shell.
The one-use challenge, per-package confirmations and logout rules are unchanged.

The detached Windows checkout and clean Linux bundle clone matched the
reviewed revision. See `target/operator-browser-a3/qualification.md`,
`a3-index.json` and `release-tools.json`.

- All 724 source files matched. All 100 indexed Windows commands and
  20 release-tool commands passed. On each Windows Node major, 12 handoff
  and four CLI tests passed. Dry runs preserved both local archive digests.
- Linux passed native debug and optimized checks and the installed Wasm
  preflight. All 96 native memory runs passed with peak RSS 468.66 MiB
  and maximum growth 57.82 MiB. The separate 30 application controls
  passed with peak RSS 804.15 MiB and maximum growth 61.21 MiB.
- Verified 482 files in `private-local-a3-a023622.zip`, SHA-256
  `2c9b2da0bdcbb2615b5588bfb42b5ec6107edd611af09d68e62d996ac46a8f30`.
  This private archive is local evidence only. No branch push, hosted
  rehearsal, blind evaluation or promotion was performed for this revision.

The regression test detected the unwanted Enter prompt before the fix.
The pinned npm CLI then passed against a loopback registry with simulated
interactive streams on Windows Node 22.22.3 and 24.15.0. A separate comparison
in `target/operator-login-check/` used both revisions' original environment
builders, limited the CLI to the loopback port and blocked subprocess launches.
All four runs completed delayed web login, identity lookup, a simulated
web verification for a test dist-tag, and logout with no terminal input.
The test server received the logout request and npm removed the test credentials.
Only #32 printed the Enter prompt. See `results.jsonl` and `replay.mjs`.
These tests used synthetic credentials. Real npm authentication and public
registry acceptance remain unverified.

**Dependency review.** Both operator locks use semver 7.8.6. Production
had zero npm audit findings. The full development audit passed the
[row 8 threshold](alpha-candidate-preparation.md#52-ordered-verification-matrix)
with one moderate [semver advisory](https://github.com/advisories/GHSA-rfgr-cjwv-66j6).
The affected 7.7.4 copy belongs to Istanbul coverage through `make-dir`,
which uses `gte` on the Node version and a literal. This call does not
parse untrusted ranges. Accept for this local check and update the lock
separately. The private comparison workspace also reports the advisory
alongside its eight existing high or critical findings. Keep it isolated
from release credentials and untrusted inputs. The previous evidence
collector stopped on the changed count. See `disposition.txt` and the
audit records under `target/operator-browser-a3/`.

The protected tag `v0.1.0-alpha.1` still identifies #32. This change cannot
use that tag or inherit #32's hosted and application evidence. A later version
would also need a reviewed change to the first-publication policy, which
currently reserves the assisted workflow for `alpha.1`. Do not mix revisions.

## A6 on run 49798421414

**16 December 2026. [Promotion #4](https://github.com/valerypopoff/ndarx/actions/runs/49798421414)
passed protected signing and live inspection.** The authorized replacement
used a new challenge for #32 attempt 1. All eight names were absent at
dispatch. The preapproval job verified A5 at `12:38:24Z`, then the
maintainer approved the deployment for the protected tag.

- The [signing job](https://github.com/valerypopoff/ndarx/actions/runs/49798421414/job/153424108946)
  issued the handoff at `12:39:33.565Z`, expiring at `12:59:33.565Z`.
  Handoff SHA-256 `8f788b62495591b772b7e589d3222d61744570c6ead5ae733ab0380c4a2a6c1a`.
  Artifact `17000205206` ZIP SHA-256
  `2f247207d8c5ce098d7d798ce54eb27b3971c47275773832f7a28e745a70a059`.
- The verifier matched the live job digest and protected commit, all
  18 files, nine signatures and the original eight A4 archive hashes.
  The signed owner, `start` session, challenge, manifest and A5 digests
  matched. The operator verified all eight planned actions before login.
  See `dispatch-4-inputs.json` and `inspect-49798421414.log` under
  `target/a6-49750877257-1/`.
- The operator consumed the challenge and exited with code 1 without a
  receipt. The maintainer reported `ERR_INVALID_ARG_TYPE` in the Windows
  browser launcher during login. Logout returned `ENEEDAUTH` and could
  not confirm revocation. Check the npm account for a session from this
  attempt and revoke it if present. No package confirmation was reached.
  Three public checks after exit found all eight names absent, most recently
  at `12:44:48Z`.
  The waiting job was cancelled at `12:45:01Z`. All three assisted
  settings were cleared and checked. See `monitor-49798421414.json`.
  No public install matrix or prerelease ran. Reconcile npm access and
  resolve the login issue before another authorized attempt.
- Local diagnostics reproduced the [Windows launcher failure](#a6-on-run-49791045487).
  In an isolated test process, `npm_config_browser=false` was recognized
  by the custom CLI on Node 22.22.3 and 24.15.0. A separate mocked
  npm-profile test displayed a synthetic link, polled 202 then 200 and
  finished without a browser launch. See `reproduce-windows-opener.txt`
  and `test-browser-disabled.txt` in the private run directory. These
  checks did not exercise real authentication or publishing. The frozen
  operator constructs its own environment. A source change to include
  this setting requires a successor and fresh qualification.

## A6 on run 49792785229

**16 December 2026. [Promotion #3](https://github.com/valerypopoff/ndarx/actions/runs/49792785229)
passed preapproval at `12:07:29Z`.** A fresh challenge and new dispatch
used the same protected tag and approved #32 inputs. All eight names
returned 404 before dispatch. GitHub recorded deployment `8599018855`
as waiting while the protected job remained queued for about 30 minutes.
The signed-in page had no review button and the pending deployments API
returned no request. The maintainer authorized one replacement. The operator
verified the stalled state, cancelled the run before signing and removed
its three assisted variables. Keep `dispatch-3-inputs.json` separate.

## A6 on run 49791045487

**16 December 2026. [Promotion #2](https://github.com/valerypopoff/ndarx/actions/runs/49791045487)
stopped before publication.** Preapproval, protected approval and signing
passed for the exact #32 archives and A5 report. The live operator verified
the [signing log](https://github.com/valerypopoff/ndarx/actions/runs/49791045487/job/153398691355)
digest, all nine signatures and eight original package hashes before login.

- Artifact `16995673724` contained 18 files. ZIP SHA-256
  `698b7c8677a3bb23f05cd68a88244769afa90a4af042be046c863401d971c15b`.
  Signed handoff SHA-256
  `517ec546fc305d7ebd3e905ab9b935be57cd896e9dfeef2e606bf2335c171b14`.
- An incorrect first confirmation left the challenge unclaimed. On
  reopening, the operator claimed it, then npm failed to open the browser
  on Windows. The terminal reported `login failed` before any package
  confirmation. At `12:04:38Z` all eight names returned 404 and no
  receipt existed. The operator cancelled the waiting job and cleared
  its three assisted variables. The challenge cannot be reused.
- The isolated Windows environment omits `ComSpec`. On Node 24.15.0,
  pressing Enter in the locked npm browser prompt reproduced the undefined
  `paths[1]` error in `@npmcli/promise-spawn` 10.0.2. With the prompt
  left untouched, the same npm opener accepted mocked 202 then 200
  responses and dismissed the prompt. This did not prevent the launcher
  error on [promotion #4](#a6-on-run-49798421414). Keep login links and
  codes out of logs. The synthetic test used no credentials.
- Local evidence in `target/a6-49750877257-1/` includes
  `dispatch-2-inputs.json`, `inspect-49791045487.log` and
  `monitor-49791045487.json`.

## A6 on run 49785505085

**16 December 2026. [Promotion attempt 1](https://github.com/valerypopoff/ndarx/actions/runs/49785505085)
failed during registry reconciliation after the signed handoff expired.**
The operator dispatched from the protected
[`v0.1.0-alpha.1` tag](https://github.com/valerypopoff/ndarx/tree/v0.1.0-alpha.1)
at `e518d17a59c4d12cacbce0db7851f6a282c7cff0` using [#32 attempt 1](#a4-run-49750877257).
The [validation job](https://github.com/valerypopoff/ndarx/actions/runs/49785505085/job/153379378856)
replayed the exact [approved A5 digest](#a5-decision-for-release-32) at
`2026-12-16T11:25:46Z`. Protected approval and npm publication are separate steps.

- The maintainer confirmed the npm owner `valerypopoff`, verified email,
  working 2FA, recovery access and private workstation. All eight full
  registry documents returned 404 immediately before dispatch. The
  assisted publisher selected `start` and the `next` channel.
- On Node 24.15.0 the clean operator checkout passed 12 handoff tests
  and three CLI tests. Both dependency audits returned zero findings.
  Registry signatures verified for 54 handoff and 143 CLI packages.
  Local logs and dispatch inputs are under `target/a6-49750877257-1/`.
- Repository visibility was public. The only writer and required reviewer
  was `valerypopoff`. The environment allowed only the exact tag, with
  administrator bypass disabled. Ruleset 29612342 blocked tag updates and
  deletion. Public provenance mode was set at repository and environment
  scope so post-publication jobs outside the environment also enforce it.
- The maintainer approved public disclosure of the exact sealed report,
  including the session IDs, source and host details. The dedicated
  [evidence commit](https://github.com/valerypopoff/ndarx/commit/cac5df4275b26b746198f1dbe148175feb71e196)
  contains that file alone. GitHub readback matched the reviewed byte
  count, blob ID and SHA-256. Original logs and private backups stay local.

### Signed handoff and expiry

The maintainer approved `npm-publication`. The [protected job](https://github.com/valerypopoff/ndarx/actions/runs/49785505085/job/153379523617)
replayed A5 and issued the handoff at `2026-12-16T11:32:11.197Z`. Its
20-minute authorization expired at `11:52:11.197Z`. The job failed at
`11:52:24Z` while waiting for public packages. GitHub skipped the public
installation matrix and prerelease. No npm login or write was initiated
by the operator.

- Artifact `16992844557` contained exactly 18 files. Its ZIP SHA-256 was
  `199420eaec00f6986d2702effcfdb2123e210d9f3c3166d40239857ff469e8ad`.
  The independently logged handoff SHA-256 was
  `48cd39a5a598320ac3963d6b9d03d098e9f04079aba78e9fa342a11417a7b4b9`.
- Historical verification checked the index signature and eight package
  attestations against the frozen Sigstore policy, protected tag, workflow,
  source and approval inputs. Each tarball matched the retained #32 bytes.
  The unchanged release verifier rejected the expired approval.
- From `11:53:59Z` to `11:54:02Z` all eight registry documents returned
  404. The operator cleared the expired approval, bootstrap session and
  npm owner variables after checking for a newer dispatch. Readback
  confirmed cleanup and preservation of the protected tag, A5 blob and
  public provenance mode. The local receipts are
  `historical-signatures-49785505085-1.json` and
  `reconciliation-49785505085-1.json` in the run directory above.
- Stop here. A new authorized dispatch requires a fresh challenge and
  protected approval. Recheck all names, retained bytes and expiry, and
  arrange live monitoring before approval. Never rerun the expired job.

## A5 on run 49750877257

**16 December 2026. Automated and blind checks passed. [A5 approved and sealed locally](#a5-decision-for-release-32).**
Both hosts verified the [#32 record](#a4-run-49750877257) and used one
plan, SHA-256 `36690d97a0a1437b0dfafe854b28fe58e88fdc39ab4e47357f7b1906ccaeb3fe`.
The five fresh installs replayed 100 run records under
`target/a5-49750877257-1/`. The Windows and Debian replay summaries in
`automated.log` and `automated-linux.log` matched exactly. See `evidence/`.

| Platform | Runtime | Install | Consumer checks | Application cases | Native controls |
| --- | --- | --- | ---: | ---: | ---: |
| Windows 11 x64 build 26300 | Node 22.22.3 | Native | 10 | 5 | 14 |
| Windows 11 x64 build 26300 | Node 22.22.3 | Root only, relaxed SIMD | 10 | 5 | 0 |
| Windows 11 x64 build 26300 | Node 24.15.0 | Native | 10 | 0 | 16 |
| Debian 12 x64 glibc 2.36 | Node 24.22.3 | Native | 10 | 5 | 0 |
| Debian 12 x64 glibc 2.36 | Node 24.22.3 | Root only, relaxed SIMD | 10 | 5 | 0 |

- Each of the four application installs passed 34,944 numerical comparisons.
  Maximum sampled RSS was 805.79 MiB for the Node 24 Float64 batch. Maximum
  warm growth was 42.07 MiB for the Node 22 reversed Float32 export. A5
  limits are 1 GiB and 128 MiB. A4 retains its separate 768/128 MiB limits.
- Preserved the [checkout setup failure](application-evidence.md#resume-after-verified-a4).
  The corrected collection used fresh workspaces. No rows from the first
  attempt contributed. `debian-evidence.tar` retains the Debian workspace
  and initial invalidations. Its SHA-256 matched on both hosts.
- Rechecked all 1,711 entries in the private automated collection backup
  `target/dec16-qualification/private-a5-49750877257-1-automated.zip`,
  SHA-256 `835877807d42bde3280e34594ee3fb5833bc21138de1304c73e873e81ca7e7b9`.
  This archive contains private test data and cannot supply approval.
- Both first blind sessions reported automatic exposure to prior project
  memory. The memory-disabled CLI then rejected the required model before
  inference. The operator invalidated both pairs. No solution or hidden
  result was issued. Keep `setup-issues.md`, original logs and invalidations.
- At 14:36 Tbilisi, two new projectless desktop chats used the required
  GPT-6.3 Astra profile at high reasoning. Both reported automatically
  supplied ndarx memory before opening their packets. The logs contain
  no packet reads, installations or submissions. The operator marked
  both sessions invalid. The hidden cases remain unseen.
  See `native3/`, `wasm3/` and `logs/projectless-*/` under the same private
  run directory. Rechecked all 14 files in
  `target/dec16-qualification/private-a5-49750877257-1-projectless.zip`,
  SHA-256 `14746da3ada428bd8e4da7d292f5378b696fe3e2d55eed5064b03e1dcfc285fc`.
- With memory temporarily disabled, another pair stopped because the
  operator's broad instruction covered a command permission naming the
  crate. Both stopped before packet access. The operator recorded the
  invalidations and corrected the instructions to match the frozen
  restrictions on access, history, memory and hints. No permissions,
  fixtures, graders, deadlines or candidate bytes changed.

### Blind results for release 32

Two new projectless GPT-6.3 Astra chats at high reasoning each read one
assigned public packet, tried the public example once and submitted the
same solution unchanged. The operator reviewed the commands and source,
then relayed only the public trial output. The Windows PowerShell inbox
for Wasm matched the original Debian packet by SHA-256. The Wasm installs
and grading ran in the offline Debian container. No hidden cases ran in
the earlier invalid sessions.

| Task and runtime | Submission time | Comparisons | Maximum absolute error | Invalid jobs rejected |
| --- | ---: | ---: | ---: | ---: |
| Native projection and copy ownership, Windows Node 22 | 92.962 s | 459 | 9.31e-10 | 4 |
| Wasm worker statistics and recovery, Debian Node 24 | 102.995 s | 175 | 1.78e-15 | 4 |

Fresh installs matched the trial installations. Plain and instrumented
answers agreed, and both tasks recovered after invalid jobs. The observer
confirmed native execution on the main thread and Wasm on worker thread 1.
Both hosts replayed the 100 automated records and two blind results with
identical summaries. Memory was restored and the complete configuration
matched its original hash. Isolation relied on fresh chats and audited
tool access within the same desktop account.

Private records under `target/a5-49750877257-1/` include `logs/fresh-*/`,
`native5/`, `debian-graded.tar.gz`, the two group attachments in `evidence/`
and both `full-*.log` summaries. The operator verified 741 entries in
`target/dec16-qualification/private-a5-49750877257-1-blind.zip`,
SHA-256 `9fd58d32fcedc4a514bfd09d8bcc9ba06044bb7d6ead11b933bab4bec7dc1e35`.
Keep the original records private.

### A5 decision for release 32

**Approved for application acceptance at `2026-12-16T11:13:16.639Z`.**
Codex served as both collection operator and AI reviewer. This decision
covers only [run 49750877257, attempt 1](#a4-run-49750877257), version
`0.1.0-alpha.1`, at `e518d17a59c4d12cacbce0db7851f6a282c7cff0` with the
archive and observation manifests below. It expires `2027-01-15T08:51:54.145Z`.
The [seal command](application-evidence.md#review-seal-and-approve) ran in
the clean detached checkout. The planned tag `v0.1.0-alpha.1` passed the
version check. Its creation and verification remain part of A6.

| Private file under `target/a5-49750877257-1/` | SHA-256 |
| --- | --- |
| `evidence/review.json` | `6a6964fd879e6a9ad60d2eafc3eaa1d2c0e7c1d3061c8515cc91117d7aac9c88` |
| `evidence/application-evidence.json` | `f355e800b4da530a14bf4fa706c879600d11a532d772134cabf905d619c93371` |
| `seal-verification.json` | `afabd3a790105e08ea204e469094e77116e27a73e928a06aade6bec2f4173555` |

The reviewer matched the retained downloads to GitHub, checked all raw
results against the installed files and logs, and reconciled both accepted
transcripts with the access records. All six collection issues were
resolved and verified. The two setup failures and four invalidated pairs
are documented above. No invalid session contributed a trial, submission
or grade. All 16 verifier tests passed.

The sealed file has 4,332,599 bytes including the final LF. Its Git blob ID
is `b95f7ace33d5db193986a4efe2e41d9ff5f32bb3`. At `2026-12-16T11:13:52.220Z`
the frozen promotion verifier read the exact blob from a private local
object store and replayed the complete report. Negative checks rejected
a different digest, attempt 2, the expiry boundary and an unresolved
severity-1 issue. The checked local backup is
`target/dec16-qualification/private-a5-49750877257-1-sealed.zip`,
SHA-256 `d68bc621a27ffbebf264fa580d6826a67dd3b2e79cdb0fc438ea39a9c5cc17e3`.

The A5 decision covers application acceptance only. See the subsequent
[A6 record](#a6-on-run-49785505085) for the separate transfer authorization,
tag and protected workflow.

## A4 run 49750877257

**16 December 2026. [Release #32](https://github.com/valerypopoff/ndarx/actions/runs/49750877257)
passed on attempt 1.** All 47 jobs succeeded on `codex/assisted-identity-a4`
at `e518d17a59c4d12cacbce0db7851f6a282c7cff0`. The operator advanced the
launch to 12:12 Tbilisi after #31 passed. The private dispatch copy changed
only the start time. The shared macOS ARM64 build, both Node majors,
isolated registry recovery and finalization passed in this attempt.

- `target/a4-e518d17-r32/` retains the launch receipt, terminal run and jobs,
  logs and original downloads. All eight archives and four observations
  matched the separate uploads. The clean verifier passed. See
  `target/dec16-qualification/verify-32.log` and the second local copy
  `candidate-evidence-49750877257-1.zip` in the same directory, SHA-256
  `cb04857c1dae6eb6a58f33320215b798c0034a2c570fbcf981e477047e69d11a`.
- Package manifest SHA-256 `0ac410727d637b8a4349c3cf34d000e00575f84f589154036d1d8cc2062b934f`.
  Observation manifest SHA-256 `721c4bae6176551d3c2707a36097250b92167a7e7f161ac713ee7b4d7b87e39c`.
  Record expiry `2027-01-15T08:51:54.145Z`. This is the A5 input.
  Live signing and public npm acceptance remain untested.
- The four observations ran on Linux 7.0.0-1018-aws x64, Xeon 6975P-C
  with four logical CPUs and Node 24.18.0. Native peak and steady RSS
  growth both measured 20,189,184 bytes. The seven fixed-thread Wasm
  comparisons used relaxed SIMD and had slowdown MAD of 0.45–2.83%.
  The 23-case comparisons used one thread and inherited settings with
  all thread overrides unset, respectively. In each, two of 11 stable
  ndarx rows exceeded 5% MAD, with maxima of 12.71% and 14.55%.
  One run cannot establish a speed claim. The optional NumPy floor
  study remains unmeasured for this candidate.

## A4 run 49745626665

**16 December 2026. [Release #31](https://github.com/valerypopoff/ndarx/actions/runs/49745626665)
passed on attempt 1.** All 47 jobs succeeded on `codex/next-only-recovery`
at `bc3f008853802f7e43e38f5a25c308b6becc6d80`. Both Node majors passed
first publication, partial bootstrap, tag recovery and a later alpha in
the isolated registry. This run predates the assisted publisher.

- The operator moved the launch to 11:38 Tbilisi. The private dispatch
  copy changed only the start time. The local monitor rejected a job
  snapshot near finalization. A fresh read confirmed 47 matching job
  identities, then the terminal read confirmed 47 successes. No redispatch.
- `target/a4-bc3f008-r31/` retains the launch receipt, reconciliation,
  terminal metadata, logs and downloads. All eight archives and four
  observations matched the separate uploads. The clean verifier passed.
  See `target/dec16-qualification/verify-31.log` and the second local
  `candidate-evidence-49745626665-1.zip` in the same directory.
- Manifest SHA-256 `e4c79d864312dc84edd14b921993bc4663c541bac5f2d17b932616626618b233`.
  Record expiry `2027-01-15T08:10:01.698Z`. No A5 acceptance or promotion.

## A4 run 49722861977

**16 December 2026. [Release #30](https://github.com/valerypopoff/ndarx/actions/runs/49722861977)
passed on attempt 1.** All 47 jobs succeeded on `codex/p61-mac-guards` at
`c3ed81bac79964d6941518e9d681672f25f6274e`, including the ARM64 debug
and packed checks that [#28](#a4-run-49574017563) and [#29](#a4-run-49578265827)
could not complete. This non-publishing run predates both publisher repairs.

- Retained under `target/a4-c3ed81b-r30/` with launch, run, job and artifact
  records, logs and the three evidence, package and observation downloads.
  The eight archives and four observations matched the separate uploads.
- The first verification refused an out-of-checkout path. Verification of
  the same bytes inside the clean candidate checkout passed. See
  `checkout-record-verification.log` and `verified-record/candidate-record.json`.
- Manifest SHA-256 `e0fa56ab1db2e9ac8a7e5712361429f5f443b4eec7dbd62cff48a2b1f6b0a1c2`.
  Record expiry `2027-01-15T05:37:45.254Z`. No A5 acceptance or promotion.

## A3 successor e518d17

**16 December 2026. Clean A3 passed.** The assisted publisher's parent
`8fc6d82` failed both build identity tests because the tracked `tools/`
directory was missing from the watch list. Preserve
`target/assisted-a3/failed-qualification.md`. The [repair](https://github.com/valerypopoff/ndarx/commit/e518d17a59c4d12cacbce0db7851f6a282c7cff0)
was qualified from scratch on tree `43e46f876c087a1c7f1c3b739f141c77a6b50a87`.
The local branch is `codex/assisted-bootstrap`, the hosted branch
`codex/assisted-identity-a4`.

- `target/identity-a3/qualification.md` and `a3-index.json` document the
  723-file review, 100 indexed Windows checks and Linux verification.
  All 96 native controls passed with maximum RSS 466.0 MiB and growth 57.8 MiB.
- `build-watch-evidence.json` covers native and all three Wasm builds.
  `release-tools.json` records 20 additional checks across Node 22 and 24,
  including both clean tool audits and digest-preserving dry runs.
  Keep the separate private comparison workspace isolated from credentials.
  Its legacy numjs chain still has five high and three critical findings.
- No live signing or npm writes occurred in A3. The
  [assisted bootstrap](https://github.com/valerypopoff/ndarx/blob/e518d17a59c4d12cacbce0db7851f6a282c7cff0/docs/assisted-bootstrap.md)
  requires independent hosted qualification and approval.

## A3 successor bc3f008

**15 December 2026. Clean A3 passed.** See [hosted #31](#a4-run-49745626665).
[Publisher recovery successor](https://github.com/valerypopoff/ndarx/commit/bc3f008853802f7e43e38f5a25c308b6becc6d80)
on `codex/next-only-recovery` has tree `0f566f1e2bf800bfa80cc593a9dfe071ce04ccc2`.
All 709 files matched the detached checkout. Twelve changed from `c3ed81b`.
The Windows index records 100 successful commands with no retries. Linux
used a clean clone of the same Git bundle. The final checkout was clean.

- Rust passed 832 default and 829 scalar tests. On each Windows Node major
  (22 and 24), native passed 5,579 with four skips and scalar Wasm passed
  5,470 with 113 skips. Parity covered 791 direct and 336 randomized NumPy
  fixtures, eight ownership observations and five normalized errors.
- Packed installs, application checks, recovery, benchmark diagnostics
  (569 passed, two skipped), both npm audits and strict RustSec passed
  under existing policy. Linux x64 glibc passed full debug suites on
  Node 22 and 24 and focused optimized checks, plus focused checks on
  24.23.0 in both profiles.
- The 96 native composition runs peaked at 468.32 MiB with maximum growth
  57.75 MiB (limits 768 and 128 MiB). The separate 30 Windows application
  controls peaked at 804.95 MiB with maximum growth 84.17 MiB (limits
  1 GiB and 128 MiB). No limits changed.
- Private archive `target/recovery-a3/private-local-a3-bc3f008.zip` contains
  446 reverified files. SHA-256 `d3ca3cac3326fd986d36ed01ad8fa2112578b8ef1608751aeede54f4aa1f977f`.
  The [campaign](qualification-campaign.md) preflight verified four workflow
  identities and 47 planned jobs. This archive cannot supply A4 or A5.

## Local A5 rehearsal on c3ed81b

**2026-12-15. No release approval.** The [local rehearsal and npm audit](a5-local-rehearsal-2026-12-15.md)
passed 100 run records and scripted integration checks on Windows and Debian.
Fresh blind evaluations and the real A4 bundle remain required. The audit
reproduced a publication recovery blocker when the registry has no `latest`.

## A4 run 49578265827

**2026-12-15. Second consecutive ARM64 capacity stop.**
[Release #29](https://github.com/valerypopoff/ndarx/actions/runs/49578265827)
attempt 1 ran from 19:37:11 to 19:53:07 Tbilisi time. This fresh
non-publishing rehearsal reused the [A3-qualified revision](#a3-successor-c3ed81b)
`c3ed81bac79964d6941518e9d681672f25f6274e` on `codex/p61-mac-guards`.
The public runner budget remained $0. Main stayed at `5d1616b`.

As in [Release #28](#a4-run-49574017563), GitHub cancelled the
[shared macOS job](https://github.com/valerypopoff/ndarx/actions/runs/49578265827/job/152662356999)
after 15 minutes and one second. GitHub reported constrained ARM64
capacity and no runner acquisition. Runner ID was zero and no steps ran.
The campaign stop rule ended remaining work. The run concluded cancelled
with 14 successes, 14 cancellations, zero failed steps and no artifacts.
The shell repair still requires hosted verification. Preserve the same
candidate and defer another full rehearsal to a different time window.

Rechecked 28 files including the original logs (236 entries) in
`target/a4-c3ed81b-r29/local-evidence-49578265827-1.zip`.
SHA-256 `f3cc9f7aa14105ab2921e6e89e4333e0aa12b9048a360c3097d89afcdafeb277`.

## A4 run 49574017563

**2026-12-15. ARM64 capacity stop.** [Release #28](https://github.com/valerypopoff/ndarx/actions/runs/49574017563)
attempt 1 ran from 19:18:10 to 19:34:04 Tbilisi time. One non-publishing
dispatch used [clean A3](#a3-successor-c3ed81b) at
[`c3ed81b`](https://github.com/valerypopoff/ndarx/commit/c3ed81bac79964d6941518e9d681672f25f6274e)
on the new branch `codex/p61-mac-guards`. Main remained at `5d1616b`.
Standard public runners, the $0 runner budget and the 10 GB cache cap
were unchanged.

GitHub cancelled the [shared macOS job](https://github.com/valerypopoff/ndarx/actions/runs/49574017563/job/152647129473)
after 15 minutes and one second. The annotations reported no hosted
runner acquisition and constrained macOS ARM64 capacity. Runner ID was
zero and the step list was empty. Neither Node version exercised the
[Release #27 repair](#a3-successor-c3ed81b) on macOS.

Stopped remaining work after this mandatory job was cancelled. GitHub
recorded 14 successes, 14 cancellations, zero failed steps and zero
artifacts. There is no A5 input. Preserve this branch and revision for
a separately authorized complete rehearsal.

Rechecked 29 files including the original logs (236 entries) in
`target/a4-c3ed81b-r28/local-evidence-49574017563-1.zip`.
SHA-256 `783bca8230c58d3248705f82be39ffc5f8f4774a6802fdc3000b82d5a50126a0`.

## A3 successor c3ed81b

**2026-12-15. Clean local A3 passed.** The detached checkout matched
`c3ed81bac79964d6941518e9d681672f25f6274e` on `codex/p61-mac-guards`,
tree `337cd5ddaf019e5c467a6ed39adb22436da6417f`. Review covered 707 files and
three changes since [Release #27](#a4-run-49552341154).

The original build script continued into a simulated build on push and
invalid mode under Bash 3.2.57. Bash 5.2.15 rejected both. The repaired
script exits explicitly on event, mode, revision and binding file failures.
All 12 scenarios passed on each interpreter in offline Linux containers.
Setup and load markers verified the stopping points. A build failure
still propagated exit 42. The hosted interpreter version remains unverified.

- All 100 indexed Windows commands passed without retries. Node 22 and
  24 each passed 5,572 native tests, 5,463 scalar Wasm tests and parity
  on 1,127 NumPy fixtures, eight ownership checks and five errors.
  Both npm audits and the strict Rust audit passed.
- Linux x64 glibc passed 5,576 debug and 31 optimized tests per major
  plus 46 focused tests per profile on Node 24.23.0. Both rebuilt
  binaries matched the prebuild hashes.
- Across 96 native controls and 960 samples, peak RSS was 470.05 MiB
  and maximum growth was 57.78 MiB against 768 and 128 MiB limits.
  The 30 application controls peaked at 805.36 MiB with maximum growth
  of 90.92 MiB against 1 GiB and 128 MiB limits.

Rechecked 452 files including both Bash replays in
`target/mac-guards-a3/private-local-a3-c3ed81b.zip`.
SHA-256 `561e6891da318dcde840bdfe28ffc94cbc14e3a99a978ef544aec7e952856718`.
Hosted ARM64 validation, assembly and finalization remain open.

## A4 run 49552341154

**2026-12-15. ARM64 validation failure.** [Release #27](https://github.com/valerypopoff/ndarx/actions/runs/49552341154)
attempt 1 ran from 17:34:25 to 17:51:24 Tbilisi time. One non-publishing
dispatch used [clean A3](#a3-successor-3bfb311) on `codex/p61-mac-build`.
Main remained at `5d1616b`. The public repository used standard runners,
a $0 runner budget and the unchanged 10 GB cache cap.

The [shared job](https://github.com/valerypopoff/ndarx/actions/runs/49552341154/job/152569781289)
acquired an ARM64 runner. Node 22 and 24 each reported 5,482 passes,
one skip and one failure in the first suite. At
`tests/spec/runtime-support.test.ts:210`, the simulated push returned
0 instead of 1 under `/bin/bash`. The harness replaces Git and build tools.
No real push triggered a build. The release binding step never ran.

The first guard in `.github/scripts/build-macos-arm64.sh` relies on
`set -e` to terminate on a false `[[ ... ]]`. [Bash change history](https://tiswww.case.edu/php/chet/bash/CHANGES)
documents a change to that behavior. The failing steps did not record
the interpreter version. Reproduce under Bash 3.2, use explicit failure
exits for dispatch, revision and file guards, and verify all negative
cases and the success path under both old and current Bash before A3.

Stopped remaining work after the confirmed failure. GitHub concluded
cancelled with 14 successes, one failure, 13 cancellations and no artifacts.
There is no A5 input. Rechecked 29 files including 247 log entries in
`target/a4-3bfb311-r27/local-evidence-49552341154-1.zip`.
SHA-256 `48fd8b7706418939bd7ccf4339ca6805adafb7feb5694604c218f930c63f1f0a`.

## A3 successor 3bfb311

**2026-12-15. Clean local A3 passed.** [The shared ARM64 build](https://github.com/valerypopoff/ndarx/commit/3bfb311e6d5f86ed468f5a18e6cec6c6f49574ec)
on `codex/p61-mac-build` matched `3bfb311e6d5f86ed468f5a18e6cec6c6f49574ec`,
tree `620f83bd66d274292020840960de85f67184abb1`. Review covered 707 files
and ten changes since [da515fe](#a3-successor-da515fe). The detached
checkout passed all 100 indexed Windows commands without retries.

- Each Windows Node major passed 5,572 native and 5,463 scalar Wasm tests.
  Parity covered 1,127 NumPy fixtures, eight ownership checks and five
  errors. Both npm audits and the strict Rust audit passed.
- Linux x64 glibc Node 22.23.5 and 24.22.3 each passed 5,576 debug and
  31 optimized tests. Node 24.23.0 passed 46 focused tests per profile.
  Both rebuilt native binaries matched their respective prebuild hashes.
- Across 96 native controls and 960 samples, peak RSS was 468.53 MiB
  and maximum growth was 58.04 MiB against limits of 768 and 128 MiB.
  The 30 application controls peaked at 803.71 MiB with maximum growth
  of 47.08 MiB against separate limits of 1 GiB and 128 MiB.

Rechecked 446 files in `target/mac-build-a3/private-local-a3-3bfb311.zip`.
SHA-256 `49c175751998c8481d69cb70abb81c8b4c4189dac89b3d107f58eb8d2da14639`.
The shared macOS runner and downstream artifact checks require hosted evidence.

## A4 run 49535941461

**2026-12-15. Capacity stop after successful ARM64 debug validation.**
[Release #26](https://github.com/valerypopoff/ndarx/actions/runs/49535941461)
attempt 1 ran from 16:05:28 to 16:37:30 Tbilisi time. One non-publishing
dispatch used [clean A3](#a3-successor-da515fe) revision
`da515fe0c803fcab782c513afef61ce03609fa34` on the new branch
`codex/p61-mac-serial`. Main stayed at `5d1616b`. The public repository
used standard runners with a $0 runner budget and unchanged 10 GB cache cap.

The [combined debug job](https://github.com/valerypopoff/ndarx/actions/runs/49535941461/job/152512187944)
ran Node 22.23.5 then 24.23.0 on the same macOS 15 ARM64 runner.
Each passed 5,572 tests with one skip, including all 23 native memory
tests. This cleared the first stage that blocked [#24](#a4-run-49504274709)
and [#25](#a4-run-49522269795).

The [separate ARM64 build](https://github.com/valerypopoff/ndarx/actions/runs/49535941461/job/152522620984)
waited 15 minutes and one second. GitHub reported ARM64 capacity constraints,
runner ID zero and no executed steps. The run concluded failure with
25 successful jobs, one cancellation and eight skipped job groups. No
executed step failed. Six native bindings and the Wasm artifact were
uploaded. Assembly, optimized ARM64 tests, observations and finalization
did not run. These intermediate artifacts cannot feed A5.

Rechecked 25 files in `target/a4-da515fe-r26/local-evidence-49535941461-1.zip`,
including the original logs (324 entries), annotations and artifact inventory.
SHA-256 `379679a84d1ba813c0d7d062fb7a67f15765f386b97d442f55cfe7ace83d73ad`.
Preserve this SHA for a separately authorized complete retry.

## A3 successor da515fe

**2026-12-15. Clean local A3 passed.** [The serial ARM64 successor](https://github.com/valerypopoff/ndarx/commit/da515fe0c803fcab782c513afef61ce03609fa34)
on `codex/p61-mac-serial` matched `da515fe0c803fcab782c513afef61ce03609fa34`,
tree `92feb6f8b4757651cbbe85871c2d1349c5f5cffe`. The review covered
706 files and 13 changes since [6c78e53](#a3-successor-6c78e53).

The first run on `226d706` stopped at the compatibility inventory check.
See `target/serial-a3/logs/07-compat-inventory.txt`. Regeneration changed
the two generation dates and the static test count from 2,022 to 2,024.
Benchmark tables were unchanged. The new detached checkout passed all
100 indexed Windows commands on the first attempt, including inventory
freshness. The Linux checks used a new bundle and fresh builds.

- Rust 1.95.0 passed 832 default, 829 no-default and 10 native accounting
  tests. Windows Node 22.22.3 and 24.15.0 each passed 5,570 native tests
  with three skips, 5,461 scalar Wasm tests with 112 skips and both
  backends' parity checks. Linux x64 glibc Node 22.23.5 and 24.22.3 each
  passed 5,573 debug and 31 optimized tests. Node 24.23.0 passed 44 focused
  tests in each profile. The new shell tests use simulated macOS commands.
- Both Linux fixture regenerations matched. Installed applications passed
  139,776 Windows and 34,944 Linux comparisons. Consumer checks covered
  native, all three Wasm flavors, upgrade, rollback and removal. Both npm
  audits found zero vulnerabilities. RustSec passed with the two existing
  exceptions. Windows benchmark tooling passed 569 tests with two skips.
  Linux passed 571.
- All 96 native controls passed across 960 samples. Peak RSS reached
  467.24 MiB against 768 MiB and maximum growth reached 58.38 MiB against
  128 MiB. The 30 separate application controls peaked at 804.34 MiB with
  79.23 MiB maximum growth under the 1 GiB and 128 MiB limits. All four
  checkout health reports passed.

The report and logs are under `target/serial2-a3/`. Rechecked 446 files
in `private-local-a3-da515fe.zip` with SHA-256
`1e8d876a75a51b7a601fd6cd45611fd9a0359402ccd30a81b01bd81a42bee348`.
This evidence covers local Windows and Linux. Hosted macOS qualification
and the twelve candidate prerequisites are separate checks.

## A4 run 49522269795

**2026-12-15. Repeated capacity stop.** [Release #25](https://github.com/valerypopoff/ndarx/actions/runs/49522269795)
attempt 1 ran from 14:47:17 to 15:03:26 Tbilisi time. This fresh rehearsal
used the unchanged [A3](#a3-successor-6c78e53) branch `codex/p61-observation-pin`
at `6c78e5353d41f920c4df87dd9a44b9e6d5ef11ae`. Main remained at `5d1616b`.
Standard public runners stayed within the $0 runner budget. All 96 cache
entries totaled 11,769,652,155 bytes. The cap remained 10 GB, within
[GitHub's included cache allowance](https://docs.github.com/en/billing/concepts/product-billing/github-actions).

[macOS 15 Node 24](https://github.com/valerypopoff/ndarx/actions/runs/49522269795/job/152464706198)
waited 15 minutes and one second. GitHub reported no hosted runner acquired
and ARM64 capacity constraints. No steps ran on that job. As in [#24](#a4-run-49504274709),
15 jobs passed including macOS Node 22 and both Node versions on Windows
and Linux. The stop cancelled three active fuzz jobs and nine downstream
groups. No executed step failed. There were no artifacts or A5 inputs.
The retained observation repair still lacks hosted verification.

Rechecked 27 files including all 253 original log entries and the runner
annotations in `target/a4-6c78e53-r25/local-evidence-49522269795-1.zip`.
SHA-256 `cf2fffa2b43b81be30665f3b9b132003f98501fc39a160e7c6f5623167ddbe57`.

## A4 run 49504274709

**2026-12-15. Capacity stop.** [Release #24](https://github.com/valerypopoff/ndarx/actions/runs/49504274709)
attempt 1 ran from 13:07:20 to 13:23:17 Tbilisi time. The single rehearsal
used the new branch `codex/p61-observation-pin` at [clean A3](#a3-successor-6c78e53)
commit `6c78e5353d41f920c4df87dd9a44b9e6d5ef11ae`. The repository was public,
the runner budget was $0 and the cache cap remained 10 GB. Main stayed at
`5d1616b`.

[macOS 15 Node 24](https://github.com/valerypopoff/ndarx/actions/runs/49504274709/job/152402383668)
waited 15 minutes with no assigned runner and zero steps. GitHub confirmed
ARM64 capacity constraints. Fifteen jobs passed, including macOS Node 22
and both Node versions on Linux and Windows. The campaign stop cancelled
three active fuzz jobs and nine downstream groups. No executed step failed.
No artifacts were produced. The [Release #23 repair](#local-observation-repair-replay)
still needs hosted verification. Keep this branch and SHA for a separately
authorized full retry. Do not combine runs.

The local archive `target/a4-6c78e53-r24/local-evidence-49504274709-1.zip`
contains 27 verified files including the original logs and annotations.
SHA-256 `9ac9301ebf73ede61ad26a04bf64846a5b8d1f05a2ad9be22c956f2502ac79f9`.

## A3 successor 6c78e53

**2026-12-15. Clean local A3 passed.** The detached checkout matched
`codex/p61-observation-pin` at `6c78e5353d41f920c4df87dd9a44b9e6d5ef11ae`,
tree `9fabda9a44604df6a057e02c81d7392d75a6e630`. All 705 reviewed files
matched before and after qualification. The seven changes from
[493d30f](#a3-successor-493d30f) pin Rust for retained observations,
identify mismatched host fields and cover those changes in tests and docs.
The [local replay](#local-observation-repair-replay) used the parent's
tarballs. Hosted validation on the successor remains open.

- All 100 indexed Windows commands passed on the first attempt. Rust 1.95.0
  passed 832 default and 829 no-default core tests plus 10 native accounting
  tests. Node 22.22.3 and 24.15.0 each passed 5,568 native tests with one
  skip and 5,459 scalar Wasm tests with 110 skips. Both parity checks passed.
- Linux x64 glibc Node 22.23.5 and 24.22.3 each passed 5,569 debug and
  31 focused optimized tests. Node 24.23.0 passed 41 focused tests per
  profile. The Linux benchmark suite passed 571 tests. Windows passed 569
  with two skips. Both npm audits reported zero vulnerabilities. RustSec
  passed with the two existing exceptions.
- Installed applications passed 139,776 Windows and 34,944 Linux numerical
  comparisons. Native and root-only checks covered all three Wasm flavors,
  upgrade, rollback and removal. Both Linux fixture regenerations matched.
- All 96 native controls passed across 960 samples. Peak RSS was 467.49 MiB
  against 768 MiB and maximum growth was 55.75 MiB against 128 MiB.
  The separate 30 application controls peaked at 803.95 MiB with 42.96 MiB
  maximum growth under the 1 GiB and 128 MiB limits. All four checkout
  health reports passed. These bounds apply to the tested workloads.

The private report and receipts are under `target/pin-a3/`. Rechecked
446 files in `private-local-a3-6c78e53.zip` with SHA-256
`cb41d3bd5480500d7fafa455d7396f4e35eb4a61dfae72a3d848c9782eab51d2`.
The [focused macOS runs](#macos-verification-of-493d30f) covered the
parent only. No hosted bundle or A5 acceptance follows from local A3.

## A4 run 49415735562

**2026-12-15. Observation failure.** [Release #23](https://github.com/valerypopoff/ndarx/actions/runs/49415735562)
attempt 1 ran from 03:05:51 to 03:44:07 Tbilisi time on the unchanged
[A3 source](#a3-successor-493d30f) at `493d30f2b4aac1d00d743aabab9acd03cde5cb92`
on `codex/mac-reclaim-cow`. The single non-publishing dispatch used standard
public runners under the $0 compute budget.

45 of 50 jobs passed, including all 19 prerequisites, macOS ARM64 Node 24
source checks, package assembly and the temporary registry test. At 03:43:11
[observation collection](https://github.com/valerypopoff/ndarx/actions/runs/49415735562/job/152121680623)
failed with `worker/parent host conditions mismatch` in the native/Wasm
benchmark. Both comparison reports survived. The native memory observation
was never reached. The campaign stop left the run cancelled, with both
Intel macOS package jobs interrupted, the ARM64 Node 24 package job still
waiting for a runner at cancellation, and finalization unstarted. No other
step failed. There is no candidate record or A5 input.

The failed report omitted the differing keys. Both comparison reports
recorded unavailable `rustc` and `rustHost`. The benchmark parent runs in
the pinned checkout and its worker in a temporary package installation.
An offline Linux probe using the candidate environment collector and
retained root reproduced differences in exactly those two fields when
the checkout pin was missing and the worker could use a default toolchain.
An explicit shared toolchain eliminated the differences. This tests
metadata collection only. The hosted worker values remain unknown.

Verified both downloaded artifact digests and all eight tarballs against
the package manifest. The local archive
`target/a4-493d30f-r23/local-evidence-49415735562-1.zip` contains 32 files
plus checksums, including logs, packages, partial observations and the probe.
SHA-256 `8c137a27a922afe806e63f059e8e250f5f869cf097e279930b84d889d2e9ba02`.

### Local observation repair replay

**2026-12-15. Local profile passed.** The first local invocation used the
hosted run identity by mistake and was stopped before sealing. Its partial
files are excluded. A fresh Linux container used the original `493d30f`
bundle, all eight retained tarballs, Node 24.18.0, Python 3.12.10 and
the proposed collection command with `RUSTUP_TOOLCHAIN=1.95.0` and
`RUSTUP_AUTO_INSTALL=0`. Both comparisons, native/Wasm and native memory
passed as `local/ndarx-replay`, run 1, attempt 1. The parent and all
eight native/Wasm workers reported Rust 1.95.0 on x86_64-unknown-linux-gnu.

The repaired verifier accepted the local bundle on Windows and rejected
the hosted repository and run ID individually and together. A separate
offline check with the checkout compiler installed and no default compiler
reproduced differences in `rustc` and `rustHost` without the override.
The override removed both differences. The local manifest at
`target/observation-r23/local/candidate-observations/manifest.json` has SHA-256
`e798909b477994f30637025c598875af22ee516f5e07a2112ca98776f0969f28`.
This validates the repair locally. Release #23 remains incomplete.

## A4 run 49412522746

**2026-12-15. Capacity stop.** [Release #22](https://github.com/valerypopoff/ndarx/actions/runs/49412522746)
attempt 1 ran from 02:47:53 to 03:03:39 Tbilisi time. The single
non-publishing dispatch used `codex/mac-reclaim-cow` and
`493d30f2b4aac1d00d743aabab9acd03cde5cb92`, matching [clean A3](#a3-successor-493d30f).
The public repo used standard runners under the $0 compute budget.

[macOS 15 Node 24](https://github.com/valerypopoff/ndarx/actions/runs/49412522746/job/152091494090)
waited 15 minutes and one second. GitHub reported ARM64 capacity constraints,
runner ID zero and no executed steps. Fifteen prerequisites passed, including
macOS Node 22 and both Node majors on Windows and Linux. The campaign stop
cancelled three active fuzz jobs and nine downstream job groups. No step
failed independently. No artifacts, candidate record or A5 inputs exist.
The [focused macOS results](#macos-verification-of-493d30f) remain separate.

The local archive `target/a4-493d30f-r22/local-evidence-49412522746-1.zip`
contains 27 verified files including original logs and annotations. SHA-256
`2e1c4081f1240b9a250512484df66130aa58c1e1d6fd6e9cafe342ce1232b5ab`.
Keep the branch unchanged. Recheck identity, cost and duplicate runs before
any separately approved complete rehearsal. No new push is needed.

## A3 successor 493d30f

**2026-12-15. Clean local A3 passed.** The detached checkout of
`codex/mac-reclaim-cow` matched `493d30f2b4aac1d00d743aabab9acd03cde5cb92`,
tree `b75b9718453d907716b09061186747bc08ecd488`. The review covered
705 files and seven changes from [3707c4c](#a3-successor-3707c4c).
All 100 indexed Windows commands passed on the first attempt. The separate
[macOS verification](#macos-verification-of-493d30f) used this same source.
A4 remains open. This A3 run used local Windows and Linux only.

- Rust 1.95.0 passed 832 default and 829 no-default core tests plus
  10 native accounting tests. Windows Node 22.22.3 and 24.15.0 each
  passed 5,568 native tests with one skip and 5,459 scalar Wasm tests
  with 110 skips. Both parity checks passed. Linux Node 22.23.5 and
  24.22.3 each passed 5,569 debug tests and 31 focused optimized tests.
  Linux Node 24.23.0 passed 41 focused tests per profile.
- Native and root-only consumer checks passed, including all three Wasm
  flavors, upgrade, rollback and removal. Installed applications passed
  139,776 Windows and 34,944 Linux numerical comparisons. Both fixture
  environments reproduced the checked-in files. The npm audits reported
  zero vulnerabilities and RustSec passed with the two existing exceptions.
- All 96 native controls passed. Across 960 samples, maximum RSS was
  465.08 MiB against 768 MiB. The largest growth from sample three to ten
  was 55.36 MiB against 128 MiB. The separate 30 application controls
  peaked at 804.32 MiB with maximum growth of 42.03 MiB under their
  1 GiB and 128 MiB limits.
- All four checkout health reports passed, including allocation rejection.
  Keep the [source dispositions](alpha-candidate-preparation.md#45-implemented-source-dispositions--2026-09-12)
  for reduction dispatch, pooling and borrowed metadata. Performance
  questions and the synchronous all-writers stress case remain open.

The private `target/reclaim-a3/` directory contains `qualification.md`,
`a3-index.json`, `commands.json`, `logs/locks.csv`, `logs/09-memory-*.json`,
`composition-index.json` and Linux receipts. Rechecked 447 files in
`private-local-a3-493d30f.zip`. SHA-256
`722111e4b23e731044a7677aae11c3c356462a5534cf13706aae35db2c65d7e2`.

## macOS verification of 493d30f

**2026-12-15. Focused verification passed before [clean A3](#a3-successor-493d30f).**
[Run 49399907499](https://github.com/valerypopoff/ndarx/actions/runs/49399907499)
checked out `493d30f2b4aac1d00d743aabab9acd03cde5cb92`, tree
`b75b9718453d907716b09061186747bc08ecd488`, using workflow-only child
`1ceccc6ec23d1b08fbf3475db29c266ae9266694`. Both jobs used standard
macOS 15 ARM64 runners with Node 24.23.0. Debug passed on attempt one.
The optimized job received no runner and executed no steps on that attempt.
Only that job ran on attempt two. No executed trial was retried.

| Profile | Passed | Peak RSS, MiB | Largest growth, MiB |
| --- | ---: | ---: | ---: |
| Debug ordinary | 15/15 | 624.58 | 55.55 |
| Debug instrumented | 15/15 | 625.69 | 55.56 |
| Optimized ordinary | 15/15 | 623.30 | 55.56 |
| Optimized instrumented | 15/15 | 624.20 | 55.64 |

All 24 rapid-copy trials passed versus 2/24 on [the parent](#macos-verification-of-3707c4c).
All 600 RSS samples stayed below 768 MiB and sample ten minus sample three
stayed below 128 MiB. Both addons passed 21 mutation and lifetime checks
in each profile. The four Rust copy-on-write tests passed in both profiles.

The separate [page reuse probe](native-memory-ownership.md#macos-page-lifetime-after-copy-on-write)
used explicit collection to distinguish release from retention. With zero
live backings after the first release, heap RSS was 439.00 MiB debug and
437.41 MiB optimized. Allocating another six buffers reused the resident
space. Mapped imports returned to 109.47 and 107.02 MiB respectively,
within 1 MiB of each baseline. Both repeated the result on the second cycle.
This does not bound RSS while applications retain buffers or write every copy.

The original ZIPs, job metadata, samples and validation script are in
`target/mac-reclaim-cow/`. Archive SHA-256 values in attempt order are
`04b896a169e08fac9c9a2e690cde740421b7ea735e1ebe59cceaa1e9f5f498cc`
and `d29de21801560945d462d224cf562e7f06b03e6f5db0160523eb170a48d8142d`.

## macOS verification of 3707c4c

**2026-12-15. Blocked for A4.** [Focused run 49389101496](https://github.com/valerypopoff/ndarx/actions/runs/49389101496)
used workflow-only commit `0f6012e7937484f5fca7d632645687ab0a4af5bf`.
Both standard macOS 15 ARM64 runners checked out the exact [A3 source](#a3-successor-3707c4c)
on Node 24.23.0. Both jobs failed. The final gate checks trial outcomes
because the workflow continues after failures to collect diagnostics.

| Rapid-copy trials | Passed | Peak RSS, MiB | Largest growth, MiB |
| --- | ---: | ---: | ---: |
| Debug ordinary | 1/6 | 553.38 | 275.41 |
| Debug instrumented | 1/6 | 498.77 | 220.48 |
| Optimized ordinary | 0/6 | 496.86 | 220.22 |
| Optimized instrumented | 0/6 | 496.97 | 220.38 |

All 36 other trials and all four mutation and lifetime checks passed.
All 600 RSS samples stayed below 768 MiB. The 22 failures exceeded
128 MiB growth from sample three to ten. Each instrumented copy batch
registered four wrappers and one physical backing. In all six optimized
traces, live backings dropped from six to one at batch seven. In trial
one, RSS remained near 497 MiB through batch ten despite the release.
Distinguish delayed finalization from page residency after release before
selecting a repair. The logs alone cannot identify the allocator responsible.

Local evidence under `target/mac-cow-3707c4c/` includes run and job
metadata, parsed samples and `49389101496.zip` with SHA-256
`72f6624a6b7a0e2c496df9a15634aea76812de8119e0fabd6b59db3dcef65a0e`.

## A3 successor 3707c4c

**2026-12-15. Clean local A3 passed.** The detached checkout of
`codex/p61-cow` matched `3707c4c8cd4200dde615f11636bc4140f052b145`,
tree `da759b544ecb4ad19e0256bed73a8b03f356c198`. The review covered
704 paths and 23 changes from [c1c239d](#a3-successor-c1c239d).
The [copy-on-write change](native-memory-ownership.md#successor-review)
subsequently failed the [macOS growth gate](#macos-verification-of-3707c4c).

### Native memory on the clean successor

Each row aggregates 24 fresh processes. Windows x64 used Node 22.22.3
and 24.15.0 optimized. Debian x64 used Node 22.23.5, 24.22.3 and 24.23.0
in debug and optimized builds. Each combination ran three times.
All ten samples per process stayed below 768 MiB. Growth from the
third to the tenth sample stayed below 128 MiB. Maxima are independent.

| Control | Highest RSS, MiB | Largest growth, MiB |
| --- | ---: | ---: |
| Ordinary composition | 374.61 | 0.25 |
| Serial marking | 375.44 | 0.19 |
| Serial with a live JS graph | 469.14 | 9.53 |
| Serial rapid copies | 453.31 | 57.78 |

The [earlier macOS failure](#a4-run-49313036898) occurred on the last
control. Matching its Node version on Linux leaves the platform question
open. The separate diagnostic that synchronously writes every copy can
still exceed 768 MiB. These controls do not bound arbitrary workloads.

### Source, consumers and health

- Rust 1.95.0 passed 831 default, 828 no-default and 10 native accounting
  tests. Both Windows majors passed 5,568 native tests with one skip,
  5,459 scalar Wasm tests with 110 skips and backend parity. Debian
  passed all 5,569 debug tests and 31 focused optimized tests per major,
  plus 41 focused tests in each profile on Node 24.23.0.
- The packed native and root-only installs passed, including all three
  Wasm flavors, upgrade, rollback and removal. Installed applications
  passed 139,776 Windows and 34,944 Linux numerical comparisons.
  Fixture regeneration left both checkouts clean. Both npm audits found
  zero vulnerabilities. RustSec passed with the two existing exceptions.
- All four Windows checkout health reports passed, including allocation
  rejection. The 30 separate application controls passed their 1 GiB
  peak and 128 MiB growth limits. Their maxima were 804.21 MiB and
  91.04 MiB. Keep the three [source dispositions](alpha-candidate-preparation.md#45-implemented-source-dispositions--2026-09-12)
  for reduction dispatch, buffer pooling and borrowed metadata. Their
  performance questions remain open.

The private evidence folder `target/p61-cow-a3/` contains
`qualification.md`, `a3-index.json`, `commands.json`, `logs/locks.csv`,
`logs/09-memory-*.json`, `composition-index.json` and the Linux logs.
The 100 successful indexed Windows checks took 101 attempts. An external
verifier expected 699 paths from the previous revision. The replacement
checked all 704 paths and hashes against the original inventory before
and after the memory runs. Both logs remain in the archive. No candidate
files or limits changed.

Rechecked 446 entries in `private-local-a3-3707c4c.zip`.
SHA-256 `ba223dd1e04e3489363d814298e684ad14960fc1b3c9c14ce5c948415cecb026`. No push, workflow run, tag or publication occurred.

## A3 successor c1c239d

**2026-12-14. Clean local A3 passed.** The local branch
`codex/p61-native-reclaim` holds `c1c239d27ad8425c88c7e17ff11ef127bc743119`,
tree `45023f67ef27f9af5b9aa305d1ee2ca1447ef9a7`. The source review compared
699 paths with [the parent](#a3-successor-483a86d). Only the accounting
schedule, its tests, testing notes and generated inventory changed.
The original [Release #19 failure](#a4-run-49289608828) passed in the
next executed debug suite. [Release #21](#a4-run-49313036898) exposed
a separate failure in the rapid-copy control.

### Serial marking investigation

Debian x64 matched Node 24.23.0 and V8 13.6.233.17-node.66. The original
million-row computation passed locally on the parent and successor. In
both debug and optimized diagnostic builds each sample showed 256,001,152
live backing bytes. Nine wrappers finalized between successive samples.
The failed macOS job recorded RSS and JS memory only. Its samples cannot
establish how many native backings were still live.

A faster workload imported a 900,000-by-8 Float64 array and copied it
three times. The old optimized addon under GC tracing reached 338.22,
557.73 and 777.30 MiB in three batches. The ledger showed 4, 8 and 12 live
backings with zero finalized wrappers. A separate debug run without GC
tracing grew 219.30 MiB between samples three and ten. This reproduces
delayed finalization locally. Allocator retention on macOS remains possible.

The original 448 MiB threshold left seven of the first eight copies and
imports at a single positive adjustment. The [new schedule](testing.md#native-memory-controls)
starts splitting the fifth backing at 320 MiB of external memory. In
the Node 22 sweep, 8 KiB and 4 KiB steps still allowed growth failures.
The 2 KiB step passed the tested bursts at 900,000, 1,050,000 and 1,110,000
rows on both majors. It increases N-API calls for large allocations under
pressure. Reported bytes, view sharing, the 128 KiB fast path, rollback
and finalizer ownership are unchanged. No explicit collection or extra
event-loop turns were added. In repaired Node 24 copy traces, both builds
held four live backings at every boundary.

### Uninstrumented native controls

Each cell gives the maximum across three fresh ten-batch processes per
case and runtime. The last row includes all four cases on Windows x64
Node 22.22.3 and 24.15.0 optimized, and Debian x64 Node 22.23.5, 24.22.3
and 24.23.0 in both profiles. It includes the preceding rows. All samples
must stay below 768 MiB and growth from sample three to ten below 128 MiB.

| Workload | Processes | Peak RSS | Largest growth |
| --- | ---: | ---: | ---: |
| Original serial, Node 24.23.0 debug | 3 | 374.36 MiB | 0.03125 MiB |
| Original serial, Node 24.23.0 optimized | 3 | 371.90 MiB | 0.03125 MiB |
| All ordinary compositions | 24 | 377.27 MiB | 0.57 MiB |
| All serial compositions | 24 | 376.53 MiB | 0.18 MiB |
| Serial with a live JS graph | 24 | 467.01 MiB | 9.26 MiB |
| Serial copy burst | 24 | 542.07 MiB | 0.56 MiB |
| All controls | 96 | 542.07 MiB | 9.26 MiB |

The extra exact-version debug replay initially omitted an imported worker
module and stopped before measurement. The complete replay used that
module from the frozen tree and the SHA-256-checked A3 debug addon. The
ordinary loader omits diagnostic counters. A separate replay read the
diagnostic binaries directly and checked every ledger balance. Keep
diagnostic data separate from the 96 runs. Direct confirmation in both
macOS ARM64 profiles is still required.

### Clean qualification results

- Windows passed 99 commands in 99 attempts. On each Node major, native
  passed 5,567 tests with one skip, Wasm passed 5,459 with 109 skips and
  backend parity passed. Rust passed 827 default and 824 scalar checks
  plus eight native accounting tests. The packed native and root-only
  consumers passed install, upgrade, rollback and removal checks.
- All four pinned Linux builds embedded the commit. Both fixture
  regenerations reproduced the 96 reviewed files. Debian passed 5,568
  debug and 30 focused optimized tests per major, 30 sequential worker
  exits per major and 571 benchmark tooling tests. The exact Node 24.23.0
  optimized run passed 40 focused tests.
- Windows passed 139,776 bounded application comparisons and all four
  memory reports. The same root tarball on Debian passed 79 application
  tests and 34,944 comparisons. Windows also passed all 30 ordinary
  controls under their separate 1 GiB peak and 128 MiB growth limits.
  The 12 CSV runs peaked at 649.56 MiB and the four batch runs at
  801.22 MiB. The largest growth across the 30 was 78.56 MiB on an
  export. Ten exports and four soak runs are included in the total.

The private archive `target/p61-native-reclaim/private-local-a3-c1c239d.zip`
includes the raw diagnostic failures, the extra replay and the clean A3
receipts. All 752 files were rechecked. SHA-256
`12d3cdc8a974e55f7744b575e653c3fae68ece9d757f8d4ee6eab85812ede5ed`.
The [campaign](qualification-campaign.md) review covered 50 hosted jobs
and seven revision checks. No transfer, dispatch or publication occurred.

### Pre-dispatch review on December 14

Rechecked the A3 archive and clean candidate. The [installed comparison](node-readiness-2026-12-14.md#installed-comparison-preflight)
used separate local probes and left the receipts intact. At 17:57 Tbilisi
time the public repository had Actions enabled, no Release conflict and
no remote candidate branch. Release #19 was still the latest at 18:04.
This review has no run ID of its own.

- The 91 live cache entries totaled 10,927,356,451 bytes, above the
  configured 10 GB cap even using binary units. Recheck storage against
  the [campaign budget](qualification-campaign.md#runner-inventory-and-budget)
  before dispatch. The discrepancy alone establishes no charge.
- Windows 11 build 26300 and the local Debian 12.15 x64 image with glibc
  2.36 and Node 24.22.3 are available. Reserve the two fresh blind sessions
  for [A5](application-evidence.md). The host was busy during preflight.
- GitHub returned zero repository environments. Configure and verify
  `npm-publication` and its protection before [promotion](releasing.md).
  That is an A6 prerequisite. The rehearsal never publishes.

## A4 run 49313036898

**2026-12-14. A4 blocked on rapid copies.** [Release #21](https://github.com/valerypopoff/ndarx/actions/runs/49313036898)
attempt 1 ran from 18:46:27 to 18:52:03 Tbilisi time. The existing
`codex/p61-native-reclaim` branch, dispatch input and resolved source
matched [A3 at `c1c239d`](#a3-successor-c1c239d). Both macOS jobs
acquired runners. The [macOS 15 ARM64 Node 24 job](https://github.com/valerypopoff/ndarx/actions/runs/49313036898/job/151735570500)
failed at 18:51:37 in the debug JavaScript suite. Cancellation was requested
at 18:51:42. GitHub confirmed 12 successes, one failure, 15 cancellations
and zero artifacts. No second job failed. The optimized macOS binding,
packaged SPDX checks and finalization remain unverified. No A5 input exists.

The suite recorded 5,474 passes, one skip and one failure. The ordinary
and serial compositions and serial live-graph control passed, including
the case that blocked [#19](#a4-run-49289608828). The [rapid-copy control](https://github.com/valerypopoff/ndarx/blob/c1c239d27ad8425c88c7e17ff11ef127bc743119/tests/spec/native-memory.test.ts#L81)
failed on Node 24.23.0, V8 13.6.233.17-node.66, with
`--no-concurrent-marking` and no explicit GC.

| Batch | RSS bytes | RSS MiB | Increase MiB |
| --- | ---: | ---: | ---: |
| 1 | 348,913,664 | 332.75 | — |
| 2 | 579,682,304 | 552.83 | 220.08 |
| 3 | 810,254,336 | 772.72 | 219.89 |

The third sample exceeded the strict 768 MiB peak limit by 4,947,968
bytes. The separate 128 MiB growth check from batch three to ten was
never reached. Each [batch](https://github.com/valerypopoff/ndarx/blob/c1c239d27ad8425c88c7e17ff11ef127bc743119/tests/support/native-memory-child.mjs#L182)
imports a 900,000 × 8 Float64 input and copies it three times. Those four
backings total 230,400,000 bytes (219.73 MiB). The increments match that
scale while JS heap use stayed below 6 MiB. RSS alone cannot distinguish
delayed finalization from allocator retention. Use a [focused macOS replay](qualification-campaign.md#before-another-full-attempt)
before another full campaign.

The private archive `target/a4-c1c239d-r21/local-evidence-49313036898-1.zip`
contains 27 verified inputs including the 258-entry log ZIP, the check
annotations and the three samples matched to both sources. SHA-256
`671f3c25af7c9ab968f2d227a1eb01e4d0ba9c51f128535b586fd7635421972f`.

### Focused investigation after Release 21

**2026-12-14. Initial capacity failures.** The [macOS 15 run](https://github.com/valerypopoff/ndarx/actions/runs/49316651421)
at `5879eb9` (attempts 1 and 2) and the [macOS 26 fallback](https://github.com/valerypopoff/ndarx/actions/runs/49323422350)
at `7a3a680` (attempt 1) each ended in failure. All six jobs were
cancelled with runner ID zero and zero steps after 15 minutes and one
second each. GitHub recorded both a failure to acquire a hosted runner
and a macOS ARM64 capacity notice on every job. See the check annotations
for [attempt 1](https://github.com/valerypopoff/ndarx/actions/runs/49316651421/job/151748392377)
and [attempt 2](https://github.com/valerypopoff/ndarx/actions/runs/49316651421/job/151760431937).
The workflow's 30-minute job timeout never came into play. Both commits retain
`c1c239d`'s native implementation. The [diagnostic workflow](testing.md#focused-macos-memory-investigation)
separates ordinary controls from ownership tracing.

The local baseline passed 15 ordinary Windows debug trials on Node
24.15.0. It also passed 15 debug and 15 release trials on Linux x64
using the failing job's Node 24.23.0 and V8 13.6.233.17-node.66.
Linux peak RSS was 560.18 and 561.29 MiB respectively. Maximum warm
growth was 54.94 and 54.93 MiB. These results cannot close A4.

**Isolated experiment.** One initial variant kept the 320 MiB start
and shortened adjustments from 2 KiB to 512 bytes above 448 MiB.
One of 32 Windows debug size probes failed at 600,000 rows. RSS grew
146.34 MiB between batches three and ten. Live backings rose from three
to seven, accounting for 146.48 MiB. That identifies outstanding owners
in this probe only. The rapid rise in #21 remains consistent with both
delayed finalization and retained pages.

A second variant started pacing at 256 MiB and selected the next step
from the counter returned by each adjustment. Small arrays, shared
views, charge totals and finalizer semantics stayed unchanged. The
following maxima in MiB are independent across 15 uninstrumented trials
per row. All passed the original strict peak and growth checks. No
extra turns, explicit GC or retries of failed trials enter these totals.

| Host and Node | Profile | Peak RSS | Growth from batch 3 to 10 |
| --- | --- | ---: | ---: |
| Windows x64 22.22.3 | Debug | 535.94 | 9.59 |
| Windows x64 22.22.3 | Release | 535.72 | 9.45 |
| Windows x64 24.15.0 | Debug | 542.95 | 0.43 |
| Windows x64 24.15.0 | Release | 542.89 | 0.23 |
| Linux x64 24.23.0 | Debug | 562.98 | 0.34 |
| Linux x64 24.23.0 | Release | 560.27 | 0.12 |

Separate Node 24 ownership runs passed 60 trials across both hosts
and profiles. All 80 additional 600,000- and 900,000-row probes and
32 Windows debug size probes passed. Both hosts passed nine Rust
accounting tests, including pressure changes and partial rollback.
Windows passed 22 optimized native memory tests on each Node major.

The first Windows CSV setup resolved to the parent checkout. Exclude
all 12 of those runs. A separate consumer package scope verified the
resolved entry, native binary hash and each worker's reported entry.
Three fresh optimized processes per major and dtype each ran ten
million-row iterations. Across these 12 runs the 20 ms sampler saw
at most 830.62 MiB against 1 GiB, with at most 30.72 MiB warm growth
against 128 MiB. This local package layout does not qualify a tarball.

**Keep the prototype separate.** Windows Node 24 debug rapid copies
peaked at 542.95 MiB versus 323.74 MiB at baseline. Separate traces
showed eight live backings at batch three versus four. The smaller
steps also add N-API calls whose throughput cost is unmeasured.

The private archive `target/mac-memory-21/focused-21.zip` contains
72 verified entries, including original and experimental sources,
job metadata, raw measurements, the failed probe and checksums.
SHA-256 `17ad5b149b77ebedaab09ab512cc1b5705d678566e880bcfebe894994bbad9ed`.

#### macOS 15 baseline and repair comparison

[Attempt 3](https://github.com/valerypopoff/ndarx/actions/runs/49316651421/attempts/3)
ran both profiles on ARM64 with Node 24.23.0 and V8 13.6.233.17-node.66.
The [debug job](https://github.com/valerypopoff/ndarx/actions/runs/49316651421/job/151859324350)
failed four of six ordinary rapid-copy trials at batch seven or eight
(maximum 772.94 MiB). The [optimized job](https://github.com/valerypopoff/ndarx/actions/runs/49316651421/job/151859323713)
failed all six at batch three (maximum 770.97 MiB). All 18 ordinary
composition trials passed. The second authorized baseline retry was unused.

In the separate builds with ownership tracing, three of twelve copy
trials failed. Each had eight live backings at the sample immediately
before the failure. By the failing sample eight wrappers had finalized
since the previous sample and only four backings (219.73 MiB) remained
live. RSS still rose by about 220 MiB. The 57,600,000-byte buffers exceed
the [pool's 8 MiB limit](../crates/core/src/pool.rs). This links the
observed spikes to late finalization followed by elevated resident
memory. [V8's external memory handling](https://github.com/nodejs/node/blob/v24.23.0/deps/v8/src/heap/heap.cc#L1323-L1373)
can advance incremental marking without finishing collection. The
binding reports capacity after allocating the backing. Its adjustments
cannot prevent the memory cost of the allocation just made. On Darwin,
[libuv reads process residency](https://github.com/nodejs/node/blob/v24.23.0/deps/uv/src/unix/darwin.c#L145-L160).
The samples cannot identify the allocator's page policy or establish
the exact timing of releases in uninstrumented runs.

[Verification](https://github.com/valerypopoff/ndarx/actions/runs/49351185073)
used [`f8f13a3`](https://github.com/valerypopoff/ndarx/commit/f8f13a368b8821a640aeac4f8c6fdb98544abcbf)
on `codex/mac-memory-21`. Only `src/external_memory.rs` and
`docs/testing.md` differ from `5879eb9`. Both runs used the same
workflow, ten batches, three event-loop turns, serial copy workload
and strict RSS limits of 768 MiB peak and 128 MiB growth from batch
three to ten. A peak failure stops that trial immediately.

**Verification failed.** All ordinary and traced composition trials
passed on both revisions. Only rapid copies exceeded the peak limit.
The table counts fresh processes that completed all ten copy batches.

| Revision and build | Ordinary passes | Ordinary peak MiB | Traced passes | Traced peak MiB |
| --- | ---: | ---: | ---: | ---: |
| Baseline debug | 2/6 | 772.94 | 5/6 | 773.08 |
| Baseline optimized | 0/6 | 770.97 | 4/6 | 771.39 |
| [Prototype debug](https://github.com/valerypopoff/ndarx/actions/runs/49351185073/job/151872605081) | 0/6 | 773.17 | 1/6 | 773.19 |
| [Prototype optimized](https://github.com/valerypopoff/ndarx/actions/runs/49351185073/job/151872604351) | 1/6 | 771.23 | 2/6 | 771.67 |

Across both runs, 12 of 12 traced copy transitions starting with eight
live backings exceeded the peak limit at the next sample. Zero of 142
transitions starting with four or fewer did. These are adjacent samples
within 24 processes, not 154 independent trials. At every failure RSS
increased by 219.62–219.95 MiB, almost exactly the 219.73 MiB allocated
by one batch. In 11 cases the subsequent ownership snapshot showed four
live backings. In prototype debug trial six, batch five reached 773.16 MiB
and the snapshot showed **zero** live backings. All 20 wrappers had
finalized and all 1,152,000,000 registered bytes had been released.
RSS and ownership are sampled consecutively, so they do not establish
the exact instant at which the allocator received each buffer.

The observed failure is a process memory peak after two batches of
native copies survived to a batch boundary. The accounting totals
reconcile. The trial stops at the peak, so recovery time is unknown.
Earlier pressure did not reliably prevent the overlap. Do
not promote `f8f13a3` or repeat A4. Follow the
[within-batch investigation](qualification-campaign.md#before-another-full-attempt)
before selecting another change.

The private archive `target/mac-memory-21/macos15-comparison.zip`
contains 31 verified entries including the job annotations, both
executed log archives, per-trial samples, comparison scripts and hashes.
SHA-256 `313ec646f3e3d5867c491c111abe1dfbdd8349e72a6f676d1924f50643de08ef`.

#### Within-batch allocation and mapped copies

**2026-12-14. Verification failed the growth limit.** The
[allocation tracer](https://github.com/valerypopoff/ndarx/commit/84bd7dc916e299a907fbd996cb9e37308475ee55)
used the original pressure schedule. Run #4 first received no runners.
The two retries produced one [debug trace job](https://github.com/valerypopoff/ndarx/actions/runs/49353541639/job/151897494787)
and one [optimized trace job](https://github.com/valerypopoff/ndarx/actions/runs/49353541639/job/151909007343).
The third attempt inherited the debug result. Count it only once.

Each child used the same 900,000 × 8 Float64 import and three deep
copies, serial marking, three turns, and strict 768 MiB peak and 128 MiB
growth checks. A bounded native trace captured RSS at reservation, fill,
charging, deallocation and batch boundaries. The diagnostic build perturbs
timing, so its pass rate cannot establish ordinary reliability.

| Trace | Passed | Max simultaneous buffers | Highest event RSS (MiB) | Copies with immediate RSS fall over 50 MiB |
| --- | ---: | ---: | ---: | ---: |
| Baseline debug | 12/12 | 8 | 554.14 | 0/324 |
| Baseline optimized | 11/12 | 12 | 771.34 | 0/303 |
| Mapped optimized | 12/12 | 8 | 552.20 | 324/324 |

Baseline optimized trial ten filled twelve separate buffers before
the first release. RSS reached 771.22 MiB on the last fill and remained
at 771.34 MiB after eight releases. The passing trials reused eight
addresses each. Across the baseline, none of the 841 buffer releases
immediately lowered RSS. The peak therefore preceded deallocation, and
the process retained resident pages after ownership ended.

[Run #5](https://github.com/valerypopoff/ndarx/actions/runs/49362158502)
tested [`a649ad3`](https://github.com/valerypopoff/ndarx/commit/a649ad3c4198082053219bf8c4f067ba4d06820a).
It uses private anonymous mappings for macOS deep copies larger than
8 MiB. The [optimized job](https://github.com/valerypopoff/ndarx/actions/runs/49362158502/job/151911926923)
showed a 54.92–54.94 MiB RSS decrease on each of 324 mapped copy
releases. All 108 heap-backed import releases retained their pages at
the immediate sample. None of those traces reproduced twelve simultaneous
buffers, so the original within-batch peak remains a risk.

All 789 optimized Rust unit tests and all 15 ordinary processes passed.
Ordinary rapid copies peaked at 387.47 MiB. Across all ordinary controls
the maximum peak was 623.63 MiB and maximum warm growth was 0.56 MiB.
The separate ownership build passed 14 of 15 trials. In copy trial one,
batch three had four live buffers and 387.03 MiB RSS. Batch ten had eight
and 551.92 MiB RSS. The 164.89 MiB increase matches three additional
resident copies. Mappings returned pages on release but could not reclaim
buffers awaiting finalization. The final workflow check rejected the run.
The [debug job](https://github.com/valerypopoff/ndarx/actions/runs/49362158502/job/151911926109)
received no runner on attempt one. Cross-compilation does not qualify it.

Keep this candidate isolated. The private archive
`target/mac-memory-21/allocation-vs-mapping.zip` contains 30 verified
entries, including job metadata, logs, parsed events and checksums.
SHA-256 `39dbaab37ed4927407b911a493b176bb36424ef2dce5534568f519fc67b950a5`.

## A4 run 49304969146

**2026-12-14. Hosted capacity stop.** [Release #20](https://github.com/valerypopoff/ndarx/actions/runs/49304969146)
attempt 1 ran from 18:07:41 to 18:23:46 Tbilisi time. The new public branch
`codex/p61-native-reclaim`, rehearsal input and GitHub revision all matched
[the A3 freeze](#a3-successor-c1c239d). The public default branch stayed at
`5d1616b`. The cap remained 10 GB before transfer and at dispatch.
[GitHub's billing policy](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
requires a higher configured limit for cache overage charges. The reported
10.18 GiB did not require deleting caches or changing the limit.

At 18:23:02 GitHub cancelled both macOS 15 ARM64 quality jobs,
[Node 22](https://github.com/valerypopoff/ndarx/actions/runs/49304969146/job/151707096834)
and [Node 24](https://github.com/valerypopoff/ndarx/actions/runs/49304969146/job/151707096963).
Each waited 15 minutes and one second, acquired no runner and executed
zero steps. Both checks reported capacity constraints. The remaining
work was stopped at 18:23:29 under the [campaign rule](qualification-campaign.md#authorized-execution-only).

GitHub confirmed 14 successes, 14 cancellations and zero artifacts.
On each Node major, Ubuntu passed 5,476 tests and Windows passed 5,475
with one skip. All four also passed 92 additional tests each. The other
cancellations covered three running fuzz jobs and nine downstream entries.
No test failed. Neither macOS memory profile nor packaged SPDX was tested.
There was no A5 input. [Release #21](#a4-run-49313036898) reused the same
commit and branch with fresh authorization and no inherited results.

The private archive
`target/a4-c1c239d-r20/local-evidence-49304969146-1.zip` contains 33
verified inputs including both check annotations and the 236-entry run
log ZIP. SHA-256
`cae2d7097c7164ec405cfbcaf5f35cadbde4dfd5258be92d617aee2bf8c65ab6`.

## A4 run 49289608828

**2026-12-14. A4 blocked by native memory.** [Release #19](https://github.com/valerypopoff/ndarx/actions/runs/49289608828)
attempt 1 ran from 16:47:10 to 16:50:18 Tbilisi time. The remote branch
`codex/p61-spdx-repair`, reviewed input and resolved SHA matched the
[A3 freeze](#a3-successor-483a86d). Both macOS jobs acquired runners.
The [macOS 15 ARM64 Node 24 quality job](https://github.com/valerypopoff/ndarx/actions/runs/49289608828/job/151653401017)
failed at 16:49:25 on the debug addon. The operator requested cancellation
at 16:50:00 under the [stop rule](qualification-campaign.md#authorized-execution-only).
GitHub confirmed eight successes, one failure and 19 cancellations, with
zero artifacts. The downloaded-binding SPDX check and finalization remain
open. No A5 package set exists.

**Recurrent failure.** On Node 24.23.0 and V8 13.6.233.17-node.66,
the [serial-marking composition](../tests/spec/native-memory.test.ts#L73)
exceeded the strict 768 MiB RSS limit on the third batch. Each row below
is a distinct failed process. Neither reached the ten-batch growth check.

| macOS ARM64 Node 24 | Batch 1 RSS | Batch 2 RSS | Batch 3 RSS | JS heap used at batch 3 |
| --- | ---: | ---: | ---: | ---: |
| [Release #16](#a4-run-49181733061), optimized | 362.48 MiB | 545.67 MiB | 790.00 MiB | 4.75 MiB |
| Release #19, debug | 364.53 MiB | 547.69 MiB | 792.03 MiB | 4.57 MiB |

Release #19 sampled 830,504,960 bytes, 25,198,592 above the ceiling.
The ordinary and additional live-graph tests both passed in that job.
The [8 KiB reporting schedule](https://github.com/valerypopoff/ndarx/blob/483a86dd49155c8b29f8628063f39e1c0fbafa78/src/external_memory.rs#L159) passed
[Release #17](#a4-run-49222420026) in both builds. The unchanged memory
code also passed the debug suite in [Release #18](#a4-run-49284618898).
Those passes do not establish reliable reclamation. The samples alone
cannot distinguish live backings from retained allocator pages.

The [successor investigation](#serial-marking-investigation) compares live
backing bytes, external charges and RSS across both builds. Preserve the
ordinary, live-graph, CSV and export controls, both original limits and
the SPDX fix for the packaged suites.

The private archive `target/a4-483a86d-r19/local-evidence-49289608828-1.zip`
contains 26 verified inputs including the 246-entry GitHub log ZIP, exact
samples, annotations, cancellation receipts and empty artifact inventory.
SHA-256 `3730e8d8cdbcb6355b27f52fcc9928f9320a9e45662a8a5b893823a3e4f49201`.

## A4 run 49284618898

**2026-12-14. Hosted capacity stop.** [Release #18](https://github.com/valerypopoff/ndarx/actions/runs/49284618898)
attempt 1 ran from 16:19:15 to 16:35:36 Tbilisi time. The branch
`codex/p61-spdx-repair`, reviewed input and resolved commit all matched
[the frozen A3 revision](#a3-successor-483a86d). GitHub cancelled the
[macOS 15 Node 22 quality job](https://github.com/valerypopoff/ndarx/actions/runs/49284618898/job/151636036279)
at 16:34:27 after 15 minutes and one second with no assigned runner and
zero steps. The check annotations reported failed runner acquisition and
macOS ARM64 capacity constraints. The operator stopped the remaining jobs
at 16:35:07 under the [campaign stop rule](qualification-campaign.md#authorized-execution-only).

GitHub recorded 15 successes, 13 cancellations and no failed jobs.
Windows and Ubuntu passed the JavaScript suites on both Node majors.
The macOS Node 24 source suite also passed. Three fuzz jobs and nine
downstream entries were cancelled along with the unassigned prerequisite.
No release binaries, observations or candidate bundle were produced.
The downloaded-binding SPDX regression from [Release #17](#a4-run-49222420026)
remains untested on the hosted repair. A4 and A5 remain open.

The capacity stop allowed a fresh run on the same source. [Release #19](#a4-run-49289608828)
supersedes that retry decision. Do not combine partial results. The Windows and Debian offline
dependency probes used no candidate packages and give no A5 credit.

The private archive `target/a4-483a86d-r18/local-evidence-49284618898-1.zip`
retains 25 verified inputs including the 251-entry log ZIP, runner
annotations, cancellation receipts and empty artifact inventory. SHA-256
`47587be38ef04a5d2da1860dcccc4da2040b61efe80a26a40484c3d49df3f837`.

## A3 successor 483a86d

**2026-12-14. Local A3 passed with a recorded retry.** Branch
`codex/p61-spdx-repair` at `483a86dd49155c8b29f8628063f39e1c0fbafa78`,
tree `c0eb9be2205393218b12c3558280c720c70e74ef`, changes five files
relative to [the Release #17 source](#a3-successor-dd583da). All 699
files were checked. Development optimizations and the Pyodide harness
are outside this freeze. A4 remains open.

With empty Windows caches, pinned Rust activation took 20,054 ms,
locked fetching took 12,275 ms and offline metadata took 166 ms.
This reproduces a setup cost exceeding 30 seconds. The original macOS
log cannot apportion that time. Both downloaded-binding suites now
[prepare sources before testing](releasing.md#ci-release-sequence).
The two independent generations, license reads, byte comparisons and
30-second deadline remain intact. Require the hosted macOS check.

- Windows passed all 99 commands in 100 attempts. A Node 24 Git status
  test took 5,617 ms against 5,000 ms while other builds ran. After those
  builds ended, the isolated test took 2,726 ms and the SPDX test 996 ms.
  The full Node 24 native repeat passed at the original limits. Both Node
  versions passed 5,566 native tests with one skip, 5,459 Wasm tests with
  108 skips and parity. Rust passed 827 default and 824 scalar checks.
- All four pinned Linux builds embedded the commit. Both fixture runs
  matched. I started the first Linux diagnostic run before compiling
  the loader and JS entry. Two tests failed on missing files. After the
  build the full diagnostic run passed 571 tests. Debian passed 5,567
  debug and 29 optimized checks per Node major, plus 30 worker exits each.
- Windows passed 139,776 bounded comparisons, four memory reports and
  30 ordinary controls. Peak RSS was 805.06 MiB and maximum growth was
  68.93 MiB under the separate application limits. Debian passed 79
  application tests and 34,944 comparisons. All 63 composition controls
  stayed below 768 MiB peak and 128 MiB growth.

The private archive `target/p61-spdx-a3/private-local-a3-483a86d.zip`
includes the original failures. All 452 files were rechecked. SHA-256
`a5b96db9d6bfb1ed410774d3d639bb8aa3377a3360fe4a49c3966a5c1499463f`.

## A4 run 49222420026

**2026-12-14. A4 blocked.** [Release #17](https://github.com/valerypopoff/ndarx/actions/runs/49222420026)
attempt 1 ran from 09:50:21 to 10:17:41 Tbilisi time. The new branch
`codex/p61-arm-repair`, dispatch input and run all matched the
[A3 commit](#a3-successor-dd583da). The one authorized rehearsal ended
with 42 successes, one failure and seven cancellations under the
[stop rule](qualification-campaign.md#authorized-execution-only).
Remote `main` stayed at `5d1616b`. Nothing was tagged or published.

Both [Release #16 regressions](#a4-run-49181733061) passed in this run.
All four Linux ARM64 runtime jobs used native ARM64 runners. The
[Alpine Node 22 log](https://github.com/valerypopoff/ndarx/actions/runs/49222420026/job/151436616506)
confirms the installed addon, 30 telemetry, 44 preprocessing and five
finance tests, TypeScript and exit 0. On macOS ARM64 Node 24.23.0 the
[debug](https://github.com/valerypopoff/ndarx/actions/runs/49222420026/job/151426984447)
and [optimized](https://github.com/valerypopoff/ndarx/actions/runs/49222420026/job/151436616502)
jobs passed all 21 memory tests including the three composition cases.
Keep the 768 MiB peak and 128 MiB growth limits.

**New blocker.** The optimized macOS ARM64 Node 24 job failed the
[deterministic SPDX and notices test](../tests/spec/supply-chain.test.ts#L99).
Vitest reported 43,841 ms against 30,000 ms. The same test took
594 ms in the debug job. Each generation invokes
[`cargo metadata --locked`](../scripts/generate-supply-chain.mjs#L281)
and reads dependency licenses. The debug job installs Rust and builds
locally first. The optimized job downloads the binding without that
preparation. The log identifies a timeout, with no reported content
mismatch or per-operation timings. Measure cold toolchain and dependency
setup separately from generation before choosing a repair. Preserve
both independent generations and the byte-for-byte comparisons.

The 622-entry log archive, job and cancellation receipts, test timings
and artifact ZIPs are retained in `target/a4-dd583da-r17/`. All eight
package hashes match manifest SHA-256
`addd556e2b1673f4f3c24461bd28a048cc48225104b976e4349594b072b73b98`.
Only the fixed comparison and the inherited comparison's in-progress
marker were uploaded. No finalized candidate exists for A5.
The 32 files in `local-evidence-49222420026-1.zip` were rechecked.
Its SHA-256 is `374d9e5e1b105f3a46579b0f5d1990e26167a47b8a263109eba57ed93af9ec84`.

## A3 successor dd583da

**2026-12-14. Clean local A3 passed.** The local branch
`codex/p61-arm-repair` points to `dd583daa00e6e11ee38c3c39a1f65537112e6d7d`,
tree `7ffd8eeb8984d63e266e675c29e44249567a4a8f`. After the
[inventory stop](#a3-stopped-at-2191fed), the corrected source passed
the inventory check before the freeze and again after packaging.
All 699 files, lock hashes and the clean checkout were verified.
The 12 separate Pyodide changes and this post-run entry are outside the
freeze. This local result preceded [Release #17](#a4-run-49222420026).

| Check | Local result on this revision |
| --- | --- |
| Windows | 99 commands passed from 09:20:17 to 09:45:09 Tbilisi time. Rust passed 827 default, 824 scalar and seven native accounting tests. Node 22.22.3 and 24.15.0 each passed 5,565 native tests with one Linux-only skip, 5,458 scalar Wasm tests with 108 skips and full backend parity. |
| Linux | All four pinned builds embedded the commit. Two NumPy regenerations matched. Debian x64 Node 22.23.5 and 24.22.3 each passed 5,566 debug tests, 29 optimized checks and 30 sequential worker exits. Both ran the Linux shell failure cases. Process and cold-toolchain regressions passed. Linux diagnostics passed 571 tests. |
| Applications | Windows passed 139,776 bounded comparisons, install recovery, four memory reports and 30 ordinary controls. Under the separate 1 GiB application limit, batch Float64 peaked at 804.18 MiB and maximum growth was 60.65 MiB in CSV Float64. Debian verified three Wasm flavors, 79 application tests and 34,944 bounded comparisons. |
| Composition | All 63 extra processes kept the 768 MiB peak and 128 MiB growth limits. The 21 ordinary runs peaked at 375.89 MiB with 0.25 MiB growth, 21 serial runs at 537.44 MiB with 61.13 MiB growth, and 21 serial live-graph runs at 467.17 MiB with 9.59 MiB growth. |

The composition totals include nine optimized Debian runs with the
[failed macOS job's](#a4-run-49181733061) Node 24.23.0 and V8
13.6.233.17-node.66. These peaked at 456.29 MiB with maximum growth
0.12 MiB. That runtime also passed 39 focused tests. Only a hosted
macOS ARM64 run can close the original platform failure.

**Additional Alpine diagnostic.** The pinned ARM64 Alpine Node 22 image
under local emulation loaded the new native addon using the matching
root archive and the ARM64 musl build with SHA-256
`ec55b8df4d645fe7a5838f2fbfad20f949919093823b80b00b3d4df2b64da5fd`.
CommonJS, ESM and 30 telemetry, 44 preprocessing and five finance tests
passed. A separate replay of the original eight archives exercised the
new shell markers through exit 0. The logs preserve two local harness
errors involving PowerShell line endings and Alpine tar member names.
Neither replay establishes native ARM64 behavior or explains the hosted
illegal instruction.

**Private evidence.** The 446 files in
`target/p61-arm2-a3/private-local-a3-dd583da.zip` were rechecked after
archiving. ZIP SHA-256 is
`d914423a19a94aed6a35676214386a67ec4a193e55b66933deb49fe258146c0a`.
The separate `target/p61-arm-diagnosis/local-diagnostics-dd583da.zip`
keeps the experiments, stopped controls and Alpine logs separate from A3.
The [A4 rehearsal](#a4-run-49222420026) used this exact source.

## A3 stopped at 2191fed

**2026-12-14.** The first local ARM64 repair commit passed the four
Linux builds and the native and scalar Wasm suites. The Windows
`07-compat-inventory` gate failed because the generated inventory
still listed 2,017 static test definitions. Regeneration found 2,019
and changed only the count and timestamps. Run `npm run compat:check`
before freezing and retain the same check inside A3. The stopped logs
in `target/p61-arm-a3/` belong to `2191fed` only. Repeat the full gate
on the corrected source.

## ARM64 repair controls

**2026-12-14. Local diagnostics after [Release #16](#a4-run-49181733061).**
No macOS host or native Linux ARM64 runner participated in these checks.
Preserve the failed hosted evidence and require both jobs on the successor.

The unchanged composition passed locally on Debian x64 with Node 24.23.0
and V8 13.6.233.17-node.66, matching the failed job's engine versions.
With serial marking and 1.2 million additional reachable JS objects, the
previous reporting schedule exceeded 768 MiB on all three Node 24 runs
at batch three and all three Node 22.23.5 runs at batch six. An instrumented
Node 24 probe showed 244, 488 and 732 MiB of live native backings. This
reproduces delayed reclamation under marking pressure. The hosted log
alone cannot identify which backings were still live on macOS.

At the same 448 MiB pressure threshold, 64 and 32 KiB steps still let two
batches accumulate in the probe. At 16 KiB, Node 22 grew by roughly 122 MiB
in the new stress case. The [8 KiB schedule](testing.md#native-memory-controls)
keeps the existing fast path through 128 KiB and reports only actual capacity.
The optimized diagnostic build passed 18 Debian runs across the original,
serial and additional live-graph cases. The six live-graph runs peaked at
452.3 MiB with less than 1 MiB growth. One original serial run still grew
122.1 MiB, close to the 128 MiB limit. Keep that check independent.
All 20 Windows CSV worker controls passed with the optimized addon on
Node 22.22.3 and 24.15.0 across both precisions. The main-thread sampler
peaked at 646.7 MiB and maximum warm growth was 61.1 MiB.
Local traces are in `target/p61-arm-diagnosis/`.

Both workflows now select [architecture-matched runners](releasing.md#linux-release-builds)
and preserve the eight pinned runtime tuples. Linux shell tests inject
exit 132 after each command prints output, verify the last phase and
check that later commands stay unexecuted. A native run must still verify
the actual installation and addon. The original signal's cause is unknown.

## A4 run 49181733061

**2026-12-14. Cancelled on a required job failure.**
[Release #16](https://github.com/valerypopoff/ndarx/actions/runs/49181733061)
attempt 1 ran from 03:56:18 to 04:19:34 Tbilisi time. The single dispatch
used `mode=rehearsal` on `codex/p61-probe-repair`. The branch and
`source_revision` matched the [clean A3 commit](#a3-successor-b42992f)
`b42992faadf0f461f02f94c4a20e4a66ae772b3f`. Remote `main` remained at
`5d1616b`. GitHub recorded 32 successes, one failure and 17 cancellations.
All 19 prerequisites, seven native builds, Wasm, assembly and the four
x64 Linux runtime jobs passed. The observation ZIP contains only the
in-progress marker for the first fixed-thread comparison. No candidate
record or A5 input exists.

**Provenance.** Ubuntu Node 24 passed all 571 diagnostic tests. Fifteen
job logs show the two-case fixture passing in 1.47–2.91 seconds. The four
[previously affected jobs](#a4-run-49173456038) passed that assertion
under its unchanged 10-second deadline. All four jobs ended cancelled.

| Fixture in the release matrix | Node 22 | Node 24 |
| --- | --- | --- |
| Packed Wasm | [2,046 ms](https://github.com/valerypopoff/ndarx/actions/runs/49181733061/job/151303610156) | [2,354 ms](https://github.com/valerypopoff/ndarx/actions/runs/49181733061/job/151303609985) |
| Linux x64 GNU native | [1,583 ms](https://github.com/valerypopoff/ndarx/actions/runs/49181733061/job/151303610514) | [1,940 ms](https://github.com/valerypopoff/ndarx/actions/runs/49181733061/job/151303610304) |

**ARM64 Alpine Node 22.** The [failed job](https://github.com/valerypopoff/ndarx/actions/runs/49181733061/job/151303610241)
reported Alpine 3.24.1 and musl 1.2.6. QEMU 10.2.3 then reported signal 4
(illegal instruction), exit 132. The combined step has no completion
marker between the runtime assertion and `npm ci`. No successful install
or addon invocation appears in that log. The failing process is unknown.
The [campaign stop](qualification-campaign.md#authorized-execution-only)
was requested at 04:19:16.

The local diagnostic replay used all 699 source files, the workflow's
pinned ARM64 Node 22 Alpine image and all eight verified archives. The
runtime assertion, clean install, CommonJS and ESM checks, examples, 30
telemetry, 44 preprocessing and five financial tests and TypeScript
declarations passed on Node 22.23.1 with npm 10.9.8. The replay did
not verify parity with the hosted emulator. Keep that hosted gate
open. See `arm-22-checkout.log`. The earlier preparation error in
`arm-22-local.log` used a subdirectory archive missing the assertion script.

**macOS ARM64 Node 24.** This [cancelled release-build job](https://github.com/valerypopoff/ndarx/actions/runs/49181733061/job/151303610215)
logged a failed [composition test](../tests/spec/native-memory.test.ts#L73)
at 04:19:03, before cancellation. The ordinary case passed. With
`--no-concurrent-marking`, Node 24.23.0 sampled RSS of 362.48, 545.67
and 790.00 MiB in the first three batches. Batch three exceeded the
768 MiB ceiling by 22 MiB. The third sample had under 5 MiB of JS heap
in use. The debug job passed, so preserve both build modes when
investigating. Keep the original ceiling and warm-growth limit.

The private set in `target/a4-b42992f-r16/` includes the 616-entry log ZIP,
macOS samples, fixture timings, job outcomes, archive hashes and local
diagnostic inputs. The eight package hashes match the manifest with SHA-256
`c445dc75eb4d22c054e51695e1d41f01ed74df45c21be539040619eb50b5bb72`.
Use these files only for diagnosis.

| File | SHA-256 |
| --- | --- |
| `logs-49181733061-1.zip` | `5fb4af5436427b8315224fa626c153f1941eebb326e2669eda0380c1da5e804a` |
| `release-packages-49181733061-1.zip` | `5b02811641867a7ca6f6ed353408a2c2b638564adf28a0d22eb5778c91a4bbb6` |
| `candidate-observations-49181733061-1.zip` | `0db79528c4782637fb8c01723b36f5e83304f187f7b0aeee5dfc5fc98fea60f8` |
| `local-evidence-49181733061-1.zip` | `0abb92e5e3b463938cb53197cbdf5652a2467dd20e861c815f7fa5b1c1370de3` |

## A3 successor b42992f

**2026-12-14. Clean local A3 passed on a separate repeat.** Branch
`codex/p61-probe-repair` points to
`b42992faadf0f461f02f94c4a20e4a66ae772b3f`, tree
`6da57927a5754b79ce73d55e6bdf8fa828b0eec1`. The
[Release #15](#a4-run-49173456038) repair sets `RUSTUP_AUTO_INSTALL=0`
on the optional compiler probe. Both the default and explicit opt-in
regressions failed before the fix. The probe deadline, output cap, report
checks, workflow, native code and memory limits are unchanged.

**First local stop.** The initial Debian Node 24 debug suite recorded
`ETIMEDOUT` at the provenance assertion and a cleanup hook timeout.
The case took 44.27 seconds during a concurrent ARM64 build. This checkout
already had the pinned Rust toolchain. Nine subsequent instrumented compiler
probes took 15–48 ms. After the builds, the case took 1.36 and 1.52 seconds
on Node 22 and 24 with empty rustup homes. The original stall has no
per-operation trace. Keep its cause open. The first 89 Windows commands
and the diagnostic runs are separate from the passing receipts. Retain
`target/p61-probe-a3/stopped-b42992f.zip` with 162 files and SHA-256
`b0b76060934c9a89a02068c62103ef4a00a4819153c40114d570cce2bc6d47ce`.

**Changed conditions.** The repeat used a fresh detached checkout, new
dependencies and build outputs, dedicated Debian test scratch on tmpfs
and completed all four Linux cross-builds before starting timed suites.
All 699 reviewed files matched. The 99 Windows commands passed from
03:30:43 to 03:55:00 Tbilisi time. The two-case fixture took 1.32 and
1.38 seconds in the full Debian suites under its original 10-second limit.

| Gate | Result on the clean repeat |
| --- | --- |
| Compiler discovery | All nine focused tests passed on Windows and Linux on both Node majors. The loopback controls detected downloads by the unguarded rustup proxy. Both platforms passed all 46 provenance tests on each major with empty toolchain homes and no test download requests. |
| Linux isolation | Eight Linux fixture runs covered absent Rust and cold rustup with default, enabled and disabled automatic installation. All returned the same digest for 1,000,003 Float64 values in 1.21–1.34 seconds. All 66 comparisons, 571 diagnostics and 20 real Linux process exit controls passed. |
| Windows x64 | Rust passed 827 default, 824 no-default and six binding accounting tests. Node 22.22.3 and 24.15.0 each passed 5,563 native and 5,457 scalar Wasm tests with 106 skips. Both parity checks passed. Windows diagnostics passed 569 with two skips. |
| Linux and packages | All four pinned Linux builds embedded the commit. Fixture regeneration matched both CPU settings. Debian Node 22.23.5 and 24.22.3 each passed 5,563 debug tests, 28 optimized regressions and 30 worker exits. Debian Node 24 verified the root tarball, three Wasm flavors, 79 application tests and 34,944 bounded comparisons. |
| Applications | Windows passed installs, recovery, 139,776 bounded comparisons, four explicit-GC runs and 30 ordinary controls. Peak RSS reached 804.46 MiB in Float64 batch processing and growth reached 75.99 MiB in Float32 contiguous export. The 12 CSV controls peaked at 648.36 MiB with maximum growth 61.36 MiB. |
| Composition | All 36 extra fresh processes passed. The 18 ordinary processes peaked at 374.70 MiB with maximum warm growth 0.28 MiB. The 18 serial-marking runs peaked at 552.74 MiB with maximum growth 122.23 MiB. Keep the original 768 MiB absolute and 128 MiB growth limits. |
| Audits | Both root npm audits found zero vulnerabilities. Strict Cargo audit retained the existing two exceptions. The isolated legacy benchmark install reported five high and three critical findings. |

The private set in `target/p61-probe-quiet-a3/` contains 445 verified files
including full command receipts and 15 build output hashes.

| File | SHA-256 |
| --- | --- |
| `a3-index.json` | `5d7da18f1cea4777fb020bac5de668edf3b2494545f594292d31c3010948eb69` |
| `composition-index.json` | `77e2ed0719698935bc5471f28254ab73176a040885a8462a4500cb2f78782140` |
| `docker-index.json` | `18e3dd155af78f48d1259de4d65ac90f1767582f9ab1f381af3e69403b4e074b` |
| `linux-native-index.json` | `a69f42dc8a8fdf875fa5e56fbee0971bbcfb6de12c980bc0fa4920384b4c286e` |
| `regression.log` | `a77b1ac96d809824e4885e6885936394a3081d70822ea02ca6d3b04eca73a90c` |
| `private-local-a3-b42992f.zip` | `af9dbcf94524d628ea92b2bbd711fc15629e3b54431180d7ecd3ace02f389aab` |

## A4 run 49173456038

**2026-12-14. Cancelled after required test failures.**
[Release #15](https://github.com/valerypopoff/ndarx/actions/runs/49173456038)
attempt 1 ran from 02:36:18 to 03:01:52 Tbilisi time. The new branch
`codex/p61-group-repair` resolved to the [A3 commit](#a3-successor-24a09f1)
`24a09f1cd563a0b0e944dd38746d0ca838479626`. The single dispatch used
`mode=rehearsal` and that full SHA as `source_revision`. GitHub recorded
34 successes, four failures and 12 cancellations. Remote `main` remained
at `5d1616b`. There is no finalized candidate or A5 input.

All 19 prerequisites passed. [Ubuntu Node 24](https://github.com/valerypopoff/ndarx/actions/runs/49173456038/job/151269476812)
passed 66 comparisons and all 570 diagnostics, including the Linux
regressions. [macOS ARM64 Node 22.23.5](https://github.com/valerypopoff/ndarx/actions/runs/49173456038/job/151269476874)
passed both composition checks within its 5,563 native tests. All seven
native builds, Wasm, assembly, both temporary registry tests and all four
x64 Linux runtime jobs passed. [ARM64 musl Node 22](https://github.com/valerypopoff/ndarx/actions/runs/49173456038/job/151277212418)
logged 30 passing telemetry tests before cancellation. The four ARM64
Linux runtime jobs remain unqualified.

**Blocker.** Packed Wasm on [Node 22](https://github.com/valerypopoff/ndarx/actions/runs/49173456038/job/151277212155)
and [Node 24](https://github.com/valerypopoff/ndarx/actions/runs/49173456038/job/151277212174)
and Linux x64 GNU native on [Node 22](https://github.com/valerypopoff/ndarx/actions/runs/49173456038/job/151277212441)
and [Node 24](https://github.com/valerypopoff/ndarx/actions/runs/49173456038/job/151277212303)
each hit `spawnSync ... ETIMEDOUT` in the
[two-case provenance fixture](../tests/spec/retained-benchmark-provenance.test.ts#L176).
The 10-second deadline expired before report assertions. Five cancelled
Windows and macOS jobs also logged that case failing around 10 seconds.
The seven earlier quality suites ran it in 1.99–3.04 seconds. The
[campaign stop](qualification-campaign.md#authorized-execution-only)
interrupted observation collection during the first fixed-thread comparison.
Only an in-progress marker survived. None of the four reports completed.

**Offline diagnosis.** The later tests omit Rust installation. Each
isolated case and its coordinator can spend five seconds on the optional
[compiler probe](../benchmarks/environment.mjs#L21). The hosted logs do
not expose the probe's stderr. In separate offline Debian containers,
the exact fixture setup and invocation from the frozen source ran with
Node 22.23.5 and 24.22.3 and rustup 1.29.0. An empty rustup home and a
delayed loopback endpoint produced two Rust 1.95.0 manifest requests per
run. Both runs timed out at 10 seconds. With no compiler or with automatic
installation disabled, both versions finished in 1.19–2.30 seconds and
verified the same SHA-256 over all 1,000,003 Float64 values. This isolates
a reproducible cause locally. The hosted trigger remains unconfirmed.
Keep optional metadata collection offline, cover a cold toolchain with a
deterministic regression and preserve the original deadlines and checks.

The private directory `target/a4-24a09f1-r15/` contains the 606-entry log
archive, job outcomes, timing comparison, diagnostic scripts and replays.
All eight package hashes match the retained manifest with SHA-256
`16bd67d108ca7a96211d37de4b1b31dbc9d310c5c02bbf8676537cb1503d8e4f`.
These archives are diagnostic only. Keep them separate from future runs.

| File | SHA-256 |
| --- | --- |
| `logs-49173456038-1.zip` | `6693791d5438f54994c8b454818717b34506e75a92ee2f06a7e6cfc8be4ca614` |
| `release-packages-49173456038-1.zip` | `5ec43f29a041ffc4ba3cf51515b587c6fffb6332759be8b9a2538d777f82358c` |
| `candidate-observations-49173456038-1.zip` | `c5516c5ee7517226773f71fb743b4ca8d33f4474d1ab42305eed892e7f5f3c5b` |
| `local-evidence-49173456038-1.zip` | `c0d51e5735c50a90f0c73b62dfa04e374931f214fb8e743230df48ab4607da3c` |

## A3 successor 24a09f1

**2026-12-14. Clean local A3 passed.** Branch `codex/p61-group-repair`
points to `24a09f1cd563a0b0e944dd38746d0ca838479626`, tree
`52ed8ad492fa6328c536bbfbabe1a719a275a77d`. The two commits since
[Release #14](#a4-run-49167542400) cover the Linux liveness probe,
process-group cleanup, regression tests and documentation. The release
workflows and memory limits are unchanged. Both clean checkouts matched
all 699 reviewed files. The 99 Windows commands passed from 02:13:30
to 02:35:21 Tbilisi time. Independent Linux clones used the frozen bundle.

**Linux replay.** The [first change](#a3-stop-a5f166d) handled the stat
read race. The second waits for live members of the terminated Linux
group within the existing cleanup deadline. Tests still check the
grandchild immediately after return. All 13 focused tests passed on both
Node majors on Windows and Debian. In 20 real Linux trials a child exited
after opening its stat file. All 20 reads returned `ESRCH` and the probe
reported it stopped. Live, absent and unrelated error controls passed.
Debian Node 24 passed all 66 comparison and 570 diagnostic tests. Windows
passed 568 diagnostics with two skips.

| Gate | Result on the frozen commit |
| --- | --- |
| Windows x64 | Rust passed 827 default and 824 no-default core tests plus six native accounting tests. Node 22.22.3 and 24.15.0 each passed 5,563 native tests and 5,457 scalar Wasm tests with 106 native-only skips. Each parity run covered 791 direct and 336 randomized fixtures, eight ownership checks and five normalized errors. |
| Debian x64 | Node 22.23.5 and 24.22.3 each passed 5,563 debug tests, 28 optimized regressions and 30 worker exits with one addon mapping. Node 24 verified the root archive, three Wasm flavors, 79 application tests and 34,944 bounded comparisons. |
| Builds and fixtures | Four pinned Linux builds embedded the SHA across x64 and ARM64, GNU and musl. Four output mappings and six rejection controls passed. NumPy fixtures regenerated cleanly under both Linux CPU settings and both Windows Python versions. |
| Windows installs | Both Node majors passed native and root-only installs, upgrades and recovery. All 139,776 bounded comparisons used less than half the allowed error. Four explicit-GC probes and 30 ordinary controls passed. Ordinary peak was 805.29 MiB for Float64 batch processing and warm growth reached 80.45 MiB for contiguous export. The 12 million-row CSV runs peaked at 649.52 MiB with maximum growth of 61.11 MiB. Installed workloads retain their 1 GiB and 128 MiB limits. |
| Audits | Both root npm audits reported zero vulnerabilities. Strict Cargo audit retained the exceptions for `RUSTSEC-2024-0436` and `RUSTSEC-2026-0173`. The isolated legacy benchmark install still reported five high and three critical findings. |

**Composition memory.** All 36 additional fresh processes passed across
both Node versions on Windows release and Linux debug and release. In
18 ordinary runs, maximum sampled RSS was 552.64 MiB and maximum warm
growth was 0.32 MiB. With background marking disabled, the other 18 runs
peaked at 537.45 MiB. Debian Node 22 debug grew by 122.28 MiB from batch
three to ten, leaving 5.72 MiB under the 128 MiB limit. The absolute
limit remains 768 MiB.

The private set at `target/p61-group-a3/` includes 436 verified files,
the command ledger, raw samples and 15 output hashes.

| File | SHA-256 |
| --- | --- |
| `a3-index.json` | `99081557784bac9e79074de0f7e6466e7a284997054f8df059d332807fdcc22e` |
| `composition-index.json` | `199648967facc0b75fb11d483c7b46bf7fd124f4b00c8d84007c3bb50e3dde5f` |
| `docker-index.json` | `c7bb2068950359d83441137f14bcc165008db70b4c81cfcdccb3fff64aea9b12` |
| `linux-native-index.json` | `15c69c1eb0922cdad16de0ec8e1c585477ba5d49e94092e60b0e5c11d39daedc` |
| `regression.log` | `2dc3459ab31a31c0595a1d568e3b709eb5fc69167d39c95838e044b53c228837` |
| `private-local-a3-24a09f1.zip` | `0508d41f3e99aa76f7e0f2542b349b264406752a0082cd822508abab9fe7e40f` |

## A3 stop a5f166d

**2026-12-14. Failed locally before push.** At
`a5f166d978cdbdb7170f94bbf3234a4bdd99b912` the [Release #14](#a4-run-49167542400)
probe handled all 20 real Linux exit-during-read controls. Both Node
majors passed all ten focused tests on Windows and Debian. The additional
Debian Node 24.22.3 replay passed 66 comparison tests and 566 of 567
diagnostic tests. The SIGTERM case still saw a running grandchild immediately
after the command returned. Stop here despite 89 successful Windows commands.

With six concurrent test processes, two of 630 instrumented teardowns
observed a grandchild in state `R` after the leader closed. Both processes
were gone at the next check after a 10 ms delay. Waiting for the owned
Linux group within the existing deadline cleared the same trace across
another 630 cases. The real tests still check immediately after return.
Keep the original failure and diagnostic replays separate from clean A3
in `target/p61-procfs-a3/stopped-a5f166d.zip` (SHA-256
`baeb75797e313fc0e807100ff794e721a044704845c524bfe79b0c55e261d662`).

## A4 run 49167542400

**2026-12-14. Cancelled after a required quality job failed.**
[Release #14](https://github.com/valerypopoff/ndarx/actions/runs/49167542400)
attempt 1 ran from 01:40:42 to 01:46:06 Tbilisi time. The new branch
`codex/p61-adaptive-repair` resolved to the [clean A3 commit](#a3-successor-73aa805)
`73aa8056b2edc7270eaeb4125631442036a4e7e8`. The single dispatch used
`mode=rehearsal` and that full SHA as `source_revision`. GitHub recorded
10 successes, one failure and 17 cancellations. Remote `main` stayed at
`5d1616b`. No artifacts, release archives or candidate record were produced.

Both Ubuntu Node majors passed all 5,563 native tests. On
[Ubuntu Node 24.22.3](https://github.com/valerypopoff/ndarx/actions/runs/49167542400/job/151250532824)
the benchmark diagnostic suite passed 564 of 565 tests. The abort test
received `ESRCH` while [reading the grandchild's process state](../scripts/run-bounded-command.test.mjs#L98).
The prior signal probe handles `ESRCH`. The Linux stat read only handles
`ENOENT`. The assertion at line 144 never received a liveness result.
The campaign stopped under the [failure rule](qualification-campaign.md#authorized-execution-only).
The [macOS ARM64 Node 22 job](https://github.com/valerypopoff/ndarx/actions/runs/49167542400/job/151250532799)
was cancelled during compilation. The [Release #13 memory case](#a4-run-49153173273)
and [Release #11 packaging checks](#a4-run-49119329329) remain open.

**Local diagnosis.** On pinned Debian Node 24.22.3, opening
`/proc/<pid>/stat`, waiting for the child to exit and then reading the
open handle reproduced `ESRCH` in all ten trials. An in-memory diagnostic
that accepted either disappearance code at the stat read handled ten
more trials. Both versions identified live and absent children and
propagated injected `EACCES` errors. This supports a race in the test
probe. Keep the cleanup assertions and deadlines intact. Cover this
ordering in a deterministic regression and repeat clean A3 for any repair.

Retain `target/a4-73aa805-r14/` with the request, launch, job inventory,
cancellation receipt, 238 verified log entries and isolated diagnostic.

| File | SHA-256 |
| --- | --- |
| `logs-49167542400-1.zip` | `30a872e19421a217e7d9658b3d068bbaaaf78ca403e50b66f9f8ef3a69de602c` |
| `local-evidence-49167542400-1.zip` | `a1ad697d6fb8b21a0bb8e2a149ea9ed065913270de20bc72dbcf204b42a124cd` |

## A3 successor 73aa805

**2026-12-14. Clean local A3 passed.** Branch `codex/p61-adaptive-repair`
points to `73aa8056b2edc7270eaeb4125631442036a4e7e8`, tree
`9dc4a224f274694726d440ae991bfb27724449c1`. The three changes since
[the stopped A3](#a3-stop-27c2953) cover the native binding and its
accounting tests, developer guidance and this ledger. All 699 reviewed
files matched in the branch and detached checkout. The 99 Windows
commands passed from 00:45:49 to 01:05:45 Tbilisi time. Independent
Linux clones used the frozen Git bundle. The A2 dispositions for reductions,
pooling and borrowed output remain unchanged. No comparative speed claim
is qualified by these checks.

| Gate | Result on the frozen commit |
| --- | --- |
| Windows x64 | Rust 1.95.0 passed 827 default core tests, 824 without default features and six binding accounting tests. Node 22.22.3 and 24.15.0 each passed 5,563 native and 5,457 scalar Wasm tests with 106 native-only skips. Each parity run covered 791 direct fixtures, 336 randomized fixtures, eight ownership checks and five normalized errors. |
| Linux x64 | Debian 12 with glibc 2.36. Node 22.23.5 and 24.22.3 each passed 5,563 debug tests, 28 optimized regressions and 30 sequential worker exits with a single addon mapping. |
| Linux builds | All four pinned x64 and ARM64 GNU and musl builds embedded the commit. Four output mappings and six rejection controls passed. Cross-builds alone do not establish runtime support. |
| Fixtures and packages | NumPy 2.2.6 regeneration was clean with Windows Python 3.12 and 3.14 and both Linux CPU settings. Windows passed native and root-only installs, upgrades and recovery on both Node majors. Debian Node 24 verified the root archive, three Wasm flavors, 79 application tests and 34,944 bounded comparisons. |
| Applications | The 139,776 bounded Windows comparisons used less than half the allowed error. All four explicit-GC probes and all 30 ordinary controls passed. Maximum ordinary peak was 804.95 MiB for Float64 batch processing. Maximum warm growth was 84.08 MiB for contiguous export. All 12 million-row CSV controls passed, with peak 650.25 MiB and maximum warm growth 61.20 MiB. These installed workloads retain their own 1 GiB and 128 MiB limits. |
| Audits | Both root npm audits reported zero vulnerabilities. Strict Cargo audit passed with the existing exceptions for `RUSTSEC-2024-0436` and `RUSTSEC-2026-0173`. Isolated legacy benchmark tooling still reported five high and three critical findings. |

**Composition memory.** The [ten-batch control](testing.md#native-memory-controls)
ran in 36 additional fresh processes across both Node majors on Windows
release and Linux debug and release builds. Each used the same million-row
Float64 input shape, numerical checks and three event-loop turns per batch
without forced GC. All 18 ordinary runs passed with sampled RSS at most
374.56 MiB and a lower final sample than batch three. All 18 runs with
background marking disabled passed with sampled RSS at most 552.83 MiB.
The largest batch-three to batch-ten increase was 122.25 MiB on Debian
Node 22 debug, leaving about 5.75 MiB under the 128 MiB growth limit.
Keep that small margin visible alongside the unchanged 768 MiB ceiling.

The private set in `target/p61-adaptive-a3/` contains 431 verified files.
See `review.json`, `logs/command-index.csv` and the indexes below for the
source, commands, full sample logs, compiler flags and 15 output digests.
This local pass leaves [macOS ARM64 Node 22](#a4-run-49153173273) and
the [Release #11 checks](#a4-run-49119329329) open. A fresh authorized
[A4 rehearsal](qualification-campaign.md) must verify this exact revision.

| File | SHA-256 |
| --- | --- |
| `a3-index.json` | `e289b430c64bb40d3eb95053fb293a2b32b769ca25e0b234160bd98846c4c7b5` |
| `composition-index.json` | `29529e62424c55e4df4f75e0bded4239df63cc8a0e63ee92d289c9365d70f1d0` |
| `docker-index.json` | `f31a50c87ed1664d91f8a57e6ce779eb29073fd47a88099b5d4022ce9f3412a6` |
| `linux-native-index.json` | `05512c5d6c1a31502f2573e53a7bf3ceca689bd6e6f52f795b2c4bc218528cfe` |
| `private-local-a3-73aa805.zip` | `f8cf41bf98d2345dac941b17bc10295aa948d38d152c0d6463ffa5964d0c4503` |

## A3 stop 27c2953

**2026-12-14. Failed locally.** The first [composition repair](#native-pressure-investigation-after-release-13)
at `27c2953b8ac81eb7f93a89fb05f6b225fc6f502d` reported every large
backing in 512 KiB increments. All 36 additional composition processes
passed on Debian and Windows. Their maximum sampled RSS was 614.6 MiB.
Windows command 96 stopped A3 in the separate Node 24.15.0 installed
Float64 CSV worker. The first run sampled 1,054,380,032 bytes on the main
thread. The second reached 1,128,366,080 bytes and tripped the 1 GiB
guard. Keep the failure in `target/p61-pressure-a3/stopped-27c2953.zip`
(SHA-256 `995f61804814d4bb864a6be1dca0364933c59ed78363a6bea3c6c454048515ac`).

Three of four instrumented replays exceeded the ceiling. The fourth
exceeded 128 MiB warm growth. In one trace RSS after iterations 7, 8
and 9 rose from about 340 to 584 to 828 MiB while the JS heap used
under 6 MiB. Smaller uniform steps also failed. Charging most of the
capacity at once and splitting only the last 8 MiB failed the Debian
composition control and the Windows Node 22 growth check.

The [revised binding](testing.md#native-memory-controls) uses the current
external counter to start fine-grained reporting near 448 MiB, leaving
320 MiB between that scheduling threshold and the composition RSS guard.
The two measurements cover different memory. Verify both RSS gates directly.
With the revised Rust source, 20 Windows CSV diagnostics across both Node
majors and dtypes passed with a maximum main-thread sample of 648.4 MiB
and maximum warm growth of 61.3 MiB. Twelve additional Linux composition
diagnostics passed. These experiments used private builds. Keep them
separate from a new clean A3 and the required macOS run. Retain
`target/p61-csv-rss/csv-pressure-diagnostics.zip` (SHA-256
`f4905fe43eea5959fb94c2a7060487f84aca7cfe8a1acb309fc9b2068eb5ad24`).

## Native pressure investigation after Release 13

**2026-12-14. Local diagnostics.** The [hosted job](#a4-run-49153173273)
recorded only a failed assertion. Its exact memory history cannot be
reconstructed. Ordinary runs of the same workload passed on Windows
and Debian x64. On Debian, the old debug addon matched the clean
`48c620e` binary hash. With only background marking disabled, the
composition child crossed 768 MiB in batch three on Node 22.23.5
(367.5, 611.9, 856.1 MiB) and 24.22.3 (370.1, 615.0, 859.2 MiB).
These samples belong to the local reproduction.

A separate diagnostic build recorded 8, 16 and 24 live native backings
after those batches on Node 22. No wrapper had finalized. Each batch
registered 256,001,152 bytes. The large buffers exceeded the 8 MiB pool
ceiling. Changing facade caches in isolation did not clear this stress
case. Delayed reclamation is a reproducible mechanism. Its role on the
original Mac remains unconfirmed.

Reporting the same native capacity in 8, 4 or 2 MiB increments still
failed the Node 22 stress case. One MiB passed with a higher second
sample. At 512 KiB, the diagnostic trace kept at most one batch's
registered bytes live after each yield. The [repair](testing.md#native-memory-controls)
preserves the numerical oracle, allocation sizes and both memory guards.
Only the native binding changes its pressure reporting.

With the repaired debug builds, three fresh processes per setting ran
on Windows (Node 22.22.3 and 24.15.0) and Debian (22.23.5 and 24.22.3).
All 12 ordinary runs passed with a maximum of 376.6 MiB. All 36 diagnostic
runs passed with a maximum of 616.3 MiB across `--no-concurrent-marking`,
`--single-threaded-gc` and `--predictable`, used separately. Keep these
distinct from clean A3, hosted macOS validation and performance claims.
Retain `target/p61-composed-rss/composed-rss-local.zip` (SHA-256
`8c8f9161ee6e00ef52dc72897025827c32e8461c9c8c0322402e622a93196720`).

## A4 run 49153173273

**2026-12-13. Failed before release builds.** [Release #13](https://github.com/valerypopoff/ndarx/actions/runs/49153173273)
attempt 1 was a fresh full rehearsal on the unchanged branch
`codex/p61-observation-repair` at [A3](#a3-successor-48c620e) commit
`48c620ed1aaad518ed2744f9d1aeb3b334b666c7`. The dispatch supplied
`mode=rehearsal` and the full SHA as `source_revision`. The run lasted
from 19:26:09 to 19:44:59 UTC. Remote `main` remained at `5d1616b`.

Both macOS runners started. The [macOS 15 ARM64 Node 22.23.5 job](https://github.com/valerypopoff/ndarx/actions/runs/49153173273/job/151204554275)
passed 5,469 tests and failed one in the first group. The
[composition test](../tests/spec/native-memory.test.ts#L68) runs ten
Float64 batches of 1,000,000 rows and eight columns without forced GC. The
[child assertion](../tests/support/native-memory-child.mjs#L193) requires
sampled process RSS below 768 MiB after each batch. At least one sample
reached that limit. The assertion stopped execution before the separate
128 MiB growth check or the sample dump. The exact RSS, batch and cause
are unknown. This is independent of the Release #11 comparison guard.

The [macOS Node 24.23.0 job](https://github.com/valerypopoff/ndarx/actions/runs/49153173273/job/151204554326)
and both Windows and Ubuntu Node majors each passed 5,562 native tests.
The previous [Release #11](#a4-run-49119329329) macOS Node 22.23.5 job
passed with the same composition test and child source. Preserve the
ordinary workload and limits. Capture per-batch samples on failure and
investigate on macOS ARM64 before another campaign.

GitHub recorded 18 successes, one failure and nine skipped jobs before
matrix expansion. No release archives, observations or candidate record
were produced. The Release #11 fixes still need hosted verification.
The diagnostic set under `target/a4-48c620e-r13/` includes the request,
run and job inventory, check annotations and all 267 verified log entries.

| File | SHA-256 |
| --- | --- |
| `logs-49153173273-1.zip` | `d14080dbc20828af1aa2455960bd02024ec7fe4883b5031a3fc671471237bb9b` |
| `local-evidence-49153173273-1.zip` | `c806957a29cb3a12a1072d0029aed61cce703a6830072ed996fb74b145771117` |

## A4 run 49147587016

**2026-12-13. Cancelled before release builds.** [Release #12](https://github.com/valerypopoff/ndarx/actions/runs/49147587016)
attempt 1 used `mode=rehearsal` and the full [clean A3 SHA](#a3-successor-48c620e)
`48c620ed1aaad518ed2744f9d1aeb3b334b666c7`. The new public branch
`codex/p61-observation-repair` resolved to that commit. Remote `main`
remained at `5d1616b`. The single authorized dispatch ran from 18:33:46
to 18:50:19 UTC.

GitHub cancelled the macOS 15 JavaScript prerequisites for
[Node 22](https://github.com/valerypopoff/ndarx/actions/runs/49147587016/job/151186813376)
and [Node 24](https://github.com/valerypopoff/ndarx/actions/runs/49147587016/job/151186813315)
at 18:48:56 UTC after 15 minutes in the queue. Each check reported
insufficient hosted macOS ARM64 capacity, no assigned runner and zero
executed steps. The campaign stop request followed at 18:50:03 UTC.
GitHub confirmed cancellation.

The final attempt lists 14 successes, 14 cancellations and zero failures.
The Windows and Ubuntu JS suites each passed 5,562 tests on each Node
major. Along with the two macOS jobs, three running fuzz targets and nine downstream jobs
were cancelled. The latter include matrices before expansion. No release
builds, archives, observations or candidate record resulted. Neither
[Release #11 regression](#a4-run-49119329329) reached its hosted check.
A4 remains open. Preserve the branch and recheck its exact SHA before a
separately authorized full rehearsal. No source defect was established by
the runner assignment failure.

Keep the request, attempt inventory, macOS checks, annotations and stop
receipt under `target/a4-48c620e/`. The complete log ZIP passed all 236
entry checks after an interrupted first download. The 17-file diagnostic
bundle excludes the partial transfer.

| File | SHA-256 |
| --- | --- |
| `logs-49147587016-1.zip` | `d27f42b8875def76f9126304590a49d74435f9f7e1c96f59d9f8cd13e77e815e` |
| `local-evidence-49147587016-1.zip` | `0eca45dd10cce36ecc71aabcd1855d64a8fb0c6d4e79d9d83885a4786f5c00d7` |

## A3 successor 48c620e

**2026-12-13. Clean A3 passed.** The [observation and telemetry
repair](https://github.com/valerypopoff/ndarx/commit/48c620ed1aaad518ed2744f9d1aeb3b334b666c7)
at `48c620ed1aaad518ed2744f9d1aeb3b334b666c7`, tree
`a3ef22b128335000cb6db8f4bc664b21ff0168df`, changed 29 paths since
`d7d8929`. Both checkouts matched all 699 reviewed source files. The
detached Windows checkout passed 98 commands from 22:11 to 22:32
Tbilisi time. Independent Linux clones used the frozen Git bundle.
The reduction, pool and borrowed-output implementations are unchanged.
Their A2 scope remains limited to alpha use without speed claims.

| Gate | Evidence on the frozen SHA |
| --- | --- |
| Windows | Rust 1.95.0, 827 default and 824 no-default core tests. Node 22.22.3 and 24.15.0 each passed 5,562 native and 5,457 scalar Wasm tests with 105 native-only skips. Each parity pass covered 791 direct fixtures, 336 randomized fixtures, eight ownership checks and five normalized errors. |
| Linux x64 | Debian 12, glibc 2.36. Node 22.23.5 and 24.22.3 each passed 5,562 debug tests, 27 optimized regressions and 30 sequential worker exits. |
| Docker | All four pinned x64 and ARM64 GNU and musl builds embedded the source SHA. Four output mappings and six rejection cases passed after assigning the empty scratch mount to its unprivileged user. Keep the initial mount ownership failure. |
| Fixtures and packages | The pinned NumPy 2.2.6 fixtures remained unchanged on Windows Python 3.12 and 3.14 and under both Linux CPU selections. Both Windows majors passed native and root-only installs, upgrade and recovery. Debian Node 24 passed three Wasm flavors, 79 application tests and 34,944 bounded comparisons. |
| Applications and memory | All 139,776 Windows comparisons used less than half the error allowance. The four explicit-GC probes and 30 ordinary controls passed. Maximum sampled ordinary RSS was 842,641,408 bytes and maximum growth was 95,608,832 bytes. The comparison runner has a separate hosted memory gate. |
| Audits | Both root npm audits reported zero vulnerabilities. Strict Cargo audit passed with the two existing exceptions. Isolated legacy benchmark tools reported five high and three critical findings. |

**Linux timeout disposition.** During concurrent cross-compilation two
Node 22 build-identity tests exceeded 15 s and 5 s. With compilation
finished, the same debug binary passed the npm inventory check in 656 ms
and the Git index check in 60 ms. All 17 tests in the file passed. The
complete Linux matrix then passed with a fresh scratch directory and the
original limits. Keep `linux-native-isolated.log`, `diagnostic-identity.log`
and `linux-native-after-builds.log` together.

The private set under `target/p61-observation-a3/` contains 428 verified
files. See `logs/command-index.csv`, `logs/environment.txt`, `review.json`
and the A3 index for build flags and 15 output digests. Native release
flags were empty. Wasm used scalar, SIMD and relaxed SIMD. This pass
admitted exactly this source to the authorized non-publishing rehearsal.

| File | SHA-256 |
| --- | --- |
| `a3-index.json` | `9dadb28bcbd09600649963973fcdabce79c77b575abe2fdb24cfba0d8cb2c22a` |
| `docker-index.json` | `0c24e917283da8193e1b684c4732a34d972834b5c8e388efa0d351a7283c3233` |
| `linux-native-index.json` | `f931594b48ad426a76ac632134cbaacbd47266e2b70ee38aaafde6cada6d9702` |
| `private-local-a3-48c620e.zip` | `9758cb68c284238a08f0dcaa3546012d1cf5e1d945c89f88756659376f91a917` |

## A4 run 49119329329

**2026-12-13. Stopped after assembly. Cancellation confirmed.**
After [clean A3](#a3-successor-d7d8929), the owner authorized one new
branch and one non-publishing run. [Release #11](https://github.com/valerypopoff/ndarx/actions/runs/49119329329)
attempt 1 resolved `codex/p61-docker-repair` to
`d7d8929338d2b1882d415887dae0194d20116964`. The dispatch used
`mode=rehearsal` and that full `source_revision`. From 14:06:33 to
14:33:02 UTC GitHub recorded 36 successes, two failures and 12 cancellations.

All 19 prerequisites, seven native builds, Wasm and [assembly](https://github.com/valerypopoff/ndarx/actions/runs/49119329329/job/151104534619)
passed. The four Linux builds reported the clean candidate SHA. Both
registry tests, both packed Wasm tests and all four x64 Linux runtime
checks passed. Release #10's Docker blocker cleared.

- [Retained observations](https://github.com/valerypopoff/ndarx/actions/runs/49119329329/job/151104830435)
  failed in `comparison-fixed-1` on Node 24.18.0. Sampled RSS growth was
  719,032,320 bytes (685.7 MiB) against 536,870,912 bytes (512 MiB).
  The stack shows the drain before warmup. The log does not name the case.
  The artifact contains two failure markers and no completed reports.
- [ARM64 musl Node 22](https://github.com/valerypopoff/ndarx/actions/runs/49119329329/job/151104830616)
  passed 29 of 30 telemetry tests. The trace copy test required positive
  RSS. The logs of the three cancelled ARM64 runtime jobs also show that
  assertion before cancellation. Their final job conclusions remain cancelled.

The remaining jobs were cancelled under the campaign stop rule. No finalized
candidate, A5 decision, promotion, tag or publication resulted. Preserve
the original archives as diagnostic inputs only. Remote `main` stayed at
`5d1616b`.

**Local follow-up outside the candidate.** The pinned ARM64 Node 22
Alpine image reported zero RSS under emulation and reproduced the trace
failure. The revised test checks a distinct report sample and exact
preservation of the captured value. A local Node 22 replay also exposed a
race between worker startup and the 500 ms test deadline. Test timeout
termination separately from delivery of a phase followed by an incomplete
worker exit. Neither production limits nor the test deadline changed.
With the retained root and ARM64 musl binaries, all 30 telemetry tests
then passed on both pinned Alpine Node majors. Zero RSS supplies no
memory qualification. Windows Node 22 and 24 each passed the native
packed smoke tests, including 30 telemetry, 44 batch and five financial
tests. These checks do not complete the cancelled jobs.

An instrumented Debian x64 Node 24.18.0 diagnostic used the retained
Linux GNU binary and root, one thread and the original Node case order.
It omitted Python. The same guard failed at the first warmup of
`sum/float64/scalar-result/10M` with 685,506,560 bytes of growth.
RSS was already 424,546,304 bytes on entry to that case. Four independent
10M Float64 inputs alone require 320,000,000 bytes. A fresh process
running only that case recorded 417,067,008 bytes of growth at the
standard checkpoints. A separate pre-drain reading reached 713,449,472
bytes total. These results implicate accumulated memory and setup costs.
They do not identify the hosted case conclusively or establish a leak.
The [local comparison repair](#local-comparison-repair-after-release-11)
preserves the 512 MiB guard and every case. No comparative timing result
is accepted.

Keep the request, metadata, 624-entry log ZIP, diagnostics and both
downloaded ZIPs under `target/a4-d7d8929/`. Both downloads matched
GitHub's sizes and SHA-256 digests. The archive validator checked the
root, seven platform packages and embedded source identity.

| File | SHA-256 |
| --- | --- |
| `logs-49119329329-1.zip` | `e6796615dc253514d4d22ca1d705a3c87f776dac04e079e2167d9f95227f4d6a` |
| `release-packages-49119329329-1.zip` | `e679499e3413111448854beabd657bb84282042bf5fd4891f9f75533de5ddebd` |
| `release-packages/manifest.json` | `5afea80b4575efebc797d9d3fc81794ddad817843daa727161832a9979b1d50b` |
| `candidate-observations-49119329329-1.zip` | `68564f2bf73be25109e2d6a7608f1441aa717a074fe524cda1a7e649f1902e7e` |

## Local comparison repair after Release 11

**2026-12-13. Diagnostic replay only.** The Linux x64 experiments under
`target/p61-comparison/` used the retained root and GNU packages from
Release #11. The application binaries have the original `d7d8929`
identity. The revised benchmark and verifier are local changes.

- A smaller 16 MiB output budget alone still exceeded the guard at the
  10M sum. Worker threads left substantial RSS in the shared process.
  Their post-drain check passed narrowly while setup reached more than
  663 MB of total RSS. Keep these experiments separate from qualification.
- [Lifecycle v3](benchmarking.md#comparison-memory-and-process-lifetime)
  isolates the Node cases, measures setup, streams input checksums and
  includes the coordinator in the guard. The 128 MiB output budget, all
  23 cases, independent peer inputs, 12 rounds, 150 ms target and three
  warmups are unchanged. Fresh processes also change warm state.
  Discard cross-version throughput comparisons.
- On Debian x64 Node 24.18.0 with Python 3.12.10, NumPy 2.2.6 and
  threadpoolctl 3.6.0, both schedules passed the producer's report
  verifier against the original archive manifest. The 10M sum still
  dominated memory. Combined sampled growth was 435,552,256 bytes
  (415.4 MiB) at one thread and 438,112,256 bytes (417.8 MiB) with
  inherited threads. Keep `full1/out/1.json` and
  `full1/out/inherited.json` with the runner snapshot and log.

**Retained portability failure.** The first [four-report local
replay](qualification-campaign.md#local-observation-replay) sealed inside
Linux. The Windows checkout rejected its comparison manifest hashes.
The source tar from Git on Windows contained CRLF in
`benchmarks/comparison-cases.json` (6,138 bytes). The committed blob and
verifying checkout contained LF (6,096 bytes). Keep `profile1/` and
`bundle-check.log` for that failure. Git now pins both comparison
manifests to LF. A fresh archive with automatic CRLF conversion enabled
matched the committed blobs exactly. The verifier still requires exact
manifest digests.

**Verified local replay.** With the LF archive, the Linux collector
sealed both 23-case comparisons, the native/Wasm comparison and the
native memory report. The 10M sum produced the largest samples again.
Combined growth was 434,028,544 bytes (413.9 MiB) at one thread and
438,157,312 bytes (417.9 MiB) with inherited threads. Both stayed
within 512 MiB. Windows Node 22.22.3 and 24.15.0 each verified all four
reports and rejected both the earlier CRLF bundle and substitution of
the hosted run identity. Input, peer output and mutation checks matched
`full1/` in both schedules. Timing was excluded from that comparison.

Keep `profile2/out/local-observations/` and `local-comparison-v3-lf.zip`
under `target/p61-comparison/`. The local observation manifest SHA-256
is `7fe38ff15be9119efaf26201a6c3d763abc6553f74f2929d69ddc5ddbf8d1e52`.
On the working checkout's existing Windows builds, each Node major
passed 5,562 native tests and 5,457 forced scalar Wasm tests with 105
native-only skips. Each also passed 225 focused checks. The broader
Node 24 comparison and diagnostic suites passed 628 checks on Windows.
The three skipped POSIX cases passed separately on Linux.

These diagnostics cannot complete Release #11. Review and freeze the
successor with the trace tests, repeat full A3 and require a fresh
authorized A4 before A5.

## A3 successor d7d8929

**2026-12-13. Historical A3 pass.** The Docker repair at
`d7d8929338d2b1882d415887dae0194d20116964`, tree
`357b035e453e598df79fd3f412d30e768fc47d6d`, changed ten files since
`521469b`. Both frozen checkouts matched the 699 reviewed source files.
The 98 Windows commands passed from 17:45 to 18:05 Tbilisi time. Linux
checks used separate clean clones of the frozen bundle.

| Gate | Result on the frozen source |
| --- | --- |
| Windows | 827 default and 824 no-default core tests. Node 22.22.3 and 24.15.0 each passed 5,558 native and 5,453 scalar Wasm tests with 105 native-only skips. Parity covered 791 direct fixtures, 336 randomized fixtures, eight ownership checks and five errors. |
| Linux x64 | Debian 12, glibc 2.36, Rust 1.95.0. Node 22.23.5 and 24.22.3 each passed 5,558 debug tests, 27 optimized regressions and 30 sequential worker exits. |
| Linux builds | All four pinned GNU and musl x64 and ARM64 builds produced the expected binary and embedded the frozen commit. Four output mappings and six rejection controls passed. |
| Fixtures and installs | 96 files unchanged across Windows Python 3.12 and 3.14 and pinned Linux NumPy with default and Nehalem selection. Both Windows majors passed native and root-only installs, upgrade and recovery checks. Linux Node 24 passed all three root-only Wasm flavors, 79 tests and 34,944 bounded comparisons. |
| Applications and memory | 139,776 bounded comparisons across 20 Windows rows, all below half their error allowance. Four explicit-GC probes and 30 ordinary controls passed. Maximum sampled RSS was 842,977,280 bytes and maximum growth was 94,613,504 bytes. |
| Audits | Both root npm audits clean. Strict Cargo audit passed with the existing two exceptions. Isolated legacy benchmark tools still reported five high and three critical findings. |

The private set under `target/p61-docker-a3/` includes 423 verified
files and an index of 15 build outputs. The application memory controls
do not measure the comparison runner's working set.

| File | SHA-256 |
| --- | --- |
| `a3-index.json` | `dd1cd3672413555a6d37ac13b0a799ba21deb3904b46b40b25b3eb7b8752034e` |
| `docker-index.json` | `30c9798b48c22d1bf8c7c35f4f36b8d84e27b919b59ed69cafd0ca7a170307bf` |
| `linux-native-index.json` | `9201e3cfc171b93b3d7554e875725700f304ee35c34a4939dc775e7582a8638c` |
| `private-local-a3-d7d8929.zip` | `19e716779629382b6bf33af07699976f5e9ba8bc8513814a55bb671817b1ef14` |

## A4 run 49113249557

**2026-12-13. Linux release builds failed. Cancellation confirmed.**
The owner authorized one new branch and one rehearsal after the
[clean A3 pass](#a3-successor-521469b). GitHub resolved the new branch
`codex/p61-worker-repair` to `521469b8b6cfe2756ed077ec074da6053f44f0ad`
for [Release #10](https://github.com/valerypopoff/ndarx/actions/runs/49113249557)
attempt 1. The request used `mode=rehearsal` and that full `source_revision`.

All 19 prerequisites passed, including the NumPy fixture check, all six
JS jobs, Wasm, audits, sanitizers, Miri and all three extended fuzz targets.
On Ubuntu [Node 22](https://github.com/valerypopoff/ndarx/actions/runs/49113249557/job/151077680468)
and [Node 24](https://github.com/valerypopoff/ndarx/actions/runs/49113249557/job/151077680472)
each passed all 5,558 native tests, including 19 memory and eight consumer
workflow tests. Both Release #9 failures cleared.

The [x64 musl](https://github.com/valerypopoff/ndarx/actions/runs/49113249557/job/151083086789),
[arm64 musl](https://github.com/valerypopoff/ndarx/actions/runs/49113249557/job/151083086828)
and [x64 GNU](https://github.com/valerypopoff/ndarx/actions/runs/49113249557/job/151083086929)
jobs stopped after the image pulls, before toolchain output. The operator
cancelled the rest per the campaign rule. The final attempt inventory
at 13:24:55 UTC contains 19 successes, three failures, 12 cancellations
and no artifacts. The arm64 GNU job was cancelled. GitHub lists some
downstream jobs before matrix expansion. No archive bundle, observations,
A5 approval, tag or publication resulted. Remote `main` stayed at `5d1616b`.

The hosted shell used silent tests. In an isolated clone of the exact
bundle, the [pinned wrapper's file write](https://github.com/addnab/docker-run-action/blob/4f65fabd2431ebc8d299f8e5a018d79a769ae185/entrypoint.sh)
produced `?? semicolon_delimited_script` in the runner workspace and
reproduced the failing clean-source check. Both build steps used this
wrapper. The [local repair](releasing.md#linux-release-builds) streams
the script to Docker and reports the failing revision or paths. It keeps
the clean-source requirement and all four Linux targets.

**Local build checks.** The revised workflow's inner shell compiled
the frozen `521469b` bundle in all three digest-pinned images with
Rust 1.95.0 and locked Cargo dependencies. The x64 and arm64 GNU and
musl builds each produced the expected filename, contained the commit
bytes and left their source clean. The temporary containers were
discarded. Keep the binary hashes in the four `local-*.log` files.
These checks cover compilation only. Installed runtime validation and
the complete hosted workflow remain open.

Separately, the parsed workflow shell ran with a stub compiler in a
disposable checkout. It selected all four filenames and rejected a bad
target, wrong SHA, failed Git status, untracked wrapper script, unstaged
edit and staged edit. Five focused suites passed 80 tests per Node major
and backend on existing Windows builds. The runtime, compatibility,
documentation and harness type checks passed.

Preserve the request, metadata, original logs and local checks under
`target/a4-521469b/`. The 346-entry archive `logs-49113249557-1.zip`
has SHA-256 `e764ddb5ebec94541cd79fae24bb35c864becd63d841f6f52123d2290fb4956f`.
The [Docker successor](#a3-successor-d7d8929) qualified the workflow
edits separately and cleared the builds on Release #11.

## A3 successor 521469b

**2026-12-13. Historical A3 pass.** Reviewed commit
`521469b8b6cfe2756ed077ec074da6053f44f0ad`, tree
`5e6f25477f593aced6a414a291acd0fe44ff794c`, contains 12 changes
since `21b10aa`. Both checkouts matched all 699 source files. The
detached Windows checkout and separate Linux bundle clones stayed clean.
All 98 Windows commands passed from 16:47 to 17:05 Tbilisi time.

| Gate | Result on the frozen source |
| --- | --- |
| Windows | 827 default and 824 no-default core tests. Node 22.22.3 and 24.15.0 each passed 5,558 native and 5,453 scalar Wasm tests with 105 native-only skips in Wasm. Parity covered 791 direct fixtures, 336 randomized fixtures, eight ownership checks and five errors. |
| Linux native | Debian 12 x64, glibc 2.36 and Rust 1.95.0. Node 22.23.5 and 24.22.3 each passed 5,558 debug tests and the 27 optimized regression tests. Both addons had NODELETE and reported the exact commit. Each major passed 30 sequential worker exits with one mapping. |
| Fixtures and installations | Both Windows Python versions and pinned Linux NumPy with default and Nehalem selection left 96 files unchanged. Both Windows Node majors passed native and root-only installations, upgrade, rollback and removal. Linux Node 24 passed the installed root-only three-flavor checks, 79 tests and 34,944 comparisons. |
| Applications and memory | Windows reported 139,776 comparisons across 20 bounded rows. All errors were below half their allowance. Four explicit-GC probes and 30 ordinary controls passed. Peak RSS reached 842,485,760 bytes and maximum growth was 80,314,368 bytes. Node 24 Float64 contiguous export growth was 31.5–32.2 MiB. |
| Audits | Both root npm audits were clean. Strict Cargo audit passed on 208 dependencies with existing exceptions RUSTSEC-2024-0436 and RUSTSEC-2026-0173. Preserve isolation of the separate legacy benchmark tools, which still reported five high and three critical findings. |

**Retained adverse result.** Two Node 22 documentation tests reached the
10-second cleanup timeout on Linux. Both passed in isolation on both
majors. The complete repeat used a dedicated temporary directory after
the concurrent Windows release build finished. The debug addon hashes
were identical and no timeouts changed. The cause of the slow cleanup
remains unconfirmed. Preserve both Linux logs. Neither failure involved
worker teardown. No comparative speed measurements were taken.

The private evidence set under `target/p61-worker-a3/` includes 416
verified files and an index of 15 build outputs.

| File | SHA-256 |
| --- | --- |
| `private-local-a3-521469b.zip` | `a7443b19d12778ff1be5e4a83332a97c24ccd4ec40ad55f86f50426d73c79224` |
| `a3-index.json` | `9c5a152fb442a0f7e2cddd968d6d7422b65275b1edd169a31b48d58bbccf1760` |
| `linux-native-index.json` | `267668aba4e467527539b6ef133930aff021a9273c081ba1e95f4b72284df6d4` |
| `campaign.json` | `52f292d84e37304d6afbf94a5c5dfc587cdc3313cf1deceb70c27a56faf51a8f` |
| `ndarx-0.1.0-alpha.1.tgz` | `eb8ac05268fc292d0c5123606e9d879a479f01f6f0170e809d78dda1af883757` |
| `ndarx-win32-x64-msvc-0.1.0-alpha.1.tgz` | `206fba235ed36c66d8c9ba0d88156edf9a10d6a9f1afe717072499572b3507d9` |

## A4 run 49109134731

**2026-12-13. Both Ubuntu native jobs failed. Cancellation confirmed.**
After the [clean A3 pass](#a3-successor-21b10aa), the owner authorized
one push to the new branch `codex/p61-fixture-repair` and one non-publishing
rehearsal. The remote ref and [Release #9](https://github.com/valerypopoff/ndarx/actions/runs/49109134731)
attempt 1 matched the full reviewed SHA. The request to `release.yml` was

```json
{"ref":"codex/p61-fixture-repair","inputs":{"mode":"rehearsal","source_revision":"21b10aa8586bdea02d622240b2322de039594043"}}
```

The [NumPy job](https://github.com/valerypopoff/ndarx/actions/runs/49109134731/job/151064660789)
passed the same regeneration check that stopped Release #8. On Ubuntu
[Node 22](https://github.com/valerypopoff/ndarx/actions/runs/49109134731/job/151064660924)
and [Node 24](https://github.com/valerypopoff/ndarx/actions/runs/49109134731/job/151064660937),
both native runs reported 5,456 passes, an unexpected worker exit and a
null child status where the ordinary build should refuse tracing with
exit 1. The consumer workflow suite did not complete. The operator stopped
the remaining jobs per the [campaign](qualification-campaign.md).
GitHub recorded eight successes, two failures, 18 cancellations and zero
artifacts at 12:27:35 UTC. The 50-job campaign did not complete. No
candidate bundle, A5 decision, tag or publication resulted. Remote
`main` remained at `5d1616b`.

Retain the request, run, jobs, artifact inventory and 226-entry raw
log archive under `target/a4-21b10aa/`. SHA-256 of `logs-49109134731-1.zip`
is `e956ee9529b58e4f489d72c0e6744ed760d22b2573f1e4d1b658741b63f56dc6`.

### Linux worker diagnosis and local repair

An isolated Debian 12 x64 checkout of `21b10aa` reproduced the two failures
with the locked debug addon, glibc 2.36, Rust 1.95.0 and Node 22.23.5
and 24.22.3. In fresh processes, import alone, refusing diagnostics and
rejecting a constant column all ended in SIGSEGV. Each failed three times
per Node version. The loader trace showed the last worker unloading
the module. Holding it open in the parent restored all 18 expected exits.
Use `gnu-worker-original.log` for these controls. An earlier exploratory
probe passed an incompatible Node CLI option to the example worker.

The [local repair](development.md#native-backing-memory-ownership)
keeps the GNU/Linux addon mapped from first load. The same 36 probes
passed, including the 18 without parent preload. Both Linux debug native
suites passed 5,558 tests each, including 12 fresh load-only processes.
The two affected suites passed 27 tests per Node major on the optimized
Linux build and the existing Windows native build. Each Linux major also
ran 30 sequential workers alternating import alone and a sum. All exited
cleanly with one addon mapping after each exit. Debug and optimized ELF
headers both listed `NODELETE`. These diagnostics use working-copy changes outside
the frozen commit. The [worker successor](#a3-successor-521469b)
subsequently passed clean A3 and both hosted Ubuntu suites.

## A3 successor 21b10aa

**2026-12-13. Historical local A3 pass.** Commit
`21b10aa8586bdea02d622240b2322de039594043`, tree
`cc6fed5663d0b4895fdaa792796c6cd46f108bea`, has 12 changed paths since
`5026f5a`. A separate clean checkout verified all 699 source files.
All 98 commands passed from 16:05 to 16:22 Tbilisi time. The working
tree and index stayed clean. Closeout notes and the Linux worker repair
are outside that source.

| Gate | Observed on this revision |
| --- | --- |
| Windows builds and tests | Formatting, Clippy and 827 default and 824 no-default core tests passed. Node 22.22.3 and 24.15.0 each passed 5,557 native and 5,453 scalar Wasm tests with 104 native-only skips in Wasm. Parity covered 791 direct and 336 randomized fixtures, eight ownership observations and five errors. |
| Fixture repair | Windows Python 3.12 and 3.14 and pinned Linux CPython 3.12.10 with NumPy 2.2.6 passed four regressions and left 96 files byte-identical. Linux covered default and Nehalem OpenBLAS selection. |
| Installed consumers | The root with Windows native and the root alone on both majors passed 30 telemetry, 44 batch and five financial tests per install. All three packaged Wasm flavors, upgrade, rollback and removal passed. Across 20 bounded rows the worst of 139,776 reference comparisons used less than half its allowance. |
| Memory | All four explicit-GC probes and 30 ordinary native controls passed. Maximum ordinary sampled peak was 843,313,152 bytes and maximum measured growth was 87,674,880 bytes. |
| Audits | Production and full root npm audits reported zero vulnerabilities. Strict Cargo audit covered 208 dependencies with the existing RUSTSEC-2024-0436 and RUSTSEC-2026-0173 exceptions. Keep the separate legacy benchmark tree isolated with scripts disabled. Its audit still reported five high and three critical findings. |

The additional Debian 12 Node 24 preflight covered symlink and FIFO tests
and the packed root alone with all three Wasm flavors, 79 application
tests and 34,944 comparisons. It omitted Linux native, which left the
worker issue for A4 to find. Comparative speed and large repeated Wasm
workloads remain open.

Keep the private local records in `target/p61-fixture-a3/`. The archive
contains 404 checked files. The index binds 15 output hashes. These local
archives cannot supply A4 observations.

| File | SHA-256 |
| --- | --- |
| `private-local-a3-21b10aa.zip` | `0b8fcc11dd5dc1759e7097bb573f514b987ead05a90a71c7286cb0bb4bfee9b0` |
| `a3-index.json` | `e8e9945e21debd7c88e47c5762853b7028bc357da62526b4336e2010a0879069` |
| `campaign.json` | `bcea13777fe9fcbf8af351229fae1be7d3ff309f081e5d20b57f4fb3e0fb2f37` |
| `ndarx-0.1.0-alpha.1.tgz` | `1bbb801a520c0a5fa03a826bd4344a4ab5ff6423c6b93013d8ba08e027f1bc6d` |
| `ndarx-win32-x64-msvc-0.1.0-alpha.1.tgz` | `4cd8c7d46aeb4b8d550e7a8749165712f0b577a573eea0cafc998b058a33b8b5` |

## A4 run 49105615890

**2026-12-13. Failed fixture gate, cancellation confirmed.** After the
repository became public, the owner authorized one new branch push and one
rehearsal. The remote `codex/p61-candidate` matched the full A3 revision
below. GitHub accepted [run 49105615890](https://github.com/valerypopoff/ndarx/actions/runs/49105615890)
attempt 1. The revision and metadata job passed. The
[NumPy freshness job](https://github.com/valerypopoff/ndarx/actions/runs/49105615890/job/151053481882)
failed on the exact Git diff after regeneration. The run ended
`cancelled` at 11:47:47 UTC. GitHub listed one success, one failure,
26 cancelled jobs and zero artifacts. No candidate, A5 approval, tag
or npm release resulted. Remote `main` stayed at `5d1616b`.

The [50-job plan](qualification-campaign.md) used only standard public
runners. The previous private-repository budget estimate no longer applies.
Preserve the run, jobs, artifact inventory and raw diff under
`target/a4-5026f5a/`. The original 195-entry log archive
`logs-49105615890-1.zip` has SHA-256
`bdcf603be66e712c0b937a49dff5054e83f84b9683569db16b112231f64c1940`.

With NumPy 2.2.6, A3 regenerated on Windows CPython 3.14.3. Hosted
CPython 3.12.10 changed 49 Float32 cells across ten cases in
`fixtures.json` and one matching power cell in `float32-kernel-reference.json`.
Power differed by one Float32 step. Matrix multiplication and the normalized
projection differed by up to eight steps. The largest difference used 6.46%
of the existing error allowance. No ndarx computation ran in the failed job.

**Local repair only.** The [generator and tests](testing.md#float32-fixture-reproducibility)
retain the original expected bytes and comparison limits. The matrix drift
also reproduced on Windows and Linux CPython 3.12.10. The local hosts did
not exhibit the power drift. Replaying all 50 changed values reconstructed
both original documents exactly. Two regenerations each on Windows
3.12.10 and 3.14.3 and the pinned Linux 3.12.10 wheel with default and
Nehalem OpenBLAS selection left all 96 files unchanged per checkout.
Four Python regression tests passed in each environment. Ten focused
Vitest suites passed 2,888 tests per Node 22/24 native and forced
relaxed-SIMD run. These checks used existing local builds.

The [next source](#a3-successor-21b10aa) passed clean A3 and hosted
fixture freshness. Preserve the failed revision and both attempts.

## A3 successor 5026f5a

**2026-12-13. Historical P6.1 and local A3 pass.** The
operator was the repository owner. The reviewed source was branch
`codex/p61-candidate`, commit `5026f5a12e80fd9f90b8d21ba215ef6e6d1504d6`,
tree `6a193f988c1427cc0cd58230410bf11b79319f9b`. A separate clean checkout
verified all 698 source paths after line-ending normalization, including
76 changes since the Windows preview at `6f8c108`. Both the index and
working tree stayed clean. These closeout notes live outside that freeze.

The successor includes the expanded applications, A5 evidence and promotion
checks, refreshed compatibility inventory, bounded Wasm documentation and
[rehearsal safeguards](qualification-campaign.md). The workflow checks
the requested full revision before checkout. Run verification accepts the
plain workflow path returned by Actions and the exact supported qualified
forms. Regression tests cover workflow identity, runner limits and missing
A5 evidence. No arithmetic, native or Wasm implementation changed since
`6f8c108`. Retain the three [A2 decisions](alpha-delivery-plan.md) for the
worker-aware reductions, capped pool and borrowed preallocated ufunc path.
Q1/Q2 and comparative speed remain open. Host conditions for a repeat of
the [noisy control](implementation/06-performance.md#m2-run-one-bounded-current-measurement-campaign)
did not change. No comparative timings were accepted or repeated.

**Adverse run retained.** The first freeze `f136e01` stopped in Node 22
native validation. A release-archive test expected a schema error before
providing the required A5 Git blob. The verifier correctly rejected missing
evidence first. The repair tests each rejection independently. Both majors
passed the 60 focused tests. An early Linux probe also needed compiled
JavaScript. The final run started afresh with separate outputs and a fresh
Cargo target. No earlier pass supplied a row.

### Local verification

The Windows index covers 93 consecutive successful commands from 14:43
to 14:59 Tbilisi time, including command hashes, times and 15 final
artifact hashes. Host build 26300, Core Ultra 5 245KF, Node 22.22.3 with
npm 10.9.8 and Node 24.15.0 with npm 11.12.1. Rust and Cargo 1.95.0,
wasm-pack 0.13.1, no inherited compiler tuning or incremental compilation.
The index records the actual release fingerprints.

| Gate | Observed on this revision |
| --- | --- |
| Rust and build | Formatting, Clippy, default (827) and no-default (824) core tests, feature checks, diagnostics, layout and allocation passed. |
| Each Windows Node major | 5,557 native and 5,453 scalar Wasm tests passed before adding SIMD. 104 native-only skips per Wasm run. Parity passed 791 direct and 336 randomized NumPy fixtures, eight ownership and five error cases. |
| Contracts and freshness | Checked 60 runtime exports, 20 types and 23 array members, declaration consumers, entrypoint isolation, runtime contracts, harnesses, docs, compatibility generation and drift. NumPy 2.2.6 regeneration left the checkout clean. |
| Packaging and recovery | Native pair and root alone installed separately on both majors. CJS, ESM, strict types, all three Wasm flavors and 18 matched files verified. Each installation passed 30 telemetry, 44 batch and five financial tests with zero skips. Upgrade from the preview, rollback and removal passed. |
| Applications | 20 bounded rows, 139,776 reference comparisons, worst error below 50% of allowance. Both precisions for telemetry and projection, Float64 for financial time series. |
| Memory | Four explicit-GC probes passed with maximum peak and steady growth of 28 and 21.2 MiB. All 30 ordinary native controls passed without forced collection. Peak RSS stayed below 804 MiB and growth below 76 MiB against 1 GiB and 128 MiB limits. Three Node 24 Float64 contiguous export runs grew by 31.5–32.2 MiB. |
| Audits | Production and full root npm audits clean. Strict Cargo audit passed for 208 dependencies against 1,641 advisories at `9af89d8dc6de67777f9d58b78106c8add835ea2b` with existing exceptions RUSTSEC-2024-0436 and RUSTSEC-2026-0173. Keep the isolated legacy JS benchmark dependencies restricted to trusted inputs with install scripts disabled. Their separate audit still reports five high and three critical findings. |

**Additional offline Debian 12 x64 preflight.** A clean bundle clone on
glibc 2.36, Node 24.22.3 and npm 11.19.1 passed the three symlink and FIFO
tests skipped on Windows, 22 helpers and 82 preview tests. Seven checks
requiring an install were skipped in checkout mode. The installed root-only
archive then passed all three flavors, all 79 application tests and five
more reference cases (34,944 comparisons). No Linux native binary was
tested. Keep repeated large work on native and preserve the previous Wasm
stress failures. The [bounded fallback limits](runtime-support.md#node-targeted-wasm)
remain in force.

### Local evidence and original request

Private files under `target/p61-verified/` are local records. Preserve them
before clearing build caches. The ZIP includes the Git bundle, command logs,
local archives, receipts, isolated first attempt and a checked SHA256SUMS
inventory of 451 files. It cannot supply a hosted release record.

| File | SHA-256 |
| --- | --- |
| `private-local-a3-5026f5a.zip` | `1144ca8e971a030e36038d92bd0d0b4c622385e0ffaa2d522d4b1eb37b15bbef` |
| `a3-index.json` | `e0804895d1d8513086434d564bacd403ab0a7bfb96c7be153afb3b86e66b5be2` |
| `campaign.json` | `de1b9153be7ae61135348c384ef55a17a8fab8c58c4285e5d4e9cd2bcb164cf0` |
| `ndarx-0.1.0-alpha.1.tgz` | `8ff1b125ecf4485aefd82fabe8cdcad5c290538566892ba5905e25ad31c9e3c4` |
| `ndarx-win32-x64-msvc-0.1.0-alpha.1.tgz` | `0ce08808cd3c10d274cfb2a3a7a3ff0ca6c889866b1f9c0666be9fed4056df40` |

The one authorized [non-publishing A4 run](#a4-run-49105615890)
used this request body for `release.yml`. Its approval is spent.

```json
{"ref":"codex/p61-candidate","inputs":{"mode":"rehearsal","source_revision":"5026f5a12e80fd9f90b8d21ba215ef6e6d1504d6"}}
```

A successful A4 must retain
eight archives and four observations from one successful attempt. A5
requires fresh applications and blind sessions on those unexpired bytes.
Verify package authority and actual protected approval before A6. The
`npm-publication` environment lookup returned 404 during this review.

## Prior attempts

Historical 2026-09-27 snapshot. **Status: `5d1616b` local A3 matrix passed, but
hosted A4 run `36344595275` failed a missing compatibility-matrix freshness
gate and was canceled. No candidate bundle exists.** The exact
`01a3a61d78702dd95cccab3bf76a11907f172d8b` source passed a separate
51-command A3 and 12-artifact audit, then non-publishing A4 run
[`36256516775`](https://github.com/valerypopoff/ndarx/actions/runs/36256516775)
passed quality, safety (including three extended fuzz targets), all seven
native builds, Wasm build and archive assembly. Packed test jobs failed on an
absent generated root declaration; Linux packed-native runtime tests found
null binding source identities; candidate observations lacked isolated JS
comparison dependencies; and Node 24 temporary-registry rehearsal lost the
anonymous-probe response on a closed socket. The produced
`release-packages-36256516775-1` artifact is diagnostic only, not an eligible
candidate or benchmark input. No four-observation candidate record exists.
The prior
`ecc1fc51e967ac4037406a97d5cfb1c658a45808` passed a complete
clean-checkout A3 retry after a separately retained same-SHA Windows worker
IPC failure. It was pushed and its non-publishing A4 run `36242039532`
found a core panic when copying an empty view. The prior `8139a61` run
`36239892847` attempt 1 failed quality and fuzz jobs;
no archive validation can be accepted.
The prior `8ab8eaa` A3 pass is
historical because its A4 run `36233525958` attempt 1 failed prerequisites.
No hosted root-plus-seven archive bundle, archive-bound observations, two
independent application reports or public release has been verified.**
The `f48e534ab9ecd40335a6c13e043e135fa6d1b226` downstream-gate repair
subsequently passed a separate clean 51/51-command A3 and 12-artifact audit;
the local original-output index is `target/a3-f48e534-logs/10-evidence-audit.json`.
It has not had an A4 run. Later typed-output work was validated at `5d1616b`
in a separate isolated local 51-command matrix and 12-artifact audit. That
source's A4 failed before archive assembly, so it has no accepted hosted
bundle or current speed result. Further paid attempts require a new decision.
The later clean `e026eaef802bfd99e1f07f1dda9257ed858c5d57` local A3
attempt passed both npm clean installs, locked prerequisites, the Rust matrix,
and native/scalar-Wasm/TypeScript builds, then stopped at `adapter:check`:
`toF64TypedArray` was observed on the raw native prototype but absent from
the reviewed capability manifest. This is an incomplete A3, not a passing
candidate or a Wasm behavior failure. The supported owned-copy path requires
that member on both adapters; classify it as `required`, verify native/Wasm
tests, and restart the complete A3 matrix on the repaired clean SHA.
The six earlier failed clean-checkout attempts and `e5c2af6` remain ineligible. The latter
passed its product/build/package/fixture rows but revealed a new RustSec advisory for locked
`rustls` 0.23.36; its transcript logs also did not capture native-tool output. `c641dcf`
updates the lockfile, passes the same-SHA strict RustSec check and has complete captured
command output. Later review found that failed Git status could be reported as clean in
checkout diagnostics and inherited `GIT_*` overrides could redirect build identity to a
different clean repository. Those fixes postdate `c641dcf`; the independent
`6dc2055` A3 run below validated them without merging the historical logs.
The later checkout-report, index-flag and Cargo-watch repairs are validated
separately by `afbda2d`; neither historical run is promoted by that result.

Commit reconciliation: the A1.4/A2 packet is committed as
`2bcb8f4a37d7a84fe9c92986270640bea2282610`, and its candidate-preparation successor is
`b84eda531886d18fc14699c510cebc42bb3c21c4`. `b84eda5` fixed the test-imported Node-CLI
hashbang transform and added the report-only peer/workflow diagnostic. Its isolated A3
checkout passed the Rust, artifact, API, adapter, runtime, type and compatibility rows before
`docs:api -- --check` compared a CRLF checkout file to LF generator output. Generating the
same reference produced no semantic Git diff. `9c604c88cfc4301cf6f9c4c2ec8d1651906489ce`
made that generator comparison line-ending-invariant and passed those same clean rows, but its
full native suite found that `runtime-support.test.ts` tried to remove an LF-only tuple from a
raw CRLF release workflow. The workflow validator itself passed; the test's negative control
did not mutate its fixture. `2050c9b8429db7c2fc5a212f648b16ac715c88e3` normalized that
fixture and passed all preceding source, build, API, adapter, runtime, type, compatibility, and
documentation rows. Its full native run reached 69 passing files and 3,916 passing assertions,
then failed three importing suites because `benchmarks/wasm-schema.mjs` imports the direct
Node CLI `wasm-report-worker.mjs`, whose hashbang lay outside the prior `scripts/*.mjs`
test transform. `cca93f7f8dacf2f516d6b9c91478f4f61c119fbd` made that scoped repair and
passed the full native suite (72 files / 4,014 assertions) and forced-scalar-Wasm suite
(71 files / 3,922 assertions; 92 native-only checks skipped). The Phase-A snapshot test then
rewrote its semantically unchanged snapshot with LF bytes in the Windows `core.autocrlf`
checkout, which made the worktree non-clean for the subsequent SIMD build. The build-identity
guard correctly reported the SIMD binding identity as null instead of claiming the candidate
SHA. `e9984d2e1236cf3f690d9ea6905adeab88069453` pinned that snapshot path to LF and its
new clean checkout passed full native (73 files / 4,015 assertions), forced-scalar-Wasm
(72 files / 3,923 assertions with 92 native-only skips), all three identity-bearing Wasm
builds, package smokes, and diagnostic harnesses. Its exact NumPy 2.2.6 fixture regeneration
then wrote LF bytes for `tests/crossval/fixtures.json` and
`tests/crossval/randomized-alpha-fixtures.json`; their raw Git blob hashes matched `HEAD`,
but absent path policy made `core.autocrlf` report both files as modified. That clean-state
failure is ineligible evidence. `a3be8bca6c8f8f9ef51f8c7aee0d60afe19ae281` pinned both
generated fixture paths to LF and passed the complete local Rust/build/static/full-suite/
package/harness/fixture rows in a new isolated checkout. Its full development
`npm audit --audit-level=high` then reported two high findings through stale allowed
`browserslist` and `nanoid` transitives, although production audit was clean. A separately
inspected non-breaking `npm audit fix --package-lock-only --ignore-scripts` refresh updates
only `package-lock.json`, synchronizes root optional platform selectors with the
`0.1.0-alpha.1` manifest, and leaves four moderate dev-only Vitest advisories whose published
fix is a separate Vitest 5 migration. `77deec0` contains the repair but has no complete
candidate-specific validation index. The package-contract successor `e5c2af6` then found
the new RustSec `rustls` advisory; `c641dcf` fixed it and completed its own clean A3 matrix.
No failed SHA is an eligible candidate, and no hosted candidate or current timed scorecard
is implied.

## Candidate lineage and remaining gates

| Item | State | Evidence or next action |
| --- | --- | --- |
| A3 candidate predecessor | `2bcb8f4a37d7a84fe9c92986270640bea2282610` | Its isolated full native and forced-Wasm suites exposed the test-imported Node-CLI hashbang transform defect. It is ineligible; `b84eda5` is its committed repair. `940389e8b62430fd7891bb141b4e3b8f59fe3fa9` remains the earlier A1/A1.3 source baseline. |
| A3 first failed clean candidate | `b84eda531886d18fc14699c510cebc42bb3c21c4` | The clean checkout reached the API/documentation row after passing Rust, build, API, adapter, runtime, type and compatibility checks. `docs:api -- --check` failed only because Git materialized `docs/api-reference.md` with CRLF while the generator compared raw LF. Preserve this failure; do not splice b84 rows into a successor record. |
| A3 second failed clean candidate | `9c604c88cfc4301cf6f9c4c2ec8d1651906489ce` | The line-ending-invariant generator passed in a fresh CRLF checkout, as did the Rust/build/API/adapter/runtime/type/compatibility rows. The full native suite stopped when `runtime-support.test.ts` attempted an LF-only release-workflow fixture mutation. The runtime validator passed; normalize the fixture before mutation and restart A3 rather than treating the failed negative control as a workflow failure. |
| A3 third failed clean candidate | `2050c9b8429db7c2fc5a212f648b16ac715c88e3` | The normalized workflow fixture passed, along with every preceding source/build/API/adapter/runtime/type/compatibility/documentation row. The full native run reached 69 passing files and 3,916 passing assertions, then three suites failed to parse the hashbang in `benchmarks/wasm-report-worker.mjs` through `wasm-schema.mjs`. The direct Node CLI remains correct; Vitest's scoped transform had covered only `scripts/*.mjs`. Preserve this parser failure, extend the transform only to repository-owned non-dependency `.mjs` modules, and restart A3 from a new SHA. |
| A3 fourth failed clean candidate | `cca93f7f8dacf2f516d6b9c91478f4f61c119fbd` | The repository-owned CLI transform passed; every preceding source/build/API/adapter/runtime/type/compatibility/documentation row passed, as did full native (72 files / 4,014 assertions) and forced-scalar-Wasm (71 files / 3,922 assertions; 92 native-only skips) suites. The native snapshot test rewrote its unchanged snapshot using LF in the `core.autocrlf` checkout, so the subsequent SIMD Wasm build correctly produced no identity and the flavor verifier rejected it. Pin the rewritten snapshot path to LF in `.gitattributes`, test the Git attribute contract, and restart A3 from a new SHA; do not treat an identity-less SIMD artifact as valid. |
| A3 fifth failed clean candidate | `e9984d2e1236cf3f690d9ea6905adeab88069453` | The snapshot-LF policy held through full native (73 files / 4,015 assertions), forced-scalar-Wasm (72 files / 3,923 assertions; 92 native-only skips), scalar/SIMD/relaxed-SIMD identity builds, package smokes and diagnostic harnesses. `npm run fixtures:generate` used NumPy 2.2.6 and produced raw bytes whose Git blob hashes matched `HEAD`, but its LF output left the two generated cross-validation JSON files operationally dirty under `core.autocrlf`. That fails A3 clean-state proof. Pin those exact fixture paths to LF in `.gitattributes`, test the attributes, and restart A3 from a new SHA; do not reinterpret matching normalized contents as a clean candidate. |
| A3 sixth failed clean candidate | `a3be8bca6c8f8f9ef51f8c7aee0d60afe19ae281` | The fixture-LF policy held through full native (73 files / 4,016 assertions), forced-scalar-Wasm (72 files / 3,924 assertions; 92 native-only skips), scalar/SIMD/relaxed-SIMD identity builds, package smokes, diagnostic harnesses, and exact NumPy 2.2.6 fixture freshness without a worktree diff. It is still ineligible because full development `npm audit --audit-level=high` reported two high findings through stale semver-permitted `browserslist` and `nanoid` transitives. Production audit was clean. The reviewed lockfile-only audit refresh removes those high findings, aligns the root optional platform versions to the manifest, and retains four moderate dev-only Vitest advisories that need a separately reviewed Vitest 5 migration. That repair was committed as `77deec0`; do not waive the audit row or splice a3be evidence into a successor. |
| A3 audit-repair baseline, not accepted | `77deec09b0ac0f29068de2513f6d7e604384b735` | The lockfile repair is committed and a clean detached `target/a3-77deec0` checkout exists. No complete command/log index, online npm audit verdict, or final A3 handoff is recorded for this SHA. The newer package-contract cleanup cannot be validated by its old checkout. Collect every A3 row on the resulting new SHA. |
| A3 seventh failed clean candidate | `e5c2af6676e18d44c5b5de67319f429345e594b8` | The committed seven-platform package-contract cleanup passed the Rust, native and forced-Wasm suites, all three Wasm builds, package consumers, harnesses and NumPy 2.2.6 fixture freshness in a clean detached checkout. Online production npm audit found zero vulnerabilities; the full audit found only four moderate dev-only Vitest advisories. The refreshed RustSec database found `RUSTSEC-2026-0285` in locked `rustls` 0.23.36, reached through optional MKL build tooling. This blocks A3. Preserve the failed audit and the attempt; its PowerShell transcript files did not retain native command output, so its passing rows cannot be promoted to a complete log index. |
| A3 historical validation, now superseded | `c641dcffbebee4750a731890abe424bf6374b7f2` | The narrow `rustls` 0.23.45 / `rustls-webpki` 0.103.15 lock refresh passed every then-required A3 row in clean detached `target/a3-c641dcf`. The exact 48-command index, artifact hashes, audits and memory reports remain below. Reproduced post-freeze provenance defects block promotion of this SHA; the hardened successor has its own independent record. |
| A3 historical validation, now superseded for changed source | `6dc20553c09c66e5426789218c4761cb625ee300` | Clean detached `target/a3-6dc2055` completed all 48 ordered A3 commands with current audits, native/Wasm memory, three Wasm flavors and exact-source build identities. The local evidence index and artifact hashes are below. Later checkout-report, Git/index-flag and Cargo-watch fixes do not inherit this proof; a new committed SHA needs a complete A3 rerun. |
| A3 historical validation, now superseded for changed source | `afbda2d9b4be863cc85403823f0e73d8f41a051e` | Clean detached `target/a3-afbda2d` passed all 48 ordered same-SHA commands, fresh online audits, native/Wasm memory, three Wasm flavors, package consumers and final artifact/log verification. Later release-pack and Git-probe source changes cannot inherit this proof; it is not a hosted archive, current speed result or release approval. |
| Post-`afbda2d` source hardening | A3 DONE locally at `b68396b74c15922e4ad2fc7c0ab16637a42c5851` | `release:pack` checks the live clean checkout against its compiled sidecar before replacing staging and before sealing the manifest; SBOM timestamp and tracked-baseline Git probes ignore ambient repository/index overrides. The clean detached checkout passed the independent 48-command A3 matrix below. This is source proof, not hosted archive or publication approval. |
| Post-`b68396b` release-integrity hardening | A3 DONE locally at `c2475708b2276b88823b8c3927b7e233d12c6a64` | The release pack checks the archived compiled-JavaScript closure and sidecar against its pre-pack snapshot; retained validation compares platform legal bytes to the root; installed retained native/Wasm smokes check binding identity. The isolated checkout passed its own 48-command A3 matrix below. No hosted archive exists for this source. |
| Post-`c247570` source including package/publication repair and retained-workflow diagnostics | A3 DONE locally at `8ab8eaa5ea92ef9fd324725430c2f44ed4733f75` | The clean managed checkout passed its own 48-command A3 matrix, including full native/forced-Wasm suites, all three Wasm flavors, packed consumers, fixture freshness, current audits and native/Wasm memory. The new runner rejects internal-worker passthrough and metadata overrides. Its original logs and identities are indexed below. This is source health, not hosted archive or current speed acceptance. |
| Hosted-prerequisite repair after failed `8ab8eaa` A4 | A3 DONE locally at `ddac1b4e8b3573c61916f562e5e257145159b129`; A4 FAILED | The fresh clean checkout passed 51/51 logged commands and a 12-artifact identity audit, including npm 11 clean install, locked fuzz fetch, locked cargo-audit install, full native/forced-Wasm suites, package smokes, audits and memory. A4 run `36235951260` attempt 1 found a real empty-view indexing defect, a Node 24 synthetic export mismatch and stale generated compatibility counts. This local health is not archive or speed acceptance. |
| Empty-index repair after failed `ddac1b4` A4 | A3 DONE locally at `09e696e8d8814a91c59733392227fb4aa4cc34f0`; A4 FAILED | The reused clean managed checkout passed 51/51 newly logged commands and a 12-artifact identity audit, including full native/forced-Wasm suites, all Wasm flavors, package smokes, current audits and memory. Its A4 run `36237563777` attempt 1 found an adjacent empty-view slice defect, Node 24 Wasm capability naming drift, and Windows Vitest worker/timeout failures. No retained archive or speed report from this SHA is accepted. |
| Empty-slice/hosted-check repair after failed `09e696e` A4 | A3 DONE locally at `8139a61d9b256596c43661d8aba07c4ad0f93c34`; A4 FAILED | The clean managed checkout passed 51/51 new commands and a 12-artifact identity audit. The exact NumPy 2.5.3 preflight and eight supplementary local packed-archive application/runtime tasks passed. Run `36239892847` found a native-only JS test requiring an unbuilt Wasm artifact and a fuzz oracle that incorrectly guaranteed slices beyond the cross-backend stride limit. No retained seven-platform bundle or current speed verdict exists. |
| Hosted test-harness repair after failed `8139a61` A4 | A3 DONE locally at `ecc1fc51e967ac4037406a97d5cfb1c658a45808`; A4 FAILED | The first A3 attempt's native Vitest worker IPC failure is retained; an unchanged direct rerun passed, then a completely separate 51-command clean-SHA retry and 12-artifact audit passed. All six native-only JS jobs and the full Wasm facade passed in hosted run `36242039532`, but the bounded-array fuzzer found a product panic while copying an empty view. No archive or speed result exists for this SHA. |
| Empty-copy repair after failed `ecc1fc5` A4 | A3 DONE locally at `01a3a61d78702dd95cccab3bf76a11907f172d8b`; A4 FAILED | A separate clean checkout passed 51/51 logged commands and a 12-artifact identity audit. Its authorized non-publishing run `36256516775` passed all extended fuzz targets and archive assembly, then failed packed tests, Linux archive identity, observations and Node 24 registry rehearsal. The archive artifact is diagnostic only; no current speed result or release candidate exists. |
| Typed-output and raw adapter repair | A3 previous matrix PASSED locally at `5d1616bc035dfc9f47e62094cb157bf16747aa08`; A4 FAILED | Isolated 51-command A3 and 12-artifact audit: `target/a3-5d1616b-logs/10-evidence-audit.json`. Four self-run Windows Node 22/24 native/Wasm archive installs passed two application tasks each, but lack exact A4 identity. Hosted run `36344595275` attempt 1 found generated compatibility counts stale (1955 versus 1959 static tests) and was canceled before archive assembly. The local A3 checklist omitted this CI gate; the source needs a new complete A3 after repair. |
| Candidate version policy | Implemented source policy | `0.1.0-alpha.1` in manifests is an intended version, not registry or archive proof. |
| A1 contract/workflow source work | DONE locally, committed baseline | Equal-batch rank-3 matmul, the owned worker recipe, generated fixtures, native/Wasm full suites, core tests, public contract/docs gates, and empty-consumer native/Wasm smokes passed for the committed source content. The isolated `6dc2055` A3 validation is indexed below as history. |
| A1.3 Float64 ergonomics | DONE locally, committed baseline | Scalar-left/right and strided Float64 arithmetic, n-ary signed-axis joins and 742-case direct corpus are implemented. Fresh focused native/Wasm tests and the 204-case contract selection pass; this is not A3 evidence. |
| A1.3/A1.4 current-scorecard integration | DONE locally | Schema-2 evaluation compares portable source/artifact identity while preserving every per-install provenance digest in the observation record. The pure and retained-runner integration regressions pass; no real 2.5.3 scorecard has been timed. |
| A2 no-speed-claim scope | DONE decision and source review | The three exact-source rows below approve alpha inclusion without a speed claim; `c247570` A3 core, package and memory health passed for that source. A4 archive-bound observations and A5 application acceptance remain mandatory. |
| Q1/Q2 historical comparison | OPEN, non-blocking for invited alpha | On 2026-09-23 a fresh eight-second sample showed 34.26–45.57% total CPU, so Q1 timing did not start. The default selector found no usable BLAS pool under sandbox, but explicit owner-context CPython 3.12.10 / NumPy 2.2.6 / threadpoolctl 3.6.0 / scipy-openblas passed the untimed preflight. The September matched pair still matches `reduce.rs`, `pool.rs`, `ufunc.rs` and `tuning.rs`, but `js/stable-api.ts`, `js/loader.ts` and `src/lib.rs` have drifted; that pair isolates its historical guard but cannot certify the current public path without refreshed matched packages. Reserve the unchanged retry for a named quiet window. |
| Current-alpha scorecard Python preflight | DONE locally again at `ecc1fc5`; timing OPEN | The ignored `target/scorecard-py312` environment contains Python 3.12.10, NumPy 2.5.3, threadpoolctl 3.6.0 and scipy-openblas. The exact current-case fixed-one-thread `--preflight` passed from the clean candidate checkout on 2026-09-26. Eight timed retained-package cases still require A4's exact archive bundle and a quiet host. |
| Q2 pool decision | OPEN | It depends on the Q1 disposition and its separate matched-pair latency/RSS protocol. |
| Hosted rehearsal, detector evidence, archives | FAILED for `5d1616b` | Non-publishing [run `36344595275`](https://github.com/valerypopoff/ndarx/actions/runs/36344595275) attempt 1 failed quality's generated compatibility freshness step and was canceled to limit paid minutes. No retained candidate archives or observations exist for this source. |
| Package name, registry, OIDC/bootstrap authority | UNKNOWN / not checked | Read actual npm/repository state only when the release operator has approved access. |
| A5 application acceptance | OPEN / planned | No eligible A4 bundle. The [solo protocol](implementation/08-application-acceptance.md) supersedes the previous tester gate. The local kit and previous engineering runs cannot close A5. |

### Seventh hosted A4 failure — `5d1616b`, 2026-09-27

The [non-publishing run](https://github.com/valerypopoff/ndarx/actions/runs/36344595275)
used exact source `5d1616bc035dfc9f47e62094cb157bf16747aa08` and attempt 1.
Quality's `Compat Matrix Freshness` job failed because inventory-only generation
counted 1,959 static test definitions while the committed matrix recorded
1,955. Its preceding native debug build, TypeScript build, Tier-1 validation,
fixture reproducibility and release metadata checks succeeded. After the
prerequisite failure, the run was canceled rather than spending more minutes
on jobs that could not produce an accepted candidate. The local A3's
compatibility-drift check did not cover generated-inventory freshness. The
push-triggered [CI run](https://github.com/valerypopoff/ndarx/actions/runs/36344554125)
failed, while the separate [Memory Safety run](https://github.com/valerypopoff/ndarx/actions/runs/36344554103)
passed; neither substitutes for the canceled release rehearsal. The
follow-up source adds one read-only `compat:check` shared by local A3 and CI,
regenerates both matrix artifacts, and must receive a new exact-SHA A3 before
another separately authorized paid rehearsal. This run supplies no A4 pass,
retained archive, four observations, or current speed verdict.

### Sixth hosted A4 failure — `01a3a61`, 2026-09-26

The [non-publishing rehearsal](https://github.com/valerypopoff/ndarx/actions/runs/36256516775)
for exact SHA `01a3a61d78702dd95cccab3bf76a11907f172d8b` completed with
failure. Quality, six Node OS/version JS jobs, Miri, sanitizer, all three
extended fuzz targets, seven native builds, Wasm build and assembly passed.
Downstream packed test jobs failed because their test setup called `statSync`
on the ignored napi-generated root `index.d.ts`, absent there. Linux Docker
builds produced bindings whose source identity was `null`, so the exact-archive
Linux runtime smokes correctly rejected them; the root-owned container's
runner-owned Git checkout is the leading cause, and a clean-SHA preflight must
prove this in the next run. Candidate observations failed before measurement
because the isolated JavaScript comparison dependencies were not installed.
The Node 24 temporary-registry rehearsal lost the anonymous mutation probe
response to `UND_ERR_SOCKET`; a retry must still receive an explicit auth
rejection. Node 22 registry rehearsal passed.

The failed run's `release-packages-36256516775-1` artifact (ID
`10911501656`, 8,386,865 bytes) and its downloaded zip SHA-256
`BCB0FA7D74CDE56B7B0DDBD469360F13BFFD7E4D5D0476B3E9921C27C1433BB2`
are **diagnostic only**. A local Windows exact-archive native smoke passed,
but that cannot override failed Linux/runtime/observation gates. Logs and
archive are under ignored `target/a4-01a3a61-failed-jobs/` and
`target/a4-01a3a61-diagnostic/`. The final candidate-evidence job was skipped.

### Historical clean A3 — `01a3a61`, 2026-09-26

The separate clean-checkout A3 for full SHA
`01a3a61d78702dd95cccab3bf76a11907f172d8b` passed 51/51 ordered
commands and a 12-artifact identity audit. Its original ignored logs are
`target/a3-01a3a61-logs/`; the 103,930-byte evidence zip
`target/a3-01a3a61-evidence.zip` has SHA-256
`9DB373DE88FEA02637737AF52AAB43CC6144E372F696021B71BEE00E438780B5`.
That local pass is historical after A4 failed; it cannot validate the current
corrective source.

### Fifth hosted A4 failure — `ecc1fc5`, 2026-09-26

The [non-publishing rehearsal](https://github.com/valerypopoff/ndarx/actions/runs/36242039532)
for exact SHA `ecc1fc51e967ac4037406a97d5cfb1c658a45808` passed the
previously failing native-only JS tests on Linux, Windows and macOS under
Node 22 and 24. The full Wasm facade, Miri, Linux sanitizer, and both other
extended fuzz jobs passed. Its extended `bounded_ndarray_ops` fuzz job found a **product** panic:
`to_c_contiguous()` reached the two-dimensional row-copy fast path for an
empty `[rows, 0]` view; a later row start was beyond the backing buffer even
though no element was addressable. The failed log is retained locally under
ignored `target/a4-ecc1fc5-failed-jobs/108404282437.txt`. The mutable source
now has a deterministic reproducer and a zero-size early return in the shared
strided-copy helper. That local fix is not an A3 pass or replacement A4 result.
The failed run skipped all downstream package, observation and archive jobs;
its only retained workflow artifact is the bounded-fuzzer crash.

### Historical clean A3 — `ecc1fc5`, 2026-09-26

The first isolated attempt at full SHA
`ecc1fc51e967ac4037406a97d5cfb1c658a45808` passed prerequisites, Rust,
build and static product checks, then its Windows native Vitest worker closed
an IPC channel after 53 passing files. The original log and command index are
preserved in ignored `target/a3-ecc1fc5-logs/`; the 48,290-byte archive
`target/a3-ecc1fc5-first-attempt.zip` has SHA-256
`81933EAC2542795C6CF70723F7CCD03148404F390947308B49E7976355159F3C`.
An unchanged direct `npm run test:ci` rerun then passed all 75 native files
and 4,036 tests (including the separately isolated 92-case layout fixture).
No passing rows from the failed attempt were spliced into A3.

A separate fresh-install, source-bound retry passed all 51 recorded commands,
including both full backend suites, three Wasm flavors, packed consumers,
fixture freshness, online audits and memory health. Its final clean-checkout
audit matched 12 artifact hashes and the compiled JavaScript identity to the
full SHA. The original logs are ignored `target/a3-ecc1fc5-retry-logs/`;
their 112,404-byte archive is `target/a3-ecc1fc5-retry-evidence.zip`, SHA-256
`81F14798D8319F381FD6040A45BDD63414A1940D698FF00B7079B42BD3D2ECDC`.
Native baseline/peak/after-GC RSS was 87,433,216 / 107,671,552 /
97,189,888 bytes; Wasm was 87,937,024 / 119,017,472 / 110,039,040
bytes. Both checks passed. The untimed fixed-one-thread Python 3.12.10 /
NumPy 2.5.3 / threadpoolctl 3.6.0 / scipy-openblas preflight passed. The
candidate was source-validated locally but its subsequent hosted rehearsal
failed. It was not archived or timed.

### Current clean A3 — `8139a61`, 2026-09-26

The isolated managed checkout at
`C:\Users\valer\.codex\worktrees\a3-hosted-repair\ndarx` passed 51/51 recorded
commands with a final clean status, source-matched compiled JavaScript identity,
12 hashed artifacts, fresh dependency audits, native and forced-scalar-Wasm
full suites, three Wasm flavor builds, package consumers, fixture freshness,
and native/Wasm memory health. The audit and original command logs are in
ignored `target/a3-8139a61-logs/`; their 111,455-byte evidence archive is
`target/a3-8139a61-evidence.zip`, SHA-256
`FDAC8C0EC80999D347DE958B693658DD8C20296DED2DD4781C66AD9112A9226D`.
Native baseline/peak/after-GC RSS was 87,240,704 / 107,708,416 /
97,214,464 bytes; Wasm was 87,789,568 / 118,779,904 / 109,621,248
bytes. Both memory-health checks passed. The untimed fixed-one-thread Python
3.12.10 / NumPy 2.5.3 / threadpoolctl 3.6.0 / scipy-openblas preflight passed.

The maintainer also ran two independent-oracle application tasks from locally
packed native and Wasm installs on Windows x64, each on Node 22.22.3 and
24.15.0: 4,096x8 standardization/projection and 128x128 dense matmul. All
eight task/runtime combinations passed numerical and backend-tier assertions;
raw output is ignored `target/self-canary-8139a61/results.json`. These were
solo synthetic exercises, **not** two independent users, hosted retained
archives, quiet-host comparative timings, A4 observations, or A5 acceptance.

### Fourth hosted A4 failure — `8139a61`, 2026-09-26

The [non-publishing rehearsal](https://github.com/valerypopoff/ndarx/actions/runs/36239892847)
passed metadata, lint, dependency audit, compatibility freshness, NumPy fixture
reproducibility, Rust feature/tests, Miri, Linux sanitizers and the full Node
Wasm facade. All six native-only JS platform/Node rows failed one new test:
`adapter-capabilities.test.ts` attempted to snapshot a Wasm artifact that
those rows do not build. The dedicated Wasm job builds it and passed the
actual adapter contract. The bounded-array fuzzer generated repeated slices
of an empty view until the resulting byte stride exceeded the enforced
cross-backend range; `slice_axis` correctly rejected that request, but the
fuzz oracle incorrectly expected every valid-axis/nonzero-step slice to
succeed. These two harness faults make A4 ineligible, even though no new
product mismatch is established by these failures. Original failed logs are
ignored `target/a4-8139a61-failed-jobs/`. The working-tree repair shares the
symbol canonicalizer between the pure unit test and raw snapshot subprocess,
and makes the fuzzer assert the expected portable-stride rejection. It needs
a fresh commit and complete A3 before another hosted attempt.

### Third hosted A4 failure — `09e696e`, 2026-09-26

The [next non-publishing run](https://github.com/valerypopoff/ndarx/actions/runs/36237563777)
passed the previously failing macOS Node 24 and compatibility-inventory jobs,
but its bounded-array fuzzer found that slicing a nonempty axis of a transposed
zero-element array can still advance the anchor outside an empty buffer.
Node 24's Wasm capability check observed the well-known disposal symbol under
the newer `Symbol.dispose` description rather than Node 22's `nodejs.dispose`.
The Windows Node 22 suite timed out one Git-subprocess-heavy identity test at
Vitest's 5-second default under concurrent hosted load, and Windows Node 22/24
reported closed Vitest worker IPC channels after the exhaustive layout scan.
The former is addressed by a scoped test timeout; the latter is mitigated by
running the exhaustive layout fixture in its own process. Local Node 24.15
passed the original complete suite and the layout fixture independently, so
the hosted IPC cause is not yet proven; the next hosted run must verify the
mitigation. The full Node Wasm facade job stopped at the symbol classification,
not an observed numerical disagreement. Original failed logs are retained in
ignored `target/a4-09e696e-failed-jobs/`. This run cannot supply archives or
speed evidence.

The same source had passed all 51 clean-checkout A3 commands and a 12-artifact
audit on `09e696e8d8814a91c59733392227fb4aa4cc34f0`. Its local evidence
archive is ignored `target/a3-09e696e-evidence.zip`, 111,419 bytes, SHA-256
`214145C9C54EB1A22A890579A7A0074311E19F7016F5783220107EABB0F37426`.
Native baseline/peak/post-GC RSS was 87,461,888 / 108,167,168 / 97,665,024
bytes; Wasm was 88,051,712 / 118,931,456 / 109,764,608 bytes. The exact
NumPy 2.5.3/threadpoolctl 3.6.0 fixed-one-thread preflight passed; no timed
retained scorecard ran. This is historical source-health evidence, not A4.

### Second hosted A4 failure — `ddac1b4`, 2026-09-26

The [replacement non-publishing run](https://github.com/valerypopoff/ndarx/actions/runs/36235951260)
reached the broader hosted matrix after local A3 passed. The bounded-array
fuzzer found a valid index into a nonempty axis of a zero-element array whose
empty result was rejected because its calculated anchor exceeded the empty
backing buffer. The regression applies to `index_axis`, general basic indexing
and the specialized last-axis path. Node 24 added a synthetic
`module.exports` key to imported CommonJS namespaces, which the supported API
checker incorrectly counted as an ndarx export; this stopped Node 24 and the
full Wasm facade job. The compatibility-matrix freshness job also found that
committed test counts (1,731) lagged the failed run's source inventory (1,953),
although its historical benchmark tables were unaffected. The original failed
job logs are retained locally under ignored `target/a4-ddac1b4-failed-jobs/`.
The additional empty-view regression raises the repaired inventory to 1,954.
These independent failures invalidate A4 for this SHA. A fix in the working
tree does not inherit the `ddac1b4` A3 proof: freeze the repair, repeat A3 on
its exact SHA, and run a new A4 before accepting archives or speed reports.

### First hosted A4 failure — `8ab8eaa`, 2026-09-26

The [non-publishing run](https://github.com/valerypopoff/ndarx/actions/runs/36233525958)
accepted the exact source SHA and passed metadata, Rust feature/tests, Miri,
sanitizer and fixture checks before independent prerequisites failed. The
original GitHub job logs are retained locally under ignored
`target/a4-8ab8eaa-failed-jobs/`; they are diagnostic evidence, not a
candidate bundle. macOS and Windows Node 24 `npm ci` (npm 11) rejected seven
missing optional-platform package entries even though the root lock manifest
declared them. All three fuzz jobs rejected a stale `ndarx-core` version and
dependency list in `fuzz/Cargo.lock`. The RustSec action installed cargo-audit
without its lockfile and resolved `kstring` requiring rustc 1.96 rather than
the repository's pinned 1.95. macOS Node 22 reached the full JS suite, then
found a test fixture under `/var`'s symlink to `/private/var` and a deep-JSON
assertion whose stack-overflow outcome varies by V8 platform. These failures
block the A4 prerequisite graph; do not splice its passing jobs into a new
candidate. The repair adds checked platform lock entries, refreshes the fuzz
lockfile, preinstalls locked cargo-audit for CI and scheduled audits, and makes
the two test expectations portable. It needs a new clean-SHA A3 and new A4.
The npm 11 lock placeholders also initially appeared as duplicate, license-less
SBOM inputs in a local full-suite check; the generator now validates those
entries and inventories each platform package once from the root release
manifest. The first full-suite attempt in the primary checkout could not read
its pre-existing gold `.npy` files because their local ACL grants only a prior
sandbox identity; this is an environment failure, not a product verdict. Use a
fresh owner-readable isolated checkout for the new A3 matrix.

### Most recent complete A3 record — `ddac1b4`, 2026-09-26

The fresh managed checkout at `C:\Users\valer\.codex\worktrees\a3-hosted-repair\ndarx`
remained clean at full SHA `ddac1b4e8b3573c61916f562e5e257145159b129`.
`target/a3-ddac1b4-logs/command-index.csv` binds 51 original successful
commands to timestamps, exits, byte counts and SHA-256. The independent
`10-evidence-audit.json` checked every log, 12 artifact hashes, exact compiled
JavaScript identity, both memory reports and final clean source. The ignored
local handoff archive `target/a3-ddac1b4-evidence.zip` is 111,249 bytes,
SHA-256 `D6F306F84CC9BA67874621ABDDD82C771BE5C10ECF2BC81E59DA6B6D0DC4D25C`.
It is local source-validation evidence, not the hosted release bundle.

| Matrix rows | Exact local outcome |
| --- | --- |
| 1–2: prerequisites/Rust | Fresh npm 10 and npm 11 clean installs, seven-platform lock contract, locked fuzz fetch, Rust/Cargo 1.95.0 formatting/Clippy/feature/core default/no-default/example/allocation checks passed. |
| 3–5: build/product | Fresh native, scalar/SIMD/relaxed-SIMD Wasm and TypeScript identities matched the full SHA. API, adapter, runtime, compatibility, declarations, docs, complete native and forced-scalar-Wasm suites and backend parity passed. |
| 6–7: package/harness | Native and all-flavor Wasm empty-consumer smokes, package layout, comparison/workflow/diagnostic harnesses and docs checks passed. These are not A4 retained release archives. |
| 8: fixture/security | NumPy 2.2.6 fixture regeneration left source clean. Production npm audit reported zero findings; full high-severity audit passed with four moderate development-only Vitest-chain findings. Locked cargo-audit 0.22.2 install and strict RustSec audit passed with only the two reviewed unmaintained IDs ignored. |
| 9–10: memory/identity | Native and forced-Wasm alpha health passed unchanged 256/96 MiB growth limits. Native RSS baseline/peak/after-GC: 91,828,224 / 112,467,968 / 101,986,304 bytes; Wasm: 91,803,648 / 122,507,264 / 113,754,112 bytes. Both reports named the full clean SHA; they are not retained-package speed evidence. |

The exact-source untimed NumPy 2.5.3/threadpoolctl 3.6.0/scipy-openblas
scorecard preflight also passed. A4 run
[36235951260](https://github.com/valerypopoff/ndarx/actions/runs/36235951260)
was queued at the last check. No current timed speed result or accepted hosted
bundle follows from this A3 record.

### Historical complete A3 record — `8ab8eaa`, 2026-09-26

The detached managed checkout at `C:\Users\valer\.codex\worktrees\a3-speed-evidence\ndarx`
remained clean at full SHA `8ab8eaa5ea92ef9fd324725430c2f44ed4733f75`.
`target/a3-8ab8eaa-logs/command-index.csv` binds 48 successful original command
logs to timestamps, exits, sizes and SHA-256 digests. `10-evidence-audit.json`
rechecks all indexed logs, 11 artifact hashes, compiled JavaScript identity,
both memory reports and final clean Git state. The ignored local handoff archive
`target/a3-8ab8eaa-evidence.zip` is 110,527 bytes with SHA-256
`BE407560EDE6A2E5928146FC09E3CB730DE22B088796CB8996BC9C54EAEDA3BC`.
The first npm command's Windows PowerShell stderr wrapper failure and one
inline `node -e` quoting failure are preserved separately; neither was counted
as a passing product command. The corrected commands passed without source edits.

| Matrix rows | Exact local outcome |
| --- | --- |
| 1–2: prerequisites/Rust | Node 22.22.3, npm 10.9.8, Rust/Cargo 1.95.0, wasm-pack 0.13.1, pinned NumPy 2.2.6; fresh `npm ci`, platform contract, format, production/diagnostic Clippy, workspace/feature checks, core default/no-default tests, five examples and allocation integrations passed with a dedicated Cargo target. |
| 3–5: build/product | Fresh native, scalar/SIMD/relaxed-SIMD Wasm and TypeScript builds named the full candidate SHA. API, adapter, runtime, compatibility, declarations, generated reference, docs, full native and forced-scalar-Wasm suites and process parity passed. |
| 6–7: package/harness | Package verification, disposable native/all-three-flavor Wasm consumers, comparison/workflow/diagnostic harnesses and documentation harnesses passed. These local package smokes are not the hosted eight-archive bundle. |
| 8: fixtures/security | NumPy 2.2.6 fixture regeneration left the exact checkout clean. Production npm audit reported zero vulnerabilities. Full high-severity npm audit passed with four moderate development-only Vitest-chain findings; the published fix requires a separately reviewed Vitest 5 major upgrade. Strict RustSec audit passed with only the two previously reviewed unmaintained IDs ignored. |
| 9–10: memory/identity | Native and forced-Wasm memory health passed unchanged limits. Both reports named the full clean SHA, matching native/Wasm binding and JavaScript identities. Native RSS baseline/peak/post-GC: 87,191,552 / 107,798,528 / 97,284,096 bytes; Wasm: 88,002,560 / 119,160,832 / 110,075,904 bytes. These checkout reports are not retained-package performance evidence. |

The same-SHA untimed NumPy 2.5.3/threadpoolctl 3.6.0/scipy-openblas scorecard
preflight passed separately. An eight-second local host sample later measured
28.29–42.81% total CPU, so no current-source timed scorecard or Q1/Q2 packet
was started. A4 run [36233525958](https://github.com/valerypopoff/ndarx/actions/runs/36233525958)
failed its hosted prerequisites. There is no eligible archive/observation
bundle to retain from that attempt; do not substitute local build outputs or
old candidate records.

### Historical complete A3 record — `c247570`, 2026-09-23

The detached `target/a3-c247570` checkout remained clean at full SHA
`c2475708b2276b88823b8c3927b7e233d12c6a64` under its Git owner.
`target/a3-c247570-logs/10-command-index.csv` binds 48 original successful
same-SHA command logs to timestamps, exit codes, sizes and SHA-256 digests.
`10-evidence-audit.json` checks those logs, 11 key artifact hashes, exact
compiled-JavaScript identity, native/Wasm memory reports and final clean state.
The ignored local handoff archive `target/a3-c247570-evidence.zip` is 104,360
bytes, SHA-256 `102CF31F2F841F3150DBE550DFF7CBFD1A25AB0B9B64D7F225E902ED3CAC4563`.
The original evidence and the two excluded wrapper-failure logs remain local;
copy them to operator-approved durable storage before handoff. This is not a
hosted candidate record, retained release archive or publication approval.

| Matrix rows | Exact local outcome |
| --- | --- |
| 1–2: prerequisites/Rust | Node 22.22.3, Rust/Cargo 1.95.0, wasm-pack 0.13.1, locked `npm ci`, platform contract, format/Clippy/workspace/feature checks, core default/no-default suites, five diagnostic examples and allocation integrations pass in the isolated checkout. |
| 3–5: builds/product | Fresh native, scalar/SIMD/relaxed-SIMD Wasm and TypeScript builds name the full candidate SHA. API, adapter, runtime, compatibility, declarations, generated reference, docs and backend parity pass. Native Vitest passes 75 files/4,029 tests; forced scalar Wasm passes 74 files/3,937 tests with 92 expected native-only skips. |
| 6–7: package/harness | Package verification, empty-consumer native/all-three-flavor Wasm smokes and separate comparison, workflow, reference, link and diagnostic harnesses pass. These disposable local smokes are not the hosted root-plus-seven bundle. |
| 8: fixtures/security | NumPy 2.2.6 fixture regeneration leaves source clean. Fresh production npm audit has zero findings; the full high-severity audit exits 0 with four moderate development-only Vitest-chain findings whose available fix requires a separate breaking Vitest 5 review. Fresh strict RustSec audit exits 0 with only the two existing informational unmaintained IDs ignored. |
| 9–10: memory/identity | Native and forced-Wasm memory health pass at unchanged limits. Native baseline/peak/post-GC RSS: 86,032,384 / 106,348,544 / 95,846,400 bytes; Wasm: 86,749,184 / 117,989,376 / 109,006,848 bytes. Both reports bind the clean full SHA and remain ineligible as retained-package performance evidence. The first Python `-c` probe and first memory command failed only through PowerShell argument forwarding before their intended workloads; their original logs are preserved outside the passing index, and corrected independent commands passed. |

This ledger update postdates the frozen source; it does not
rewrite `c247570` or transfer A3 proof to the later source repair. Hosted
detectors/runtime/archive evidence, four retained observations, independent
canaries, current speed timing, publication and seven-day validation remain OPEN.

### Historical A3 record — `b68396b`, 2026-09-23

The detached `target/a3-b68396b` checkout remained clean at full SHA
`b68396b74c15922e4ad2fc7c0ab16637a42c5851` under its Git owner.
`target/a3-b68396b-logs/10-command-index.csv` hashes 48 unique original,
successful same-SHA command logs. `10-evidence-audit.json` independently
rechecks every log hash, 11 key artifact hashes, exact JavaScript identity,
native/Wasm memory health and final clean state. The ignored local handoff
archive `target/a3-b68396b-evidence.zip` is 110,271 bytes, SHA-256
`76FCCE9AC7E2D2ADB499296845C227C600702444CF22DA9B69A7CB2FF3F6E1BD`.
Copy original evidence to operator-approved durable storage before handoff; this
zip is not a hosted candidate record or a retained release archive.

| Matrix rows | Exact local outcome |
| --- | --- |
| 1–2: prerequisites/Rust | Node 22.22.3, Rust/Cargo 1.95.0 and wasm-pack 0.13.1; locked `npm ci`, platform contract, formatting, Clippy, workspace/feature checks, core default/no-default suites, five diagnostic examples and allocation integrations pass. The sandboxed first `npm ci` stalled before creating `node_modules`; an owner-context locked install succeeded. A sandboxed build-identity test was rejected by Git's dubious-ownership guard; the owner-context core suite passed. Both failed/aborted original logs remain outside the passing index. |
| 3–5: builds/product | Fresh native, scalar/SIMD/relaxed-SIMD Wasm and TypeScript builds pass with exact full-SHA JavaScript identity. API, adapter, runtime, compatibility, declarations, generated reference, docs and backend parity pass. Native Vitest passes 74 files/4,026 tests; forced scalar Wasm passes 73 files/3,934 tests with 92 native-only skips. |
| 6–7: package/harness | Package verification, empty-consumer native/all-flavor Wasm smokes and separate comparison, workflow, reference, link and diagnostic harnesses pass. These local smokes do not create the hosted root-plus-seven bundle. |
| 8: fixtures/security | NumPy 2.2.6 fixture regeneration leaves source clean. Fresh online production npm audit finds zero vulnerabilities; the full high-severity audit exits 0 with four moderate dev-only Vitest-chain findings, dispositioned separately from the breaking Vitest 5 upgrade. Fresh strict RustSec audit exits 0 with only the two existing informational unmaintained IDs ignored; no vulnerability is waived. |
| 9–10: memory/identity | Fresh native and forced-Wasm memory health pass at unchanged limits. Native baseline/peak/post-GC RSS: 93,696,000 / 114,028,544 / 103,473,152 bytes; Wasm: 93,835,264 / 124,698,624 / 116,154,368 bytes. Both reports bind the clean full SHA, but correctly remain ineligible as retained-package performance evidence. The final log/artifact audit passes. |

This `b68396b` record does not validate the later release-integrity
changes. The current NumPy 2.5.3 eight-case timed scorecard, Q1/Q2 timing, hosted
detectors/runtime/archive evidence, four retained observations, independent
canaries, publication and seven-day validation remain OPEN. Do not infer any
speed or release approval from local A3 health.

### Historical A3 record — `afbda2d`, 2026-09-23

The detached `target/a3-afbda2d` checkout remained clean at full SHA
`afbda2d9b4be863cc85403823f0e73d8f41a051e` under the checkout owner's Git
identity. `target/a3-afbda2d-logs/10-command-index.csv` records 48 unique original
commands with timestamps, exact SHA, exit code, byte count and SHA-256.
`10-evidence-audit.json` rechecks every entry, the clean checkout, the emitted
JavaScript closure identities, both memory reports and 11 key artifact hashes.
The ignored local handoff archive `target/a3-afbda2d-evidence.zip` is 101,197
bytes, SHA-256 `AA3835A5CDCB88B58714C7806E48F487A13D545AFA81E769D490A2B50B9C7FA4`.
Copy the original evidence to operator-approved durable storage before external
handoff; this local archive is not a hosted candidate record.

| Matrix rows | Exact local outcome |
| --- | --- |
| 1–2: prerequisites/Rust | Node 22.22.3, npm 10.9.8 and Rust/Cargo 1.95.0; clean `npm ci`, platform contract, format, workspace/diagnostic Clippy, all-target and feature checks, core default/no-default suites, five diagnostic examples and allocation integrations pass with a dedicated Cargo target. |
| 3–5: builds/product | Fresh release native, scalar/SIMD/relaxed-SIMD Wasm and TypeScript builds pass with emitted JavaScript identities naming the full SHA. API, adapter, runtime, compatibility, declarations, docs and parity pass. Native Vitest passes 74 files/4,024 tests; forced scalar Wasm passes 73 files/3,932 tests with 92 native-only skips. |
| 6–7: package/harness | Package verification, empty-consumer native and all-flavor Wasm smokes, CJS/ESM/examples/strict TypeScript and separate comparison/workflow/reference/link/diagnostic tests pass. The diagnostic sweep records 546 passes and two expected skips. Local package smokes are not the hosted root-plus-seven bundle. |
| 8: fixtures/security | NumPy 2.2.6 regenerates 742 direct and 336 randomized fixtures without dirtying source. Production npm audit finds zero vulnerabilities; full high-severity audit exits 0 with four moderate development-only Vitest-chain findings, dispositioned separately from a breaking Vitest 5 migration. Fresh RustSec audit exits 0 with only the two already-dispositioned unmaintained IDs ignored; no vulnerability is waived. |
| 9–10: memory/identity | Fresh native and forced-Wasm processes pass allocation rejection and alpha growth limits. Native baseline/peak/post-GC RSS: 98,332,672 / 118,738,944 / 108,240,896 bytes; Wasm: 97,746,944 / 128,573,440 / 120,000,512 bytes. Reports bind the clean full SHA; separate runtime diagnostics identify native and relaxed-SIMD Wasm. Checkout reports correctly remain ineligible as retained-package release evidence. Final 48-log and 11-artifact audit passes. |

Follow-on review on the same detached SHA also passed CI's untimed 90-case
Rust/JavaScript layout-catalog parity check. After `npm run bench:install`, the
comparison, workflow and diagnostic harnesses passed again (63 passes/one skip,
8 passes, and 546 passes/two skips respectively). A direct, untimed correctness
smoke passed both `add-100k` and `preprocess-inline-1k` on the actual pinned
`numpy-ts`, ndarx and TypedArray adapters. These are supplemental review checks,
not entries in the original 48-command audit index or the archived A3 evidence.
The isolated benchmark-only install's online audit reported 8 findings (5 high,
3 critical) through the documented legacy `numjs` tree; the root production
and development audit results above do not claim to cover that separate tree.

Q1/Q2 timing, the current NumPy 2.5.3 scorecard, hosted detectors/runtime/archive
evidence, operator review, two independent canaries and publication remain OPEN.

### Historical A3 clean-source validation record — `6dc2055`, 2026-09-23

The detached `target/a3-6dc2055` checkout remained clean at full SHA
`6dc20553c09c66e5426789218c4761cb625ee300` under the checkout owner's Git
identity. The ignored `target/a3-6dc2055-logs/10-command-index.csv` names 48 unique
original command logs with timestamps, exact SHA, zero exit code, byte count and SHA-256;
`10-evidence-audit.json` rechecks every log hash and name against the ordered matrix.
`10-artifact-inventory.txt` hashes both lockfiles, the Windows native addon, the
JavaScript identity files and all scalar/SIMD/relaxed-SIMD Wasm glue/binary pairs.
The local handoff archive `target/a3-6dc2055-evidence.zip` is 103,361 bytes,
SHA-256 `CD47ED5D5E037C44A34ACE7DF2C13E314696F21EE258FD204C00C2ED77CFFEA3`.
These paths are ignored local evidence, not durable hosted candidate records; copy the
original logs to operator-approved storage before external handoff. A sandboxed Git
probe could not read the gold-fixture directory and falsely displayed deletions, while
owner-context Git saw all 46 fixture directories and a clean checkout. Build identities
were checked only under that owning context and match the exact full SHA.

| Matrix rows | Exact local outcome |
| --- | --- |
| 1–2: prerequisites/Rust | Node 22.22.3, npm 10.9.8, Rust/Cargo 1.95.0 and wasm-pack 0.13.1; exact-lock install, platform contract, formatting, workspace/diagnostic Clippy, all-target/feature checks, 766 default and 763 no-default core unit tests, examples and allocation integrations pass. Dedicated Cargo output stayed outside the candidate checkout. |
| 3–5: builds/product | Release native, scalar/SIMD/relaxed-SIMD Wasm and TypeScript builds pass. Stable/experimental JavaScript closure identities and both runtime tiers name the full SHA. API, adapter, runtime, compatibility, declarations, documentation and process parity pass. Native Vitest passes 74 files/4,021 tests; forced scalar Wasm passes 73 files/3,929 tests with 92 expected native-only skips. |
| 6–7: package/harness | Package verification, empty-consumer native and all-flavor Wasm installations, CJS/ESM/examples/strict TypeScript, comparison/workflow/reference/link harnesses and the diagnostic sweep pass; the latter has 546 passes and two expected skips. Local package smokes do not supply seven hosted native targets. |
| 8: fixtures/security | NumPy 2.2.6 regenerates 742 direct and 336 randomized fixtures without a source diff. Production npm audit finds zero vulnerabilities; full high-severity audit exits 0 with four moderate development-only Vitest-chain advisories requiring separately reviewed major migration. Fresh RustSec audit exits 0, ignoring only the two already-dispositioned unmaintained IDs (`RUSTSEC-2024-0436`, `RUSTSEC-2026-0173`); no vulnerability is waived. |
| 9–10: memory/final identity | Fresh native and forced-Wasm processes pass allocation rejection and 256/96 MiB growth limits. Native baseline/peak/post-GC RSS: 97,099,776 / 117,669,888 / 107,155,456 bytes; Wasm: 97,337,344 / 127,975,424 / 119,017,472 bytes. Reports name the clean full SHA; companion runtime processes report native and relaxed-SIMD Wasm. Checkout-mode claim eligibility remains false as expected; A4 retained-package memory is separate. Final 48-log and 11-artifact audit passes. |

The unchanged A2 reduction, pool and borrowed-output owners remain included for alpha
without a speed claim. Q1/Q2 timing, the current NumPy 2.5.3 scorecard, operator review,
hosted detector/runtime/archive evidence, real canaries and publication remain OPEN.
The later benchmark-report revision repair, shared checkout/index-flag checks and Cargo
provenance-watch additions are not part of this SHA. The separate `afbda2d` record
above validates their committed successor without inheriting this historical run.

Post-freeze review on the mutable main checkout: the checkout-versus-sidecar regression,
retained-provenance suite, both backend-focused suites, core build-identity tests,
documented Rust Clippy/type checks and docs checks pass after the repair. The 73
non-gold native Vitest files pass together (3,948 tests), and all 74 gold tests pass
standalone. The npm-wrapped combined 74-file invocation repeatedly fails only on
`EPERM` opening gold `.npy` fixtures in this primary checkout, including an
owner-context retry. A direct one-worker invocation of the same native Vitest
suite passed all 74 files and 4,024 tests on this mutable checkout, separating
the nested-launch fixture-read failure from a product assertion. Additional
review then hardened Git index-flag detection and shared the physical-checkout
probe across regression and local diagnostic reports. None of these mutable
checkout passes counted as a new A3 matrix. The later `afbda2d` candidate has
its own fresh detached validation record above.

### Historical A3 clean-source validation record — `c641dcf`, 2026-09-23

The detached `target/a3-c641dcf` checkout is clean at full SHA
`c641dcffbebee4750a731890abe424bf6374b7f2`. Its ignored local evidence directory is
`target/a3-c641dcf-logs/`: `10-command-index.csv` lists 45 original command logs and
three supplemental same-SHA checks, with start/end timestamps, SHA-256 and exit codes;
all 48 bind that full source SHA and exit 0. The supplemental checks closed a missing
full no-default core-suite log and recorded native/forced-Wasm runtime flavor separately
from the memory-report processes.
`10-artifact-inventory.txt` lists the exact native, JavaScript-identity, scalar/SIMD/
relaxed-SIMD glue and binary hashes plus lockfile hashes. The two original JSON memory
reports are `09-memory-native.json` and `09-memory-wasm.json`. Keep this directory intact
and copy it to operator-approved durable storage before a hosted handoff. The private local
handoff archive `target/a3-c641dcf-evidence.zip` is 97,436 bytes with SHA-256
`016637f364613218cc0c3009f66ebb12ccc8b9e8147e12fca722605416517d9b`.
Both the directory and archive are ignored by Git and are not hosted candidate records.
The earlier `e5c2af6` attempt's metadata-only
PowerShell transcripts are not substituted for these captured logs.

| Matrix rows | Exact log group and outcome |
| --- | --- |
| 1–2: prerequisites/Rust | `01-*`, `02-*`: Node 22.22.3, npm 10.9.8, rustc/Cargo 1.95.0, wasm-pack 0.13.1, Python 3.14.3, NumPy 2.2.6; exact-lock `npm ci`, platform contract, fmt, production/diagnostic Clippy, workspace/all-target, core default/no-default/faer checks, five examples in both modes and allocation integrations all pass. The default core unit suite reports 766 passes; the supplemental full no-default suite reports 763. A dedicated `target/a3-c641dcf-cargo` output kept this checkout isolated. |
| 3–5: builds/product | `03-*`, `04-*`, `05-*`: fresh release native, scalar Wasm, TypeScript, SIMD and relaxed-SIMD builds pass; API/adapter/runtime/declaration/compatibility/reference/claim/link checks pass. Native Vitest: 74 files/4,020 tests passed. Forced scalar-Wasm: 73 files passed, one skipped; 3,928 tests passed, 92 expected native-only skips. Process parity: 204 direct and 336 randomized NumPy fixtures, eight ownership and five error cases. |
| 6–7: package/harness | `06-*`, `07-*`: 202-file package layout, native and three-flavor Wasm empty-consumer CJS/ESM/examples/TypeScript smokes pass; the Wasm smoke explicitly exercises relaxed-SIMD, SIMD and scalar. Comparison, workflow, link/reference and diagnostic harnesses pass; the diagnostic sweep records 546 passes and two expected skips. |
| 8: freshness/security | `08-*`: regenerating 742 direct and 336 randomized fixtures with NumPy 2.2.6 leaves the checkout clean. Production npm audit finds zero vulnerabilities; full `--audit-level=high` exits 0 with four moderate advisories in the dev-only Vitest mocker/coverage chain. `cargo audit --deny warnings` exits 0 after ignoring only the two previously reviewed unmaintained IDs, `RUSTSEC-2024-0436` and `RUSTSEC-2026-0173`; the newly found `rustls` vulnerability is fixed, not ignored. Do not use `npm audit fix --force`; review Vitest 5 migration separately before broad external contributions. |
| 9–10: memory/identity | `09-*`, `10-*`: fresh checkout-native and forced-Wasm processes both pass allocation-limit rejection (`NDARX_E_VALUE`) and peak/steady growth limits (256/96 MiB). Native baseline/peak/post-GC RSS: 97,382,400 / 117,850,112 / 107,364,352 bytes; Wasm: 97,345,536 / 128,352,256 / 119,500,800 bytes. Both memory reports bind the clean full SHA; companion fresh-process `showRuntime()` diagnostics record native and relaxed-SIMD Wasm respectively, but the memory reports themselves do not record a Wasm flavor. Final Git state is clean; the 2,922,496-byte local Windows native binding and all three Wasm glue/binary pairs are hashed in the inventory. Checkout-mode `claimEligibility.eligible=false` is expected and does not stand in for A4 retained-package memory. |

The A2 reduction guard, quantized pool and borrowed-output metadata dispositions remain
**include for alpha without a speed claim**. Their unchanged owners passed the candidate's
core/default/no-default and memory gates; Q1/Q2 controlled latency decisions and the 100K
placement warning remain OPEN. This historical source-validation handoff is preserved for
review, not release approval. No root-plus-seven hosted archive hashes, workflow run,
manifest digest, current 2.5.3 scorecard, independent application result, registry state
or publication approval has been recorded. The post-freeze CI no-default suite step,
benchmark Git-status guard and Rust/JavaScript build-identity repairs are not part of
`c641dcf`. Its committed successors `6dc2055` and then `afbda2d` each have
their own A3 record above. A later commit cannot inherit an old A3 record merely
because package bytes appear unchanged.

Do not erase, overwrite, or relabel historical local reports. A source change may
invalidate a release candidate, but the preserved Q1 matched packages remain
useful only for their isolated worker-guard comparison; they are not evidence for
the changed checkout.

### Exact-source disposition — complete local A2 review

Follow the [detailed source-review and candidate-validation packet](alpha-candidate-preparation.md).
Its three source reviews define the symbols, refreshed regressions, inclusion decisions,
reopening triggers and later clean-candidate evidence.

These rows inventory live provisional owners, not performance acceptance. The
reviewed Rust owners are unchanged from `940389e8b62430fd7891bb141b4e3b8f59fe3fa9`
through `afbda2d` (verified by exact file diff). The focused review was committed
as `2bcb8f4`; the later clean `afbda2d` core, package and memory evidence is
linked above. Do not copy one historical experiment's outcome onto a later
combined candidate.

| Included alpha owner | Refreshed boundary | Disposition and remaining uncertainty |
| --- | --- | --- |
| Worker-aware reduction guard, `crates/core/src/reduce.rs::should_use_parallel_reduce_all` | Default core check passes the two threshold/worker and dtype/layout/operation tests. It retains contiguous-Float64/eligible-op/threshold guards before checking Rayon worker count. | **INCLUDE FOR ALPHA; Q1 speed decision OPEN.** The historical anomaly stays UNKNOWN and the reserved retry is untouched. Reopen on a numerical/special-value regression, a repeatable Q1 regression under its unchanged protocol, or a canary dispatch issue. |
| Quantized retention policy, `crates/core/src/pool.rs::{normalized_alloc_capacity,BufferPool::take,try_push_into_pool}` | Both feature configurations pass 40 pool tests: 16 KiB quantization, 32 MiB surplus accounting, zeroing, checked allocation, arena merge, TLS teardown and borrowed-cache fallback. | **INCLUDE FOR ALPHA; Q2 speed decision OPEN.** The policy is not a process-RSS ceiling and its latency/RSS trade-off remains unresolved. Preserve TLS/cache safety fixes; reopen on a health failure, lifetime/reentrancy fault, sustained real-task growth or Q2's controlled decision. |
| Borrowed preallocated-output metadata, `crates/core/src/ufunc.rs::binary_ufunc_into` | Default and no-default checks pass 3 borrowed-metadata tests plus 2 allocation and 6 placement/alias tests per mode, covering scalar/empty, layouts, error order, shared reads and guarded storage. | **INCLUDE FOR ALPHA; placement speed decision OPEN.** The no-allocation result is limited to its documented warmed Float64 case, and the 100K placement warning remains open. Reopen on alias/output corruption, a bounds/error-order failure or controlled regression. |

The historical A1.4/A2 packet rechecked the scorecard harness (64 tests, one platform-specific skip), its
three-install retained-runner integration (44 tests), public/harness typechecks, documentation
claims/links, the reduction guard, 40 pool tests in each feature configuration, and the
borrowed-output unit/allocation/placement checks in each configuration. It did not run a full
candidate build matrix, real timings, memory collection, hosted jobs or consumer canaries;
the separate `afbda2d` A3 record above supplies historical exact-source local build
and memory rows, while real timings, hosted jobs and consumer canaries remain OPEN.

## Candidate record template

Create one filled entry per hosted candidate in the approved durable evidence
location. Values marked `UNASSIGNED` are intentionally not assumptions.

| Field | Required value |
| --- | --- |
| Candidate source SHA | `UNASSIGNED` full immutable Git SHA |
| Scope revision | Delivery-plan revision and explicit supported contract version |
| Release rehearsal | Workflow URL, run ID, attempt, reviewer, exact toolchain/image inputs |
| Archive identity | Root plus seven native archive names, sizes and SHA-256; root manifest digest |
| Observation identity | `alpha-observations-v1` manifest digest and four original reports |
| Lifetime | Creation time, expiry time, and retained-artifact URL/reference |
| Local validation | Full command/log references, not a summarized pass count alone |
| Issues and limitations | Severity, owner, disposition, and any reviewer-approved non-blocking limitation |
| Application matrix | Profile and task IDs, fixture and oracle hashes, declared budgets, OS/CPU/libc/Node, install and worker identities, measured errors, costs and recovery, original log hashes |
| Blind AI evaluation | Both briefs, versions and budgets, session isolation and attempts, submission and hidden grader hashes, outcomes and interventions |
| A5 approval | Matrix and grading artifact references, report digest, verified candidate tuple, reviewer and timestamp, validation logs before approval and publication |
| Operations | Daily public-install, integrity, workload and incident receipts, clean-window dates and resets, upgrades and recovery, M7 coverage across releases |
| Optional field reports | Voluntary feedback, reproducible failures and disposition, kept distinct from automated evidence |
| Release decision | Publish/no-publish/defer, approver, timestamp, SHA, tag, run/attempt, and manifest digest |

The final candidate entry must preserve original identities even when a later
candidate supersedes it. Never splice archives, observations or application results
between candidates.

## Readiness checklist

- [x] The repository owner, admin access and active release workflow are recorded. Campaign spending and dispatch require separate approval.
- [x] The T/B/F cases, references, budgets and negative controls are frozen and rehearsed locally.
- [x] Windows 11 x64 and Linux, complementary Node majors, native and bounded fallback, and both isolated blind environments are prepared.
- [x] Local [P4.5 negative tests](developer-preview.md#p45-promotion-rehearsal) cover incomplete or mismatched evidence and the protected workflow wiring. The hosted decision remains open.
- [ ] The repository/package ownership, visibility, protected-reviewer and credential prerequisites are directly checked.
- [x] A2 records the exact included-source dispositions and explicit limitations; no focused blocking product defect was reproduced. A3 still owns clean-candidate health validation.
- [x] The `c641dcf` source SHA has a complete historical local validation and same-SHA audit index, now superseded by a reproduced provenance defect; it is not a releasable A3 exit.
- [x] The hardened `6dc2055` source has a complete historical A3 matrix and clean-source evidence index.
- [x] The post-`6dc2055` provenance repair is committed as `afbda2d` and passes its own complete A3 matrix; exact logs and artifacts are indexed above.
- [x] The release-pack/Git-probe hardening committed as `b68396b` passed its own complete clean-SHA A3 matrix; that record applies only to that historical source.
- [x] The release-integrity hardening at `c247570` passes its own complete clean-SHA A3 matrix; its original logs and artifacts are indexed above.
- [x] The later package/publication snapshot repair and retained-workflow diagnostic changes are committed at `8ab8eaa` and pass their own complete clean-SHA A3 matrix.
- [x] The hosted-prerequisite repair is committed at `ddac1b4`, passed its own 51-command clean-SHA A3 matrix, and its authorized non-publishing A4 run `36235951260` attempt 1 was dispatched. Hosted failures make that A3 historical for release purposes.
- [x] The empty-index repair is committed at `09e696e`, passed its own 51-command clean-SHA A3 matrix, and its authorized non-publishing A4 run `36237563777` attempt 1 was dispatched. Hosted failures make that A3 historical for release purposes.
- [x] The empty-copy repair is committed at `01a3a61`, passed its own 51-command clean-SHA A3 matrix and 12-artifact audit, and its non-publishing A4 run `36256516775` attempt 1 was dispatched. Downstream hosted failures make that A3 historical for release purposes.
- [x] The user/operator authorized the exact-SHA non-publishing A4 rehearsal; `36233525958`, `36235951260` and `36237563777` were dispatched and found independent blockers. None is accepted.
- [x] The [successor at `5026f5a`](#a3-successor-5026f5a) passed local A3. Its [A4 attempt](#a4-run-49105615890) failed fixture freshness.
- [x] The [fixture repair](#a3-successor-21b10aa) passed clean A3 and hosted regeneration. Its [A4 attempt](#a4-run-49109134731) failed both Ubuntu native suites.
- [x] The [worker repair](#a3-successor-521469b) passed A3 and both hosted Ubuntu suites. [Release #10](#a4-run-49113249557) failed during Linux packaging.
- [x] The [Docker repair](#a3-successor-d7d8929) passed clean A3 and all hosted builds. [Release #11](#a4-run-49119329329) stopped during comparison and ARM64 checks.
- [x] Local ARM64 musl telemetry and both full comparison schedules passed on the retained archives with revised tests and runner.
- [x] [Clean A3](#a3-successor-c3ed81b) and [Release #30](#a4-run-49722861977) passed on `c3ed81b`. Its hosted archive bundle and four observations validated together.
- [x] The [recovery](#a3-successor-bc3f008) and [assisted publisher](#a3-successor-e518d17) successors each passed clean A3.
- [x] Verified the independent A4 bundles and four observations for [#31](#a4-run-49745626665) and the preferred publisher [#32](#a4-run-49750877257).
- [x] The complete A5 matrix and both blind tasks passed on #32. The [decision and sealed report digest](#a5-decision-for-release-32) apply only until record expiry.
- [ ] Promotion, registry verification, incident ownership and seven monitored days pass. Track M7 separately for every release.

Unknown access, unavailable required environments and expired bundles
block their respective gates. External testers are optional.

Separate optional performance readiness (not additional A3 gates):

- [ ] Q1/Q2 has a named quiet window and a fresh host/Python preflight; the September 9 check is historical, and the existing retry budget is unchanged.
- [x] A1.4's independent retained-install regression and negative identity tests pass; the resulting diagnostic verdict is schema 2 and has no timed scorecard result.
- [x] The separate NumPy 2.5.3/threadpoolctl 3.6.0 profile passes through explicit `--python-bin`; no eight-case timing or verdict has been collected.
- [ ] Three independent clean retained-package reports produce a stable scorecard with per-case pass/below-floor/inconclusive outcomes. A4's four canonical observations cannot be replaced by it.

## Evidence handling rules

- Keep raw logs and archives in approved durable storage; place only sanitized
  references and conclusions here.
- Do not put credentials, private datasets, absolute native-loader paths, or
  personal contact information in a repository issue or document.
- Candidate reports must distinguish explicit native archive installation from
  root-only optional-dependency selection. The temporary-registry rehearsal
  proves the latter before publication.
- A severity-0/1 problem, wrong numerical output, crash, promised-target install
  failure, declaration break, backend divergence, unbounded memory growth, or
  unacceptable workload latency against a declared limit requires correction
  and a fresh run of the matching checks.

See [`alpha-delivery-plan.md`](alpha-delivery-plan.md) for the packet sequence,
[`alpha-release-checklist.md`](alpha-release-checklist.md) for candidate gates,
and the [application protocol](implementation/08-application-acceptance.md)
for A5 and M7. The [feedback guide](alpha-canary-guide.md) is optional.
