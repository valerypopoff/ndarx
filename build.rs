extern crate napi_build;

mod build_identity {
    include!("build-support/build_identity.rs");
}

fn main() {
    let workspace_root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    build_identity::emit_clean_build_identity(workspace_root);
    napi_build::setup();
}
