# Local-registry Mac package validation

This isolated branch tests ndarx 0.1.0-beta.1 from source revision 98e155de038467042e622eec94e54812ebf5a9b6. These are unsigned test packages. No npm publication is configured.

The workflow checks Intel and ARM64 macOS 15 on Node 22, 24 and 26. It verifies SHA256SUMS, runs npm 11.19.1 against a read-only loopback registry containing all eight packages, checks clean installs and restores, and exercises native and Wasm computation including scalar, SIMD and relaxed SIMD. It also checks upgrades, rollback, damage and missing-binary recovery. The CLI and three public dependencies are included for offline replay. Run `sh run-mac.sh` from this directory with the selected Node version on macOS 15.
