# Local A5 rehearsal and npm readiness, 15 December 2026

**A5 collection and replay passed locally. Public promotion is blocked.**
The [frozen source](https://github.com/valerypopoff/ndarx/commit/c3ed81bac79964d6941518e9d681672f25f6274e)
and the [scheduled A4 campaign](qualification-campaign.md) are unchanged.
A4 can still establish hosted platform results. Resolve the publisher issue
before committing to promotion of these bytes. A changed publisher in a
successor changes the qualified source. Repeat clean A3, A4 and official A5
on that successor instead of attaching a patch to an existing release.

## What ran

The rehearsal used a separate detached Windows checkout and an offline
Debian 12 x64 container with glibc 2.36. The root and Windows archives
matched the [A3 receipt](alpha-candidate-evidence.md#a3-successor-c3ed81b).
The Linux x64 GNU binding rebuilt from the clean bundle matched A3 byte for
byte. The Linux tarball was packed locally. Both root-only installs selected
relaxed SIMD naturally. All five installed suites ran without skips.

| Host and Node | Install | Smoke and consumer checks | Application cases | Ordinary controls | Total |
| --- | --- | ---: | ---: | ---: | ---: |
| Windows build 26300, 22.22.3 | native | 10 | 5 | 14 | 29 |
| Windows build 26300, 22.22.3 | root only | 10 | 5 | 0 | 15 |
| Windows build 26300, 24.15.0 | native | 10 | 0 | 16 | 26 |
| Debian, 24.22.3 | native | 10 | 5 | 0 | 15 |
| Debian, 24.22.3 | root only | 10 | 5 | 0 | 15 |

- The four application installs passed 34,944 numerical comparisons each
  across telemetry, batch preprocessing and financial statistics. Float32
  and Float64 were both exercised for the first two tasks.
- The 30 Windows controls peaked at 805.46 MiB in the Node 24 Float64 batch.
  Maximum warm growth was 46.38 MiB in Node 22's reversed Float32 export.
  These are the A5 1 GiB and 128 MiB limits. The separate native composition
  limits remain 768 MiB and 128 MiB.
- Two **scripted fixtures** exercised installation, fresh reinstallation,
  plain and instrumented execution, ownership and worker recovery. Native
  passed 459 comparisons and Wasm passed 175. Both rejected four invalid
  jobs. Synthetic access records exercised the relay parser. No model was
  evaluated. The fixtures cannot establish blind usability.
- The same 4,325,041 bytes replayed from isolated Git object stores on
  both hosts, with identical summaries. Both rejected 11 mutations covering
  missing groups and rows, revision, lock, answers, access, decision, run
  attempt, unresolved severity, expiry and digest. Six stock application
  evidence tests and 90 release and packaging tests passed.

## Evidence boundary and setup findings

Only the local process substituted a test candidate for the A4 loader.
The fixture used repository `fixture/LOCAL-ONLY`, run and attempt zero,
three real local archives, five unavailable archive placeholders and
synthetic observation metadata. The seal exercised the normal review schema
with a test decision. There is no approval for release. The unmodified
loader rejected the missing A4 candidate record. No test data belongs in
the approved evidence branch, Actions variables or registry.

The final plan was collected afresh after setup failures. Earlier partial
groups contributed no rows. For the [real run](application-evidence.md):

1. Use the entire archived build identity sidecar. A digest across all
   compiled files failed the checkout comparison. The stable runtime
   closure has 15 files here, while the archive has 46 compiled JS files.
2. Use a named Debian account. Check that `env -u HOME node -p
   'require("node:os").homedir()'` works. A numeric UID without a passwd
   entry failed npm startup after the blind relay sanitized its environment.
3. Preserve the original inbox. Keep the normalized access log outside
   the session folder. Adding JSON there after grading changed the snapshot
   and verification correctly rejected it.
4. Verify all file hashes before transfer. Docker could not copy directly
   from the temporary mount. A tar stream from inside the container
   preserved the original bytes. Keep independent sessions and genuine
   access logs for the real evaluation.

Private evidence lives under `target/a5-local-c3ed81b/`. The successful
plan is in `round3/`. The private archive `private-local-fixture.zip`
contains 868 reverified files, including the earlier attempts, test drivers,
registry probes and logs. SHA-256
`d0db3b027c9dcf1298a44c9cb970df4c2f8a0b489b76cc9bf1d1af4dbabdb135`.

## Successor verification

[Successor bc3f008](alpha-candidate-evidence.md#a3-successor-bc3f008)
reads package metadata without resolving a default tag. Both Node majors
passed 106 focused tests each. Loopback registry checks covered first
publication, partial platform uploads, tag recovery and a subsequent alpha.
The original failure below still applies to #30. Keep public promotion
blocked until the successor passes hosted A4, fresh A5 and protected
publication review. The live repository had no environments at the
post-push check. No reviewer policy, bootstrap credential or approval
record was provisioned.

## Publication blocker

The [publisher](../scripts/publish-release.mjs) calls
`npm view <name> dist-tags --json` before checking individual tarball
integrity. A loopback registry simulator in an offline container served
GET requests to the pinned, integrity-checked npm 11.15.0 CLI. No publish
or tag operations were invoked.

| Registry state | Unqualified lookup | Exact existing version lookup |
| --- | --- | --- |
| Absent name | E404 | E404 |
| Only `next` points at alpha.1 | Success, empty stdout | JSON with `next` |
| Version exists but no tags remain | Success, empty stdout | Empty JSON object |
| Both `latest` and `next` exist | JSON with both tags | JSON with both tags |

The CLI defaults to a version selected by `latest`. The frozen publisher's
actual parsing block threw on the two empty responses. This can strand a
partial bootstrap before integrity checks or tag repair, and can block a
later alpha even when the earlier upload succeeded. A first attempt with
all names absent does not hit this particular error. The temporary registry
rehearsal seeds a synthetic `latest` first, so its normal path misses this
case. Separately, all nine ordered publication states passed policy checks,
nine wrong sessions and 72 invalid partial states were rejected.

**Repair on a successor.** Read package-level registry metadata without
requiring any version tag. Reuse the authenticated-origin and error checks
appropriate to the public registry. Distinguish an absent name from a
missing version. Never treat blank output as absence or create `latest`
to make the lookup work. A version-specific lookup alone misses conflicts
when the candidate version does not exist. Exercise next-only, missing tag,
unrelated version, integrity conflict, newer tag, malformed response and
registry outage with the pinned CLI. Rehearse interruption after each
platform package and verify recovery before root publication. Include a
first-ever publication path without a seeded baseline.

## Publication readiness

**Later setup on 15 December.** The [protected environment and tag rules](releasing.md#first-alpha-publication-protection)
supersede the earlier absence below. Readback confirmed an empty environment,
no repository secrets or variables, no release tag, no promotion runs and
eight npm 404 responses. The local check of the successor workflow and
readback rejected 17 altered configurations and the older main workflow.
No hosted deployment or credential was used. Private receipt
`target/publication-setup-bc3f008/verified.json`, SHA-256
`6703c0cc8043ed886aedf89f2f9b494ed7f3fe4112858b4212dfe3da94f17ae4`.

**Earlier read-only snapshot at 20:11 Tbilisi time.** Recheck before a real operation.

- All eight public npm name lookups returned HTTP 404. This reserves
  nothing. The version checks passed for `0.1.0-alpha.1` and `next`.
  The three inspected archives had matching repository and license
  fields. Five other platform tarballs still require A4.
- GitHub's promotion workflow was active, but `main` at `5d1616b` lacked
  the candidate's `application_sha256` input and A5 verification steps.
  Selecting the tag as an input does not choose the workflow revision.
  Verify the [dispatch ref](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)
  and restrict protected deployments to reviewed refs. The alpha tag was
  absent. No repository rulesets or main branch protection were visible.
- The `npm-publication` environment returned 404. Create and verify its
  reviewer and ref protections before any promotion. GitHub can
  [automatically create an unprotected environment](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments).
  For a sole maintainer, requiring a different approver would deadlock
  [deployment approval](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments).
  Decide the reviewer policy explicitly and test it without credentials.
- The repository had no matching A5, bootstrap or provenance variable
  and no repository bootstrap secret. Keep credentials out of repository
  scope. Only after real acceptance set the reviewed blob, public provenance
  and approved bootstrap state. Use an environment-only, short-lived
  credential. No npm account, 2FA or token entitlement was verified.
- Confirm that the checklist's eight-name restriction is achievable for
  uncreated unscoped names. [npm token settings](https://docs.npmjs.com/creating-and-viewing-access-tokens/)
  describe a package selector and an all-packages option. Do not silently
  broaden access. Resolve any mismatch before granting write authority.
- [npm trust](https://docs.npmjs.com/cli/v11/commands/npm-trust/) requires
  existing packages, write authority and account-level 2FA. After bootstrap,
  verify all eight publisher mappings, revoke the token, remove bootstrap
  state and require [OIDC](https://docs.npmjs.com/trusted-publishers/) for
  subsequent alphas. Keep protected approval, exact registry installs,
  withdrawal and recovery validation, and the seven-day observation window
  outstanding. No real registry write or rollback was attempted.
