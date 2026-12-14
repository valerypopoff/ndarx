//! Bounded allocation trace for a single diagnostic child. Never print addresses.
use std::cell::RefCell;

#[derive(Clone, Copy)]
struct Event {
    phase: &'static str,
    pointer: usize,
    bytes: usize,
    resident: u64,
}

const EMPTY: Event = Event {
    phase: "",
    pointer: 0,
    bytes: 0,
    resident: 0,
};
thread_local! {
    static LOG: RefCell<([Event; 512], usize)> = const { RefCell::new(([EMPTY; 512], 0)) };
}

#[cfg(target_os = "macos")]
#[allow(deprecated)]
fn rss() -> u64 {
    let mut info = std::mem::MaybeUninit::<libc::mach_task_basic_info>::zeroed();
    let mut count = libc::MACH_TASK_BASIC_INFO_COUNT;
    // SAFETY: the Mach flavor and word count describe exactly this output buffer.
    // Only use the result on a complete, successful query of the current task.
    unsafe {
        if libc::task_info(
            libc::mach_task_self(),
            libc::MACH_TASK_BASIC_INFO,
            info.as_mut_ptr().cast(),
            &mut count,
        ) == libc::KERN_SUCCESS
            && count == libc::MACH_TASK_BASIC_INFO_COUNT
        {
            return info.assume_init().resident_size;
        }
    }
    0
}

pub fn record(phase: &'static str, pointer: usize, bytes: usize) {
    if bytes <= 8 * 1024 * 1024 && phase != "boundary" {
        return;
    }
    let _ = LOG.try_with(|log| {
        let mut log = log.borrow_mut();
        let (entries, count) = &mut *log;
        if let Some(slot) = entries.get_mut(*count) {
            #[cfg(target_os = "macos")]
            let resident = rss();
            #[cfg(not(target_os = "macos"))]
            let resident = 0;
            *slot = Event {
                phase,
                pointer,
                bytes,
                resident,
            };
        }
        *count = count.saturating_add(1);
    });
}

pub fn finish() -> String {
    use std::fmt::Write;
    LOG.with(|log| {
        let log = log.borrow();
        let Some(entries) = log.0.get(..log.1) else {
            return "overflow".into();
        };
        let mut result = String::new();
        for e in entries {
            let slot = if e.pointer == 0 {
                0
            } else {
                entries
                    .iter()
                    .position(|x| x.pointer == e.pointer)
                    .unwrap_or(entries.len())
                    + 1
            };
            let _ = writeln!(result, "{} {} {} {}", e.phase, slot, e.bytes, e.resident);
        }
        result
    })
}
