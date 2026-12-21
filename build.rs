extern crate napi_build;

mod build_identity {
    include!("build-support/build_identity.rs");
}

fn main() {
    let workspace_root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    build_identity::emit_clean_build_identity(workspace_root);
    // A worker can exit before its first array. Keep teardown callbacks
    // mapped across glibc's last dlclose, even on the load-only path.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("linux")
        && std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("gnu")
    {
        println!("cargo:rustc-link-arg-cdylib=-Wl,-z,nodelete");
    }
    napi_build::setup();
}
