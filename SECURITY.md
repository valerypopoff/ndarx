# Security policy

## Supported versions

ndarx has no supported production release yet. The current `0.0.1` source checkout is pre-alpha, and no version should be treated as receiving a stable security-support commitment.

Security reports are still valuable, especially for Rust memory safety, hostile shapes or allocation sizes, JavaScript/native/Wasm boundary validation, package-loading behavior, archive or file parsing, and dependency or release-chain risks.

## Report a vulnerability privately

Do not open a public issue for a suspected vulnerability and do not include exploit details in a public discussion.

1. Prefer GitHub private vulnerability reporting if the repository's **Security** tab offers **Report a vulnerability**: [open a private advisory report](https://github.com/valerypopoff/ndarx/security/advisories/new).
2. If GitHub does not offer that private form for this repository, contact the maintainer using the email currently declared in `package.json`: `valerypopoff@gmail.com`. Use a subject such as `ndarx private security report` and avoid sending secrets unrelated to reproduction.

The email is taken from package metadata; it is not a separately staffed security inbox. If the repository ownership or package metadata changes, prefer the private reporting route shown by the current repository.

Include, when possible:

- the affected commit, version, backend, operating system, Node version, and Rust toolchain;
- the smallest reproducible input or package layout;
- expected and observed behavior;
- impact and whether untrusted input is required;
- crash output or sanitizer/Miri evidence with secrets removed; and
- any suggested mitigation or disclosure constraint.

Please allow the maintainer to investigate privately before public disclosure. No response or remediation deadline is promised during pre-alpha; reporters should call out any time-sensitive disclosure constraint in the initial report.

## Safe research

Keep testing to systems and data you own or are authorized to use. Do not publish real credentials, tokens, private package contents, or third-party data. A minimal local reproducer is preferable to testing against another user's service.
