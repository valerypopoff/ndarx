# First npm publication and emergency response

**Hold publication.** Operational review on 15 December 2026 for ndarx
0.1.0-alpha.1, candidate `bc3f008`. The earlier `c3ed81b` can supply
platform diagnostics only. No evidence transfers between SHAs.
This runbook grants no permission to publish, provision credentials, change
tags, approve a deployment or withdraw a release.

**16 December decision.** The CLI can request the exact names. Registry
authorization remains unproven. Keep A6 blocked on the frozen implementation.
The [assisted successor](alpha-candidate-evidence.md#a3-successor-e518d17)
now implements the design below. Use its [pinned operating instructions](https://github.com/valerypopoff/ndarx/blob/e518d17a59c4d12cacbce0db7851f6a282c7cff0/docs/assisted-bootstrap.md)
for that revision. [Qualification and approval](development.md#release-progress)
remain open. The older candidate procedures below apply only to their
original source.

## CLI investigation

npm documents a repeatable [packages option](https://docs.npmjs.com/cli/v11/commands/npm-token/)
but gives no guarantee for names that have never existed. The
[11.15.0](https://github.com/npm/cli/blob/v11.15.0/lib/commands/token.js)
and [12.2.3](https://github.com/npm/cli/blob/v12.2.3/lib/commands/token.js)
clients pass the requested names to the registry. Neither checks ownership
or offers a non-mutating server validation step in the creation command.

Both official distributions were checked against their registry SHA-512
metadata. Each ran four times with dummy credentials, isolated configuration
and a loopback HTTP server returning 403 for every request. Each invocation
made one POST to `/-/npm/v1/tokens`. No npm token was issued.

| Local input | 11.15.0 | 12.2.3 |
| --- | --- | --- |
| Eight repeated package options, direct write | Eight exact names | Eight exact names |
| Same with `--dry-run` | Still POSTed | Still POSTed |
| All packages control | All flag, no list | All flag, no list |
| Eight names with stage-only permission | Permission field omitted | Stage-only field present |

The exact requests included no all-package, scope or organization grant.
An omitted permission is unsafe to interpret. **Never probe the live
creation endpoint with dry-run.** A real attempt could issue a credential.
The local refusal was deliberate and says nothing about registry acceptance.
The browser's empty selector also cannot prove server refusal. No documented
read-only entitlement test was found. A future support inquiry should ask
whether repeated package names can cover currently unregistered unscoped
names, how to verify the effective grant, and what happens on partial creation.
No inquiry has been sent.

Private evidence in `target/npm-scope-20261216/offline-checks.zip` contains
both probes, version integrity records, request summaries and unsigned test
subjects. SHA-256 `64ad88fcc18b72a9c8ff659b53d18d5aca23cb71a22eb8d2d15e08fe82c0592a`.
Run the probes in their original local folder with the extracted CLIs and
the retained A3 fixture paths. They use no live credentials.

A separate read-only control used the [public Vite 8.4.4 attestation](https://registry.npmjs.org/-/npm/v1/attestations/vite@8.4.4)
and integrity-checked package tarball as inert data. Each npm version's
bundled provenance verifier accepted the original, rejected a one-bit
signature change during timestamp verification and accepted the original
again. See `positive.mjs` and `provenance-checks.txt` beside the ZIP.
This tests local cryptographic verification of an already published package.
It cannot establish server acceptance for first use on ndarx.

## Maintainer-assisted first release

**Design only.** Preserve `npm install ndarx@next`, the seven unscoped
optional dependencies and the original root-last order. Avoid a granular
bootstrap token entirely. npm supports [interactive publication with 2FA](https://docs.npmjs.com/requiring-2fa-for-package-publishing-and-settings-modification/)
and [a supplied provenance bundle](https://docs.npmjs.com/cli/v12/commands/npm-publish/#provenance-file).
These capabilities need joint qualification. A maintainer session may have
rights beyond these names. A local allowlist cannot restrict the registry
account. This shifts enforcement to reviewed code and the human operator.
If registry-enforced name isolation is mandatory, keep this option blocked.
Never silently widen a token or publish placeholders.

1. **Approve the design before changing authority.** Keep both frozen
   rehearsals independent. Build the new path on a separate successor.
   Make the existing alpha.1 unattended publisher unreachable on that path,
   including retries. Update release policy, promotion workflow, contract
   tests and checklist together. Requalify A3, A4 and A5 on the successor.
   Leave alpha.2 onward OIDC-only.
2. **Bind the handoff to protected approval.** Before any write, validate
   the full retained tuple described below, clean tag target, all archives
   and application evidence. In the exact-tag protected job revalidate
   after approval. Produce a signed, expiring handoff with source, tag,
   workflow identity, run and attempt, approved evidence hashes, session ID,
   approval time, expiry, exact names in order, SHA-256, SHA-512 and
   provenance bundle digests. Bind each signature to the actual producer
   and immutable build evidence. Do not claim the handoff job built the
   archives. No npm login, bootstrap secret or CI write token in this job.
   Do not send statements to public transparency services during rehearsal.
3. **Prove provenance before relying on this design.** Require one valid
   npm-compatible signed bundle per retained tarball. Bind the subject to
   `pkg:npm/NAME@0.1.0-alpha.1` and the raw tarball SHA-512 in hex.
   Verify issuer, source repository, exact workflow and ref, source commit,
   build identity, signature, log inclusion and digest independently.
   A generic GitHub artifact attestation does not establish compatibility.
   Both clients agreed on subject identity for the retained A3 Windows
   binding and root. Their bundled verifiers rejected empty, multiple,
   wrong-name and wrong-digest subjects in 16 negative tests. Those local
   previews are not release inputs. Valid signed bundles for all eight,
   registry acceptance and public verification remain unproven. If the
   approved producer cannot supply compatible provenance, halt. Never
   drop provenance or switch to private mode.
4. **Separate the operator from candidate code.** Use an independently
   reviewed, pinned helper on a clean maintainer machine, outside the
   repository. Read the verified handoff as data. Before login reject
   extra files, unsafe paths, symlinks, duplicate names, altered archives,
   unexpected publish configuration, extra registry hosts and expired
   evidence. Never execute code from the handoff. Stage private immutable
   copies. Use fresh npm home, cache and configuration, fixed public registry,
   no inherited credentials, plugins or lifecycle scripts. Confirm current
   approval and exclusive session ownership. The maintainer authenticates
   interactively and handles all 2FA prompts. Never relay session material
   to GitHub or record it in logs.
5. **Perform one reviewed operation at a time.** Inspect all eight names
   before the first write. Require fresh start or a separately approved
   resume. For each absent binding, recheck the exact approved version,
   digest, expiry, current registry state and approval immediately before
   handing its retained tarball to the pinned CLI with public access,
   `next`, scripts disabled and the matching `--provenance-file`.
   Never combine it with automatic provenance. Disable automatic write
   retries. Verify each anonymous registry download, ownership, tags and
   attestations before continuing. Recheck all seven before the root.
   Stop on uncertainty and follow the interruption table. Close the session
   and invalidate temporary credentials on success, failure or abandonment.
6. **Finish in protected automation.** Require an independently verified
   registry snapshot bound to the same handoff. Consume a completed session
   only once. Run the entire post-publication matrix, then create the GitHub
   prerelease. Configure all eight trusted publishers and observe expiry.
   Keep the seven daily checks. Preserve the operator receipt without secrets.
   The same approval boundary must cover emergency withdrawal, with distinct
   explicit approval and a separate exact-version operation list.

**Acceptance before implementation can replace the current gate.** Test
a real positive signature offline, wrong signer, stale approval, replay,
cross-run substitution, cancellation, wrong owner, tampered archives,
unavailable provenance, missing platform, unexpected tag and all interruption
boundaries. Rehearse both withdrawal and forward fix on a disposable registry.
Verify npm support for detached producer provenance on first publication.
A live write needs separate authorization. A CLI flag, local mock or
successful A4 alone never closes this gate.

## Time-sensitive gates

- npm [plans to remove direct publication with 2FA-bypass tokens](https://github.blog/changelog/2026-07-08-npm-install-time-security-and-gat-bypass2fa-deprecation/)
  around January 2027. This is a target, not a guaranteed grace period.
  Recheck before start and resume. If direct publication is unavailable,
  stop. Do not rush a launch to beat the transition. A staged successor
  would need a qualified CLI, explicit human 2FA approval, separate
  platform and root stages, checks for pending versions on interruption
  and verification after each approval. Confirm eligibility for new names
  and provenance before adopting it. Never interpret a pending stage as a
  failed upload or as a public package.
- [Unvalidated trust configurations expire after 48 hours](https://github.blog/changelog/2026-10-02-unvalidated-npm-trusted-publishing-configurations-now-expire/).
  Listing a mapping does not validate it. Record creation, status and expiry
  for each binding and root. The bootstrap token upload predates the mappings.
  Expect unused mappings to expire during seven days of observation. Before
  the next approved OIDC publication, recreate expired mappings interactively
  and check all eight again. Confirm validation after successful trusted
  publication for each. Never publish a dummy version or keep a fallback
  token to satisfy this clock.

## Account decision

**16 December 2026. Hold first publication.** The signed-in maintainer's
npm account showed 2FA enabled for authorization and publishing. Email
verification and recovery access were not independently confirmed. The
granular token form offered nine unfiltered choices. In both direct and
stage-only modes, the ndarx prefix and all eight exact names below returned
zero matches. The form was canceled without creating a token. No account
settings changed.

The web selector cannot currently express the required eight-name grant
on this account. Do not substitute all-package access. This observation
does not establish how the registry handles future names submitted via
the CLI. Before commissioning another publisher, ask npm support whether
an exact list of new unscoped names can be authorized before creation.
Require evidence of the effective scope before granting CI any credential.
Keep the A4 rehearsals independent of this A6 blocker.

On 15 December, anonymous npm ping returned 200. Authenticated CLI identity returned 401
with npm 10.9.8 on Node 22.22.3. That session cannot establish the owner,
email verification, account 2FA or publish rights. A 401 does not prove
that the account is missing or that 2FA is disabled. Do not use the local
CLI as the release publisher.

1. The maintainer signs in directly on [npm](https://www.npmjs.com/login)
   and confirms the intended owner, verified email, active account-level
   2FA with a working factor and secure recovery access. Do not put
   passwords, codes, tokens, recovery keys or raw profile output in evidence.
2. If CLI access is required, use a fresh interactive login in a private
   temporary npm user configuration outside the repo. Leave existing
   credentials untouched. Run these read-only checks in that same session.
   Compare identity with the intended owner and confirm 2FA is enabled,
   not pending. Record only pass/fail and time. End the temporary session.
   Login success alone does not establish package write rights.

   ```sh
   npm whoami --registry=https://registry.npmjs.org/
   npm profile get tfa --registry=https://registry.npmjs.org/
   ```

3. Inspect the granular token package selector without generating a token.
   Confirm the seven bindings and root can be selected individually and
   no other package or organization is included. npm documents a
   [package selector](https://docs.npmjs.com/creating-and-viewing-access-tokens/)
   and a [CLI package list](https://docs.npmjs.com/cli/v11/commands/npm-token/).
   Neither demonstrates that the registry accepts eight uncreated unscoped
   names. A 404 neither reserves a name nor guarantees naming policy approval.
   A scope grant cannot cover these unscoped names.
4. For unattended direct publishing, npm requires a write-capable granular
   credential with [2FA bypass](https://docs.npmjs.com/requiring-2fa-for-package-publishing-and-settings-modification/).
   Keep account 2FA on. Only after separate approval, use the shortest
   practical lifetime, no organization rights, the exact eight names and
   environment-only storage. Record scope and expiry without the value.
   Do not use a desktop session token in CI.
5. **If exact scoping cannot be demonstrated, stop the token route.** Clarify support
   for uncreated names with npm. Do not choose all packages, publish
   placeholders or transfer names to work around this. A dedicated scope would change
   the unscoped import contract and is excluded. A dedicated publisher account with
   all-package access would still have broader authority and fails current
   policy. [Staged publishing](https://docs.npmjs.com/staged-publishing/)
   changes approval semantics and does not establish exact name authorization.
   It is not implemented by this candidate.

[Trusted publisher setup](https://docs.npmjs.com/cli/v11/commands/npm-trust/)
requires existing packages, an interactive authorized maintainer and 2FA.
A bypass token cannot configure trust. OIDC alone cannot bootstrap these names.

## Release decision

The next checklist describes the frozen token workflow and its existing
gates. It remains blocked. In the proposed interactive design the signed
handoff replaces token provisioning and the operator session is closed
before post-publication verification.

Use the [protection checklist](releasing.md#first-alpha-publication-protection)
and [application evidence](application-evidence.md) before any write.

- Require a successful A4, accepted A5, unexpired retained evidence, verified
  package bytes, explicit promotion approval and a tested protected response
  path. Record the repository, commit, workflow run ID and attempt, expiry,
  manifest SHA-256, application SHA-256 and approved blob. Verify all eight
  archive SHA-256 and SHA-512 values. Never rebuild a replacement.
- Require the reviewed tag target before separately authorizing its creation.
  Dispatch from the exact tag `v0.1.0-alpha.1` with that same tag input.
  Neither main nor a rehearsal branch is acceptable. Verify the caller,
  workflow bytes, five inputs, environment gate and lack of concurrent
  writers. Test approval without credentials before relying on it.
- Take an anonymous snapshot immediately before approval. Read the full
  package document via GET at `https://registry.npmjs.org/<name>`.
  Record HTTP status, versions, dist-tags, deprecation and integrity. Reject
  redirects, ambiguous 404s, malformed documents, timeouts, access errors
  and unpublished tombstones. Do not infer absence from blank npm output.
- Fresh bootstrap requires eight confirmed absences and session `start`.
  Only the protected publisher may write. It uses public provenance,
  `--ignore-scripts` and `next`. Keep `latest` absent. Use this order:

  1. `ndarx-darwin-arm64`
  2. `ndarx-darwin-x64`
  3. `ndarx-linux-arm64-gnu`
  4. `ndarx-linux-arm64-musl`
  5. `ndarx-linux-x64-gnu`
  6. `ndarx-linux-x64-musl`
  7. `ndarx-win32-x64-msvc`
  8. `ndarx`

- After publication verify anonymous tarball bytes, all seven exact optional
  dependencies, public attestations, signatures, new-project installs,
  runtime selection, Node 22 and 24 native and forced Wasm reports. Verify
  the GitHub prerelease and its checksums only after the matrix passes.
  Follow the [trust handoff](releasing.md#publication-and-recovery) for all
  eight packages immediately. Verify each mapping, remove the environment
  secret and session variable and revoke the token at npm. Never extend
  its lifetime to wait for trust. Revoke immediately on compromise or
  abandonment. Record revocation and start seven daily install checks.

## Interrupted bootstrap

Freeze further writes. Record who is responding, UTC time, last attempted
operation, affected names, logs, run links, version and digests. Stop other
writers and reconcile fresh public metadata with retained bytes. A failed
client request can have committed. Never replay an ambiguous write.
Require matching ownership and archive integrity for every existing package.
Recheck evidence expiry, credentials and approvals before any recovery.

| Observation | Decision |
| --- | --- |
| No accepted writes and all names confirmed absent after reconciliation | A new approved start is possible. Never use resume with zero present. |
| Some platform versions match, root absent, others confirmed absent | Approve resume of the identical candidate. Skip correct entries, restore missing next on matching versions, publish only missing entries, root last. |
| All bytes match, only root next missing | Review why it is missing. Resume only for an interrupted publication, never for an intentional withdrawal. |
| All eight match with correct tags | Verify without republishing. Separate a downstream install, provenance or GitHub failure from missing registry bytes. |
| Root discoverable with broken dependencies, unexpected owner, other versions or tags, mismatched integrity, deprecation, expired evidence or unresolved failure | Stop automation. Investigate and contain as needed. Do not authorize routine resume. |

The planner is not an incident classifier. An absent tag can be intentional.
If the first bootstrap cannot complete, some names may not exist. The next
alpha requires OIDC and cannot create missing packages. Escalate for a new,
reviewed recovery design rather than silently using a token for alpha.2.

## Emergency withdrawal

1. Freeze promotion, preserve the reviewed tuple, take a fresh snapshot and
   classify integrity risk, credential exposure, bad code or transient outage.
   For suspected compromise revoke at npm immediately, remove the environment
   secret, suspend affected trusted publishing and investigate access history.
   Removing a GitHub secret alone does not revoke a credential.
2. For confirmed broken bytes, obtain incident-specific approval. Re-read
   each package immediately before mutation. Remove `next` from root first,
   then affected platforms, only where it still targets the incident version.
   Skip absent tags and names. Stop if ownership or a tag changed. Never
   touch `latest`, downgrade a newer release or move the protected Git tag.
3. Deprecate only confirmed affected exact versions, including bindings.
   Give a short warning and a verified workaround or issue link. Confirm each
   change anonymously. Removing a tag does not protect pinned consumers.
   [Version reuse is forbidden](https://docs.npmjs.com/policies/unpublish/).
   Do not unpublish as routine recovery.
4. Mark any existing GitHub prerelease WITHDRAWN, retain artifacts and
   checksums and prepare an advisory for separate approval. Record impact,
   installation guidance, containment time and evidence for every name.
5. Require a new version across all eight packages and repeat qualification.
   Before relying on a holding tag, implement and test that path in a separate
   candidate. Verify the exact fix while isolated, then expose platforms
   before root and recheck next installs. Keep the original incident open
   until public state, trust and revocation are independently checked.

**Operational gap.** The temporary registry exercises removal and deprecation.
The frozen promotion workflow does not implement protected withdrawal and
publishes directly to next. Its verifier expects next. It cannot implement
a verify-before-retag repair unchanged. Require a separately reviewed and
rehearsed protected incident path before A6. Later OIDC tag operations
also need [separate permission and supported npm](https://docs.npmjs.com/trusted-publishers/#managing-dist-tags-with-trusted-publishing).
Neither a successful local simulation nor a GitHub environment is an emergency executor.

## Local evidence

Private local folder `target/bootstrap-readiness-bc3f008/`. Do not publish
this folder or treat it as official A4 or A5 evidence. The offline simulation
used the exact planner and release policy from the successor. It checked
all 6,561 combinations of absent, matching and missing-next records, rejected
6,561 wrong sessions and 48 invalid inputs. Its synthetic cases include
out-of-order states that require human escalation. No production writes were
tested. The independent inspector passed 22 checks using synthetic data.
Anonymous metadata returned eight 404s on 15 December 2026.

From the repository root, the local helper performs public GET requests only.
Without a manifest it stops on any existing name. With the approved manifest
digest it checks local archive hashes and compares the derived SHA-512 values
to registry metadata. Use only a previously verified release directory.
This does not download remote archives, establish ownership or grant approval.
Treat any error as a stop. Keep separately timestamped snapshots.

```sh
node target/bootstrap-readiness-bc3f008/inspect.mjs
node target/bootstrap-readiness-bc3f008/inspect.mjs release-packages APPROVED_MANIFEST_SHA256
```
