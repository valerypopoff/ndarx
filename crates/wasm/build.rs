mod build_identity {
    include!("../../build-support/build_identity.rs");
}

fn main() {
    let manifest_directory = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    let workspace_root = manifest_directory
        .parent()
        .and_then(std::path::Path::parent);
    let Some(workspace_root) = workspace_root else {
        // A relocated crate cannot prove the source root, so it must compile
        // without an identity rather than panicking or guessing one.
        println!("cargo:rustc-env=NDARX_BUILD_IDENTITY=");
        return;
    };
    build_identity::emit_clean_build_identity(workspace_root);
}
