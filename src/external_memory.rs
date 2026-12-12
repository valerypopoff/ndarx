//! V8 pressure accounting belongs to the JS wrapper, never a core/Rayon Drop.
//!
//! Each environment charges a backing allocation once, even when many views
//! retain it. Only napi-rs finalization releases a charge. The registry borrow
//! must end before calling N-API: increasing pressure can collect other arrays.

use std::cell::RefCell;
use std::collections::HashMap;
use std::marker::PhantomData;
use std::rc::Rc;

use napi::bindgen_prelude::{FromNapiMutRef, ObjectFinalize, ToNapiValue};
use napi::{sys, Env, Error, Result};
use ndarx_core::NdArray as CoreNdArray;

use crate::NdArray;

type Key = (usize, usize); // environment, shared backing identity

#[cfg(feature = "benchmark-diagnostics")]
#[derive(Default)]
struct Totals {
    wrapper_registrations: u64,
    wrapper_releases: u64,
    backing_registrations: u64,
    backing_releases: u64,
    bytes_registered: u64,
    bytes_released: u64,
    finalized_wrappers: u64,
}

#[derive(Default)]
struct Allocations {
    entries: HashMap<Key, (usize, i64)>, // wrapper count, charged bytes
    #[cfg(feature = "benchmark-diagnostics")]
    totals: HashMap<usize, Totals>,
}

impl Allocations {
    fn retain(&mut self, key: Key, bytes: i64) -> i64 {
        let entry = self.entries.entry(key).or_insert((0, bytes));
        debug_assert_eq!(entry.1, bytes, "live backing capacity must not change");
        entry.0 += 1;
        #[cfg(feature = "benchmark-diagnostics")]
        {
            let totals = self.totals.entry(key.0).or_default();
            totals.wrapper_registrations += 1;
            if entry.0 == 1 {
                totals.backing_registrations += 1;
                totals.bytes_registered += bytes as u64;
            }
        }
        if entry.0 == 1 {
            bytes
        } else {
            0
        }
    }

    fn release(&mut self, key: Key) -> i64 {
        let Some(entry) = self.entries.get_mut(&key) else {
            debug_assert!(false, "every charge must be released exactly once");
            return 0;
        };
        entry.0 -= 1;
        #[cfg(feature = "benchmark-diagnostics")]
        {
            self.totals.entry(key.0).or_default().wrapper_releases += 1;
        }
        if entry.0 != 0 {
            return 0;
        }
        let bytes = entry.1;
        self.entries.remove(&key);
        #[cfg(feature = "benchmark-diagnostics")]
        {
            let totals = self.totals.entry(key.0).or_default();
            totals.backing_releases += 1;
            totals.bytes_released += bytes as u64;
        }
        bytes
    }

    fn finalize(&mut self, key: Key) -> i64 {
        #[cfg(feature = "benchmark-diagnostics")]
        {
            self.totals.entry(key.0).or_default().finalized_wrappers += 1;
        }
        self.release(key)
    }

    #[cfg(feature = "benchmark-diagnostics")]
    fn snapshot(&self, environment: usize) -> MemorySnapshot {
        let mut snapshot = MemorySnapshot::default();
        for (&(env, _), &(wrappers, bytes)) in &self.entries {
            if env == environment {
                snapshot.live_wrappers += wrappers as f64;
                snapshot.live_backings += 1.0;
                snapshot.live_bytes += bytes as f64;
            }
        }
        if let Some(totals) = self.totals.get(&environment) {
            snapshot.wrapper_registrations = totals.wrapper_registrations as f64;
            snapshot.wrapper_releases = totals.wrapper_releases as f64;
            snapshot.backing_registrations = totals.backing_registrations as f64;
            snapshot.backing_releases = totals.backing_releases as f64;
            snapshot.bytes_registered = totals.bytes_registered as f64;
            snapshot.bytes_released = totals.bytes_released as f64;
            snapshot.finalized_wrappers = totals.finalized_wrappers as f64;
        }
        snapshot
    }
}

/// Numeric-only observation of this environment's nonzero-capacity ledger.
/// Counters hold no array references and exist only in diagnostic builds.
/// Releases include conversion rollbacks; finalization is counted separately.
#[cfg(feature = "benchmark-diagnostics")]
#[derive(Default)]
#[napi_derive::napi(object)]
pub struct MemorySnapshot {
    pub live_wrappers: f64,
    pub live_backings: f64,
    pub live_bytes: f64,
    pub wrapper_registrations: f64,
    pub wrapper_releases: f64,
    pub backing_registrations: f64,
    pub backing_releases: f64,
    pub bytes_registered: f64,
    pub bytes_released: f64,
    pub finalized_wrappers: f64,
}

#[cfg(feature = "benchmark-diagnostics")]
pub(crate) fn native_memory_snapshot(env: Env) -> MemorySnapshot {
    ALLOCATIONS.with(|entries| entries.borrow().snapshot(env.raw() as usize))
}

thread_local! {
    static ALLOCATIONS: RefCell<Allocations> = RefCell::default();
}

/// This token is deliberately not Send/Sync. Its owner must be finalized by
/// the same JS environment; the core allocation remains Send/Sync as before.
pub(crate) struct MemoryCharge {
    key: Key,
    _thread_bound: PhantomData<Rc<()>>,
}

/// Return-only boundary: every array result, including array-list elements,
/// becomes the existing JS NdArray class through this one conversion path.
pub struct ArrayOutput {
    pub(crate) inner: CoreNdArray,
}

impl ToNapiValue for ArrayOutput {
    unsafe fn to_napi_value(raw_env: sys::napi_env, output: Self) -> Result<sys::napi_value> {
        // Every exposed array originates here, before it can be used to start
        // process-global parallel work. A worker-only DLL must not unload while
        // those background Rust threads retain code/TLS callback addresses.
        crate::module_lifetime::retain_native_module()?;
        let key = (raw_env as usize, output.inner.storage_id());
        let bytes = i64::try_from(output.inner.storage_capacity_bytes())
            .map_err(|_| Error::from_reason("array backing exceeds external-memory counter"))?;
        // Wrap first: a failed JS conversion must not create an accounting entry.
        let value = unsafe {
            NdArray::to_napi_value(
                raw_env,
                NdArray {
                    inner: output.inner,
                    charge: None,
                },
            )?
        };
        if bytes == 0 {
            return Ok(value);
        }
        let array = unsafe { NdArray::from_napi_mut_ref(raw_env, value)? };
        let delta = ALLOCATIONS.with(|entries| entries.borrow_mut().retain(key, bytes));
        array.charge = Some(MemoryCharge {
            key,
            _thread_bound: PhantomData,
        });
        if delta != 0 {
            let mut env = unsafe { Env::from_raw(raw_env) };
            if let Err(error) = env.adjust_external_memory(delta) {
                // No successful charge: undo the registry entry, and prevent the
                // newly wrapped object's finalizer from subtracting it later.
                array.charge = None;
                ALLOCATIONS.with(|entries| entries.borrow_mut().release(key));
                return Err(error);
            }
        }
        Ok(value)
    }
}

impl ObjectFinalize for NdArray {
    fn finalize(mut self, mut env: Env) -> Result<()> {
        let charge = self.charge.take();
        // Release Rust ownership before reporting reclaimed bytes. The bounded
        // byte pool may retain storage within its existing bounded capacity.
        drop(self);
        if let Some(charge) = charge {
            debug_assert_eq!(charge.key.0, env.raw() as usize);
            let bytes = ALLOCATIONS.with(|entries| entries.borrow_mut().finalize(charge.key));
            if bytes != 0 {
                env.adjust_external_memory(-bytes)?;
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::Allocations;

    #[test]
    fn views_charge_once_until_the_last_owner() {
        let mut ledger = Allocations::default();
        assert_eq!(ledger.retain((1, 1), 64), 64);
        assert_eq!(ledger.retain((1, 1), 64), 0);
        assert_eq!(ledger.release((1, 1)), 0);
        assert_eq!(ledger.release((1, 1)), 64);
        assert!(ledger.entries.is_empty());
        assert_eq!(ledger.retain((1, 1), 32), 32); // address reuse
    }

    #[test]
    fn environments_and_independent_allocations_do_not_share_charges() {
        let mut ledger = Allocations::default();
        for key in [(1, 1), (1, 2), (2, 1)] {
            assert_eq!(ledger.retain(key, 64), 64);
        }
        for key in [(2, 1), (1, 2), (1, 1)] {
            assert_eq!(ledger.release(key), 64);
        }
        assert!(ledger.entries.is_empty());
    }

    #[test]
    fn empty_and_rolled_back_charges_leave_no_entry() {
        let mut ledger = Allocations::default();
        assert_eq!(ledger.retain((1, 1), 0), 0);
        assert_eq!(ledger.release((1, 1)), 0);
        assert_eq!(ledger.retain((1, 2), 64), 64);
        assert_eq!(ledger.release((1, 2)), 64); // failed pressure adjustment
        assert!(ledger.entries.is_empty());
    }

    #[cfg(feature = "benchmark-diagnostics")]
    #[test]
    fn snapshots_distinguish_views_copies_environments_and_address_reuse() {
        let mut ledger = Allocations::default();
        assert_eq!(ledger.snapshot(1).live_bytes, 0.0);
        ledger.retain((1, 10), 64);
        ledger.retain((1, 10), 64);
        ledger.retain((1, 20), 32);
        ledger.retain((2, 10), 128);
        let snapshot = ledger.snapshot(1);
        assert_eq!(snapshot.live_wrappers, 3.0);
        assert_eq!(snapshot.live_backings, 2.0);
        assert_eq!(snapshot.live_bytes, 96.0);
        assert_eq!(snapshot.wrapper_registrations, 3.0);
        assert_eq!(snapshot.backing_registrations, 2.0);
        assert_eq!(snapshot.bytes_registered, 96.0);
        ledger.finalize((1, 10));
        assert_eq!(ledger.snapshot(1).live_bytes, 96.0);
        ledger.finalize((1, 10));
        ledger.retain((1, 10), 16); // Reused storage identity, new allocation.
        ledger.release((1, 10)); // Failed adjustment rollback, not a finalizer.
        ledger.finalize((1, 20));
        let snapshot = ledger.snapshot(1);
        assert_eq!(snapshot.live_wrappers, 0.0);
        assert_eq!(snapshot.live_backings, 0.0);
        assert_eq!(snapshot.live_bytes, 0.0);
        assert_eq!(snapshot.wrapper_registrations, snapshot.wrapper_releases);
        assert_eq!(snapshot.backing_registrations, snapshot.backing_releases);
        assert_eq!(snapshot.bytes_registered, snapshot.bytes_released);
        assert_eq!(snapshot.finalized_wrappers, 3.0);
        assert_eq!(ledger.snapshot(2).live_bytes, 128.0);
        assert_eq!(ledger.snapshot(2).wrapper_releases, 0.0);
    }
}
