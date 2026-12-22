# Security policy

## Supported versions

No public ndarx version is supported yet. The first planned release is
an evaluation beta. See the [beta support scope](docs/beta.md#supported-scope)
for covered runtimes and limitations. Include the exact source revision
when reporting a problem in a local build.

## Reporting a vulnerability

Use GitHub's private security-advisory reporting for this repository. Do not open a public issue for suspected memory unsafety, arbitrary code execution, malicious package contents, credential exposure, or release-authority compromise.

Include the exact ndarx version or candidate commit, sanitized `showRuntime()` output, affected backend/platform, reproduction, impact, and whether the issue is already public. Never include npm tokens, workflow secrets, private registry credentials, or unredacted local paths.

The initial operational target is acknowledgement within three business days and an initial severity assessment within seven business days. These are best-effort targets for a pre-1.0, sole-maintainer project, not contractual response guarantees.
