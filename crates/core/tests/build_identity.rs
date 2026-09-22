#[allow(dead_code)]
mod build_identity {
    include!("../../../build-support/build_identity.rs");
}

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

fn temporary_directory(name: &str) -> PathBuf {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("clock is after Unix epoch")
        .as_nanos();
    let path = std::env::temp_dir().join(format!("ndarx-{name}-{}-{nonce}", std::process::id()));
    fs::create_dir_all(&path).expect("create temporary directory");
    path
}

fn git(root: &Path, args: &[&str]) -> String {
    let output = Command::new("git")
        .args(args)
        .current_dir(root)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .unwrap_or_else(|error| panic!("run git {}: {error}", args.join(" ")));
    assert!(
        output.status.success(),
        "git {} failed: {}",
        args.join(" "),
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8(output.stdout)
        .expect("git output is UTF-8")
        .trim()
        .to_owned()
}

fn clean_repository() -> PathBuf {
    let root = temporary_directory("build-identity");
    fs::write(root.join("tracked.txt"), "initial\n").expect("write tracked input");
    git(&root, &["init", "--quiet"]);
    git(&root, &["config", "user.email", "tests@example.invalid"]);
    git(&root, &["config", "user.name", "ndarx test"]);
    git(&root, &["add", "."]);
    git(&root, &["commit", "--quiet", "-m", "initial"]);
    root
}

#[test]
fn clean_identity_tracks_dirty_detached_and_ref_states_without_stale_reuse() {
    let root = clean_repository();
    let initial = git(&root, &["rev-parse", "HEAD"]);
    assert_eq!(
        build_identity::clean_git_identity(&root).as_deref(),
        Some(initial.as_str())
    );
    // An unchanged second observation is intentionally stable; it must not
    // invent freshness from a timestamp or a process-local cache.
    assert_eq!(
        build_identity::clean_git_identity(&root).as_deref(),
        Some(initial.as_str())
    );

    fs::write(root.join("untracked.txt"), "dirty\n").expect("write untracked input");
    assert_eq!(build_identity::clean_git_identity(&root), None);
    fs::remove_file(root.join("untracked.txt")).expect("remove untracked input");
    assert_eq!(
        build_identity::clean_git_identity(&root).as_deref(),
        Some(initial.as_str())
    );

    git(&root, &["checkout", "--quiet", "--detach"]);
    assert_eq!(
        build_identity::clean_git_identity(&root).as_deref(),
        Some(initial.as_str())
    );
    fs::write(root.join("tracked.txt"), "second\n").expect("update tracked input");
    git(&root, &["add", "tracked.txt"]);
    assert_eq!(
        build_identity::clean_git_identity(&root),
        None,
        "staged index changes are dirty"
    );
    git(&root, &["commit", "--quiet", "-m", "second"]);
    let second = git(&root, &["rev-parse", "HEAD"]);
    assert_ne!(second, initial);
    assert_eq!(
        build_identity::clean_git_identity(&root).as_deref(),
        Some(second.as_str())
    );

    fs::remove_dir_all(&root).expect("remove temporary repository");
}

#[test]
fn clean_identity_rejects_index_flags_that_hide_tracked_edits() {
    let root = clean_repository();
    let revision = git(&root, &["rev-parse", "HEAD"]);
    for (set, clear) in [
        ("--assume-unchanged", "--no-assume-unchanged"),
        ("--skip-worktree", "--no-skip-worktree"),
    ] {
        git(&root, &["update-index", set, "tracked.txt"]);
        assert_eq!(
            build_identity::clean_git_identity(&root),
            None,
            "hidden-index flags cannot prove a clean source even before an edit"
        );
        fs::write(root.join("tracked.txt"), "hidden edit\n").expect("write hidden edit");
        assert_eq!(git(&root, &["status", "--porcelain=v1"]), "");
        assert_eq!(build_identity::clean_git_identity(&root), None);
        git(&root, &["update-index", clear, "tracked.txt"]);
        fs::write(root.join("tracked.txt"), "initial\n").expect("restore tracked input");
        assert_eq!(
            build_identity::clean_git_identity(&root).as_deref(),
            Some(revision.as_str())
        );
    }
    fs::remove_dir_all(&root).expect("remove temporary repository");
}

#[test]
fn clean_identity_handles_linked_worktrees_and_source_exports() {
    let root = clean_repository();
    let linked = temporary_directory("build-identity-worktree");
    fs::remove_dir(&linked).expect("make linked-worktree path available");
    git(
        &root,
        &[
            "worktree",
            "add",
            "--quiet",
            "--detach",
            linked.to_str().expect("UTF-8 worktree path"),
            "HEAD",
        ],
    );
    let revision = git(&root, &["rev-parse", "HEAD"]);
    assert!(
        linked.join(".git").is_file(),
        "linked worktrees use a .git file"
    );
    assert_eq!(
        build_identity::clean_git_identity(&linked).as_deref(),
        Some(revision.as_str())
    );

    let export = temporary_directory("build-identity-export");
    assert_eq!(build_identity::clean_git_identity(&export), None);

    git(
        &root,
        &[
            "worktree",
            "remove",
            "--force",
            linked.to_str().expect("UTF-8 worktree path"),
        ],
    );
    fs::remove_dir_all(&root).expect("remove temporary repository");
    fs::remove_dir_all(&export).expect("remove source export directory");
}

#[test]
fn clean_identity_rejects_redirected_git_and_nested_roots() {
    let root = clean_repository();
    let decoy = clean_repository();
    fs::write(decoy.join("different.txt"), "decoy\n").expect("write decoy input");
    git(&decoy, &["add", "different.txt"]);
    git(&decoy, &["commit", "--quiet", "-m", "decoy"]);

    let nested = root.join("nested");
    fs::create_dir(&nested).expect("create nested source");
    fs::write(nested.join("tracked.txt"), "nested\n").expect("write nested input");
    git(&root, &["add", "nested/tracked.txt"]);
    git(&root, &["commit", "--quiet", "-m", "nested"]);
    let revision = git(&root, &["rev-parse", "HEAD"]);
    assert_ne!(revision, git(&decoy, &["rev-parse", "HEAD"]));
    assert_eq!(build_identity::clean_git_identity(&nested), None);

    let probe = |expected: &str| {
        let output = Command::new(std::env::current_exe().expect("test executable"))
            .args(["--exact", "redirected_git_identity_probe"])
            .env("NDARX_BUILD_IDENTITY_ROOT", &root)
            .env("NDARX_BUILD_IDENTITY_EXPECTED", expected)
            .env("GIT_DIR", decoy.join(".git"))
            .env("GIT_WORK_TREE", &decoy)
            .output()
            .expect("run redirected Git probe");
        assert!(
            output.status.success(),
            "redirected Git probe failed: {}",
            String::from_utf8_lossy(&output.stdout)
        );
    };
    probe(&revision);
    fs::write(root.join("untracked.txt"), "dirty\n").expect("write dirty input");
    probe("");

    fs::remove_dir_all(&root).expect("remove source repository");
    fs::remove_dir_all(&decoy).expect("remove decoy repository");
}

#[test]
fn redirected_git_identity_probe() {
    let Ok(root) = std::env::var("NDARX_BUILD_IDENTITY_ROOT") else {
        return;
    };
    let expected = std::env::var("NDARX_BUILD_IDENTITY_EXPECTED").expect("expected identity");
    let observed = build_identity::clean_git_identity(Path::new(&root));
    assert_eq!(
        observed.as_deref(),
        (!expected.is_empty()).then_some(expected.as_str())
    );
}
