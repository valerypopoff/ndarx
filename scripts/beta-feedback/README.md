# Try ndarx in an existing Node project

This is the unpublished 0.1.0-beta.1 evaluation kit. Use a disposable copy
of a project you already maintain, with synthetic or non-sensitive data.
Choose one calculation you understand. Examples include cleaning a sensor
batch, fitting a forecast or filtering a signal. Keep the current implementation
as a reference. Decide what result, error tolerance and runtime would be
acceptable before trying ndarx.

## Set up

Use npm and Node 22, 24 or 26 on a [supported host](https://github.com/valerypopoff/ndarx/blob/690956664f38c9fe81a90d8aee1d7a212d612041/docs/runtime-support.md).
Compare the ZIP SHA-256 to the sender's digest before extracting. On Windows
use `Get-FileHash ndarx-beta.zip -Algorithm SHA256`. On macOS use
`shasum -a 256 ndarx-beta.zip`. On Linux use `sha256sum ndarx-beta.zip`.
Stop on any mismatch. Only run trusted code.

Extract into a folder named `ndarx-beta` beside the project copy.
Start with two sibling folders like these.

    work/
      ndarx-beta/
        feedback.mjs
        archives/
      project-copy/
        package.json

Use an npm project with its own root lockfile and local node_modules.
Avoid workspaces, shared dependency folders and existing ndarx installs.
Run your project's usual setup and baseline tests first. From the project
copy, run the following command.

    node ../ndarx-beta/feedback.mjs verify native

It checks all eight package hashes and prints an install command for your host.
Review and run that command in the same directory. npm can download ordinary
dependencies. The command changes this copy's lockfile and may omit other
optional packages. If that disrupts the project, record the failure.
Do not use these local paths in a production lockfile.

    node ../ndarx-beta/feedback.mjs check native

Expect JSON ending with a mean of 20. The check verifies npm lock integrity,
local resolution, build identity and backend. For a bounded Wasm trial start
in a separate clean copy and replace native with wasm in both commands.
Leave NDARX_FORCE_WASM unset. Large repeated jobs need native.

## Try the real task

Port one step using the [supported API](https://github.com/valerypopoff/ndarx/blob/690956664f38c9fe81a90d8aee1d7a212d612041/docs/api-reference.md).
Import from `ndarx`. Compare the output with your existing implementation
using the same inputs. Rerun the relevant project tests. Try a malformed
input followed by another valid one. If timing matters, compare complete
operations including data conversion after warmup.

Fill out FEEDBACK.md even if you stopped early. The checker sends nothing.
Share only the reviewed answers through the agreed channel. Discard the
project copy and extracted kit afterward. Keep the original project intact.
