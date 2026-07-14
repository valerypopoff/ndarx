# Versioning and deprecation policy

ndarx follows Semantic Versioning for supported entry points, with stricter guarantees added as the prerelease matures.

## Experimental entry point

`ndarx/experimental` has no compatibility guarantee before `1.0.0`. An experimental export may change or be removed in any release. Changes that affect migration should still appear in the changelog, but no deprecation window is required.

## Alpha line

`0.1.0-alpha.N` validates the supported root contract. Breaking root changes are allowed when correctness or evidence requires them, but each change must:

1. update the machine-readable public and compatibility contracts;
2. include a changelog migration note;
3. update executable examples and declarations; and
4. avoid silently reusing the old signature with different semantics.

Alpha releases use npm dist-tag `next`. They never move `latest`.

## Beta line

`0.1.0-beta.N` freezes the intended `v0.1` root API, dtype rules, error codes, interchange formats, and platform policy. After the first beta, a breaking change requires a correctness or security justification, a migration note, and explicit release approval.

When a non-urgent beta API removal is necessary, mark it deprecated in declarations and documentation for at least one beta release before removal. A dangerous false protocol, security defect, memory-unsafety path, or silent wrong result may be removed immediately and must be called out prominently.

## Release candidate and stable

`0.1.0-rc.N` permits no planned contract changes. Only release-blocking corrections and evidence updates are accepted. `0.1.0` can move npm dist-tag `latest` only through its separate version-specific approval gate.

Patch releases preserve supported behavior. Minor releases may add backward-compatible supported behavior. Before `1.0.0`, any unavoidable breaking stable change still requires a migration note and explicit approval rather than relying on the major version being zero.
