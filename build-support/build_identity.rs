use std::path::{Path, PathBuf};
use std::process::Command;

const FULL_GIT_SHA_LENGTH: usize = 40;

// Watch the source-controlled worktree surface, not the repository root.
// `target/`, generated distributions, and dependency directories are all
// below the root; watching that directory makes every native build invalidate
// itself as it writes its output. These paths cover every checked-in source
// location and the package/release controls that participate in a Git clean
// status. Directory watches also notice a newly created non-ignored file
// within one of those source locations.
const PROVENANCE_INPUTS: &[&str] = &[
    ".cargo",
    ".claude",
    ".github",
    "benchmarks",
    "build-support",
    "crates",
    "docs",
    "examples",
    "fuzz",
    "js",
    "npm",
    "scripts",
    "spikes",
    "src",
    "tests",
    ".gitattributes",
    ".gitignore",
    "AGENTS.md",
    "build.rs",
    "Cargo.lock",
    "Cargo.toml",
    "CHANGELOG.md",
    "changes.md",
    "CLAUDE.md",
    "CONTRIBUTING.md",
    "index.d.ts",
    "index.js",
    "LICENSE",
    "package-lock.json",
    "package.json",
    "plan.md",
    "plan-history.md",
    "PRODUCT.md",
    "README.md",
    "requirements-fixtures-ci.txt",
    "requirements-fixtures.txt",
    "ROADMAP.md",
    "rust-toolchain.toml",
    "rustfmt.toml",
    "SECURITY.md",
    "tsconfig.json",
    "vitest.config.ts",
];

fn git_output(workspace_root: &Path, args: &[&str]) -> Option<String> {
    let mut command = Command::new("git");
    command.args(args).current_dir(workspace_root);
    // Build identity belongs to this source tree, not a Git directory or worktree
    // selected by the invoking shell. Windows environment names are case-insensitive.
    for (name, _) in std::env::vars_os() {
        if name.to_string_lossy().to_ascii_uppercase().starts_with("GIT_") {
            command.env_remove(name);
        }
    }
    command.env("GIT_OPTIONAL_LOCKS", "0");
    let output = command.output().ok()?;
    if !output.status.success() {
        return None;
    }
    String::from_utf8(output.stdout)
        .ok()
        .map(|value| value.trim().to_owned())
}

fn git_path(workspace_root: &Path, name: &str) -> Option<PathBuf> {
    let value = git_output(workspace_root, &["rev-parse", "--git-path", name])?;
    let path = PathBuf::from(value);
    Some(if path.is_absolute() {
        path
    } else {
        workspace_root.join(path)
    })
}

fn emit_rerun_if_present(path: PathBuf) {
    if path.exists() {
        println!("cargo:rerun-if-changed={}", path.display());
    }
}

fn watch_provenance_inputs(workspace_root: &Path) {
    for input in PROVENANCE_INPUTS {
        let path = workspace_root.join(input);
        if path.exists() {
            println!("cargo:rerun-if-changed={}", path.display());
        }
    }
    // Source paths cover ordinary edits. These focused Git paths additionally
    // refresh identity for staging, commit, and checkout transitions—including
    // linked worktrees—without watching the output-bearing repository root.
    emit_rerun_if_present(workspace_root.join(".git"));
    for name in ["HEAD", "index", "packed-refs"] {
        if let Some(path) = git_path(workspace_root, name) {
            emit_rerun_if_present(path);
        }
    }
    if let Some(head_ref) = git_output(workspace_root, &["symbolic-ref", "-q", "HEAD"]) {
        if let Some(path) = git_path(workspace_root, &head_ref) {
            emit_rerun_if_present(path);
        }
    }
}

fn is_full_git_sha(value: &str) -> bool {
    value.len() == FULL_GIT_SHA_LENGTH && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn git_index_flags_are_safe(output: &str) -> bool {
    // Git status does not report tracked edits marked assume-unchanged or
    // skip-worktree. Do not grant a clean build identity to such an index.
    output.split('\0').filter(|entry| !entry.is_empty()).all(|entry| {
        let bytes = entry.as_bytes();
        bytes.len() > 1
            && bytes[1] == b' '
            && bytes[0].is_ascii_uppercase()
            && bytes[0] != b'S'
    })
}

pub fn clean_git_identity(workspace_root: &Path) -> Option<String> {
    let top_level = git_output(workspace_root, &["rev-parse", "--show-toplevel"])?;
    if workspace_root.canonicalize().ok()? != Path::new(&top_level).canonicalize().ok()? {
        return None;
    }
    let revision = git_output(workspace_root, &["rev-parse", "--verify", "HEAD"])?;
    if !is_full_git_sha(&revision) {
        return None;
    }
    if !git_index_flags_are_safe(&git_output(workspace_root, &["ls-files", "-v", "-z"])?) {
        return None;
    }
    let status = git_output(
        workspace_root,
        &["status", "--porcelain=v1", "--untracked-files=all"],
    )?;
    if !status.is_empty() {
        return None;
    }
    Some(revision.to_ascii_lowercase())
}

/// Emit the only build identity contract consumed by native and Wasm bindings.
///
/// A value exists only for a clean Git worktree and is deliberately blank for
/// dirty, source-export, or otherwise unverifiable builds. Consumers convert a
/// blank value to `null`; no branch, timestamp, environment override, or
/// abbreviated revision is ever used as a substitute. Its explicit source
/// watches intentionally exclude build outputs such as `target/`, so Cargo
/// observes provenance-relevant changes without invalidating each build on its
/// own output.
pub fn emit_clean_build_identity(workspace_root: &Path) {
    watch_provenance_inputs(workspace_root);
    let identity = clean_git_identity(workspace_root).unwrap_or_default();
    println!("cargo:rustc-env=NDARX_BUILD_IDENTITY={identity}");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn watches_every_tracked_top_level_entry() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        if !root.join(".git").exists() {
            return; // Source exports have no checkout identity to watch.
        }
        let tracked = git_output(&root, &["ls-files", "-z"]).expect("list tracked files");
        for path in tracked.split('\0').filter(|path| !path.is_empty()) {
            let top_level = path.split('/').next().unwrap_or_default();
            assert!(
                PROVENANCE_INPUTS.contains(&top_level),
                "tracked top-level entry is not watched: {top_level}"
            );
        }
    }
}
