# First publication of ndarx

**Local successor only. Publication is closed.** Qualify this exact source through
clean A3, retained A4 and separately approved [A5](application-evidence.md).
Earlier candidates and their scheduled rehearsals cannot qualify this change.
Do not dispatch promotion as a test. Signing creates public transparency records.
Actual npm acceptance of the detached predicate and interactive first writes
remains unverified. Stop on rejection. Never drop provenance to get around it.

## Authority and provenance

Keep the unscoped family of seven native packages and `ndarx` at
`0.1.0-alpha.1` under `next`. The protected job verifies retained bytes and
issues a signed handoff. It receives no npm credential. A maintainer controls
an interactive npm session on a trusted machine. That login can have wider
account rights. The helper limits its own writes and cannot constrain someone
using the account directly. Never put the login, session files, OTP or recovery
codes in GitHub, chat, transcripts or release evidence.

The [signer and verifier](../tools/assisted-bootstrap/handoff.mjs) use the
pinned Sigstore 5.0.3 independently of the operator CLI. Each DSSE statement
binds one npm package URL and SHA-512 to the original rehearsal, source,
manifest and application evidence. The SLSA v1 build type describes verification
of retained artifacts. The promotion job did not compile them. A separate
signature binds the exact index, eight tarball and provenance hashes, approval,
operator challenge and deadline. Require GitHub's issuer, this repository,
workflow, exact tag and commit, certificate transparency and transparency log
verification. The helper checks all 18 files before login and passes a
[detached provenance file](https://docs.npmjs.com/cli/v12/commands/npm-publish/#provenance-file)
with each unchanged archive.

## Local preparation without publication

Use a clean independently reviewed checkout of the exact candidate on a private
workstation, Node 24.15.0, a trusted clock and a clean terminal environment.
Do not run code downloaded from the handoff. From the root run

```sh
cd tools/assisted-bootstrap
npm ci --ignore-scripts --no-audit --no-fund
node --test bootstrap.test.mjs
npm audit
cd ../..
```

The tests use synthetic signatures and registry responses. They cannot certify
the hosted issuer or registry. Before a separately authorized release, confirm
account ownership, verified email, account 2FA, recovery access and sole control
of the workstation. The helper checks the npm username only. Check every name
using the full public registry documents. A missing default tag proves nothing.

## Release CLI and dependency review

Both publication paths use a local adaptation of npm 12.2.3. Do not install it
globally or use it for general package management. Use a clean host npm for
dependency installation, without publication credentials. From the repository
root, after the checks above, run

```sh
cd tools/assisted-bootstrap/cli
npm ci --ignore-scripts --no-audit --no-fund
npm audit --audit-level=low
npm audit signatures
node install.mjs
node --test cli.test.mjs
cd ../../..
```

Run these checks on Node 22.22.3 and 24.15.0 for the successor A3. Record the
SHA, versions, lock digests, audit and test results. Start each installation
with `npm ci`. The assembler refuses to merge into an existing CLI. Stop on a
failure. Do not fall back to global npm, force a dependency downgrade, or add
a vulnerability exception.

The 2026-12-16 review of stock npm found 13 affected packages including two
high severity entries. The direct advisories were in tar 7.5.22, glob 13.0.6
and minimatch 10.2.5. The remaining ten were dependency chains. Those versions
come inside the npm distribution. The [assembler](../tools/assisted-bootstrap/cli/install.mjs)
verifies its original SHA-512 before parsing, extracts only CLI code, metadata
and license, and excludes the entire bundled dependency tree. It omits
the unused `npm init` command and its `init-package-json` dependency to
keep [the promzard advisory](https://github.com/advisories/GHSA-fc4x-77cm-c82f)
out of the maintainer CLI. The assembler checks all other dependencies
against the pinned upstream manifest. Keep both lock audits enabled. The separate
[lock](../tools/assisted-bootstrap/cli/package-lock.json) supplies the runtime,
including tar 8.1.9, glob 15.0.5 and minimatch 11.0.13. The protected signing
job uses its own Sigstore lock and never installs this release CLI.

Tar 8 removed the writable streams used by npm and pacote. The assembler adapts
the publication input and file listing. The [archive reader](../tools/assisted-bootstrap/cli/retained.mjs)
accepts only retained family alpha tarballs under `next` with scripts disabled.
It checks the approved SHA-256 again in the child and supplies the same buffer
for inspection and upload. The upstream login, OTP, OIDC, detached provenance,
tag and registry transport code stays in place. This is a custom release tool.
The zero-finding dependency audits cover the locked libraries. They cannot
certify the CLI source, local changes, host npm or live service behavior.

For an upgrade, review direct npm advisories separately, verify the registry
signature over `npm@<version>:<integrity>`, review the upstream command diff,
refresh the source pin and dependencies together, and repeat both runtime
checks. Revalidate a real retained archive and the detached provenance request
with transport disabled before proposing a new release. Never reuse the
original A3 for a changed revision.

## Protected release procedure

1. Only when ready for a live session, run `node tools/assisted-bootstrap/operator.mjs prepare`.
   Keep the random nonce private in `~/.ndarx-bootstrap`. Give only its printed
   SHA-256 to the approver. Use a new challenge for each dispatch. This local
   one-use check depends on keeping the nonce private and uncopied.
2. Protect `v0.1.0-alpha.1` at the exact revision and restrict `npm-publication`
   to that tag with required review and no bypass. Confirm the workflow exists
   on the default branch. Make the approved A5 blob reachable in the checkout
   and set `NDARX_APPROVED_A5_BLOB` at repository level before dispatch.
   In the protected environment set `NDARX_PROVENANCE_MODE=public`,
   `NDARX_NPM_OWNER` to the reviewed npm username, `NDARX_BOOTSTRAP_SESSION`
   to `start` or `resume`, and `NDARX_ASSISTED_APPROVAL` to these exact values
   joined by slashes, with no spaces or placeholders remaining

   ```text
   revision/candidate_run_id/candidate_run_attempt/manifest_sha256/application_sha256/session/operator_sha256
   ```

3. Dispatch `publish-candidate.yml` from that tag with the same tag, rehearsal
   run ID and attempt, both digests and `operator_sha256`. Review all values,
   source, A5 blob, account and recovery state before approving. Use a new run,
   never a rerun. The protected job replays the gates, signs and uploads
   `assisted-<promotion-run>-1` for one day. The authorization ends after at
   most 20 minutes, earlier on candidate expiry or loss of active run status.
4. Extract only those files into a new private directory. Independently read
   the handoff SHA-256 from the approved job log and full source SHA from the
   protected tag. Do not take them from the download. Run

   ```sh
   node tools/assisted-bootstrap/operator.mjs inspect <directory> <handoff-sha256> <source-sha>
   ```

   Compare every printed approval field, expiry, package digest and action
   with the reviewed record. Check the promotion run ID and attempt. Stop on
   drift. Inspection performs public reads and requires no npm login.
5. **Live writes require separate authorization.** Only then repeat that command
   with `execute` in place of `inspect`. Confirm the session and digest.
   Open each fresh npm login or verification link manually in a trusted browser.
   Keep links and codes private. The operator sets `npm_config_browser=false`
   on every platform so npm prints the link and polls for completion without
   prompting for Enter or launching a shell. This avoids the Windows opener's
   dependency on `ComSpec` in the isolated environment. Leave the terminal
   open and confirm each displayed package action separately.
   The helper uses isolated npm configuration, disables scripts and fetch retries,
   checks the live run, verifies each public result and rechecks all platforms
   before the root. Do not run a second operator. Keep the job active.
6. Retain the non-secret `~/.ndarx-bootstrap/<promotion-run>-1/receipt.json`
   on success. Check logout even if the job fails. The job verifies public bytes
   and provenance, then requires the existing [installed checks](releasing.md#post-publication-verification)
   and prerelease gates. A receipt alone cannot promote the release.

## Interruption and containment

- Stop after a timeout, cancellation, failed read-back or unexpected prompt.
  A request already sent can succeed after cancellation. Reconcile public state
  before another approval. On a crash or uncertain logout revoke the temporary
  session via npm, secure residual temporary files and review account activity.
- Clear the protected approval after the run. Start again with a fresh challenge,
  review and dispatch. Use `start` only for eight confirmed absent names. Use
  `resume` for one or more existing packages with identical source, run, attempt,
  owner, evidence, version, bytes and signed provenance. The prior promotion ID
  may differ. Skip exact matches. Repair only a missing `next` after confirming
  no intentional withdrawal. A fully matching set needs no new package writes.
- Stop on conflicts, partial platforms behind an existing root, unexpected tags,
  ownership changes, deprecation, missing proofs or expiry. Never overwrite,
  automatically retry, unpublish or move `latest`. For intentional containment
  follow the [release runbook](releasing.md) under separate authority.
- Close the session, clear assisted variables and configure and list trusted
  publishing for all eight packages. Verify [dist-tag permission](https://docs.npmjs.com/trusted-publishers/#managing-dist-tags-with-trusted-publishing)
  separately before relying on OIDC tag recovery. Recheck trust before alpha.2.
  All subsequent releases require OIDC. Keep the seven-day observation gate.
