//! Windows may unload a worker-only addon while process-global Rust pool
//! threads still execute its code. Keep that code mapped for process lifetime;
//! array/environment ownership and ordinary finalization remain unchanged.

#[cfg(windows)]
pub(crate) fn retain_native_module() -> napi::Result<()> {
    use std::ffi::c_void;
    use std::sync::OnceLock;

    #[link(name = "kernel32")]
    extern "system" {
        fn GetModuleHandleExW(flags: u32, address: *const u16, module: *mut *mut c_void) -> i32;
    }

    static RETAINED: OnceLock<Result<(), String>> = OnceLock::new();
    RETAINED
        .get_or_init(|| {
            let mut module = std::ptr::null_mut();
            // FROM_ADDRESS means Windows uses this pointer only to locate the
            // containing module, never as a UTF-16 string. PIN keeps its code
            // valid for global Rayon workers and their TLS callbacks. This is
            // called from a normal N-API invocation, not from DllMain/ctor.
            let succeeded = unsafe {
                GetModuleHandleExW(
                    0x00000001 | 0x00000004,
                    retain_native_module as *const () as *const u16,
                    &mut module,
                )
            };
            if succeeded == 0 {
                Err(format!(
                    "cannot retain native module for worker safety: {}",
                    std::io::Error::last_os_error()
                ))
            } else {
                Ok(())
            }
        })
        .as_ref()
        .copied()
        .map_err(|message| napi::Error::from_reason(message.clone()))
}

#[cfg(not(windows))]
pub(crate) fn retain_native_module() -> napi::Result<()> {
    Ok(())
}
