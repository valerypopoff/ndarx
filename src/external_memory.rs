//! V8 pressure accounting belongs to the JS wrapper, never a core/Rayon Drop.
//!
//! Each environment charges a backing allocation once, even when many views
//! retain it. Only napi-rs finalization releases a successful charge. The
//! registry borrow must end before N-API calls: pressure can collect other arrays.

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

// Start pacing before two batches of 600k x 8 Float64 copies can build
// up (one JS input plus seven charged backings occupy about 293 MiB).
// The external counter is a scheduling hint only, never an RSS estimate.
const PRESSURE_START: i64 = 256 * 1024 * 1024;
// Small arrays keep the single-call path. Under pressure, faster copy
// bursts outpaced 8 KiB adjustments with serial marking on Node 22.
const SINGLE_CHARGE_MAX: i64 = 128 * 1024;
const PRESSURE_STEP: i64 = 2 * 1024;
// At 448 MiB a second burst can be nearly complete with the previous
// batch still charged. Give marking more opportunities before a third
// batch, but keep the normal schedule when finalizers reduce pressure.
const HIGH_PRESSURE: i64 = 448 * 1024 * 1024;
const HIGH_PRESSURE_STEP: i64 = 512;

fn pressure_step(current: i64) -> i64 {
    if current >= HIGH_PRESSURE {
        HIGH_PRESSURE_STEP
    } else {
        PRESSURE_STEP
    }
}

fn register_backing(
    key: Key,
    bytes: i64,
    mut adjust: impl FnMut(i64) -> Result<i64>,
) -> Result<MemoryCharge> {
    let delta = ALLOCATIONS.with(|entries| entries.borrow_mut().retain(key, bytes));
    let mut reported = 0;
    let result = (|| -> Result<()> {
        // A zero adjustment reads V8's counter without changing it. Skip the
        // query for views and small, single-charge backings.
        let mut limit = if delta > SINGLE_CHARGE_MAX {
            let current = adjust(0)?;
            PRESSURE_START
                .saturating_sub(current)
                .max(pressure_step(current))
        } else {
            delta
        };
        while reported < delta {
            let step = (delta - reported).min(limit);
            let current = adjust(step)?;
            reported += step;
            limit = pressure_step(current);
        }
        Ok(())
    })();
    if let Err(error) = result {
        // Roll back only accepted bytes. No borrow may span an adjustment.
        ALLOCATIONS.with(|entries| entries.borrow_mut().release(key));
        if reported > 0 {
            adjust(-reported)?;
        }
        return Err(error);
    }
    Ok(MemoryCharge {
        key,
        _thread_bound: PhantomData,
    })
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
        let mut env = unsafe { Env::from_raw(raw_env) };
        array.charge = Some(register_backing(key, bytes, |step| {
            env.adjust_external_memory(step)
        })?);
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
    use super::{
        register_backing, Allocations, ALLOCATIONS, HIGH_PRESSURE, HIGH_PRESSURE_STEP,
        PRESSURE_START, PRESSURE_STEP, SINGLE_CHARGE_MAX,
    };

    #[test]
    fn paces_only_high_pressure_capacity_and_skips_shared_views() -> napi::Result<()> {
        let s = PRESSURE_STEP;
        let small = SINGLE_CHARGE_MAX;
        let start = PRESSURE_START;
        for (current, bytes, expected) in [
            (start, 1, vec![1]),
            (start, small, vec![small]),
            (0, 64_000_000, vec![0, 64_000_000]),
            (start - 2 * small, 2 * small, vec![0, 2 * small]),
            (start - small, small + s + 7, vec![0, small, s, 7]),
        ] {
            let key = (1, 2);
            let mut steps = Vec::new();
            let mut adjust = |step| {
                // N-API can reenter the registry through unrelated finalizers.
                ALLOCATIONS.with(|entries| {
                    let mut ledger = entries.borrow_mut();
                    assert_eq!(ledger.retain((1, 3), 32), 32);
                    assert_eq!(ledger.finalize((1, 3)), 32);
                });
                steps.push(step);
                Ok(current)
            };
            let owner = register_backing(key, bytes, &mut adjust)?;
            let view = register_backing(key, bytes, adjust)?;
            assert_eq!(steps.iter().sum::<i64>(), bytes);
            assert_eq!(steps, expected);
            ALLOCATIONS.with(|entries| {
                assert_eq!(entries.borrow_mut().finalize(owner.key), 0);
                assert_eq!(entries.borrow_mut().finalize(view.key), bytes);
            });
        }
        Ok(())
    }

    #[test]
    fn paces_large_backings_across_and_above_the_pressure_threshold() -> napi::Result<()> {
        let bytes = 64_000_000;
        let start = PRESSURE_START;
        for current in [start - bytes / 3, start - 1, start, start + bytes] {
            let key = (1, 42);
            let mut total = 0;
            let mut calls = 0;
            let owner = register_backing(key, bytes, |step| {
                if calls == 0 {
                    assert_eq!(step, 0);
                } else {
                    let step_limit = if current + total >= HIGH_PRESSURE {
                        HIGH_PRESSURE_STEP
                    } else {
                        PRESSURE_STEP
                    };
                    let available = (start - current - total).max(step_limit);
                    assert_eq!(step, (bytes - total).min(available));
                }
                calls += 1;
                total += step;
                Ok(current + total)
            })?;
            assert_eq!(total, bytes);
            ALLOCATIONS.with(|entries| {
                assert_eq!(entries.borrow_mut().finalize(owner.key), bytes);
            });
        }
        Ok(())
    }

    #[test]
    fn reacts_to_pressure_changes_and_rolls_back_exactly() {
        let key = (3, 123);
        let mut calls = Vec::new();
        let result = register_backing(key, 57_600_000, |step| {
            calls.push(step);
            match calls.len() {
                1 => Ok(HIGH_PRESSURE - 1),
                2 => Ok(HIGH_PRESSURE),
                // A finalizer released a different backing during this call.
                3 => Ok(HIGH_PRESSURE - 57_600_000),
                4 => Err(napi::Error::from_reason("simulated failure")),
                _ => Ok(0),
            }
        });
        assert!(result.is_err());
        assert_eq!(calls, [0, 2048, 512, 2048, -2560]);
        ALLOCATIONS.with(|entries| assert!(!entries.borrow().entries.contains_key(&key)));
    }

    #[test]
    fn paces_repeated_large_backings_without_overcharging() -> napi::Result<()> {
        // Simulate no finalizers between batches, including the retained JS
        // input. Cover the fast copy burst and the full composition separately.
        for bytes in [38_400_000, 57_600_000, 64_000_000] {
            let mut counter = bytes;
            for backing in 1..=12 {
                let mut charges = 0;
                let owner = register_backing((1, backing), bytes, |step| {
                    if step > 0 {
                        charges += 1;
                        if counter >= PRESSURE_START {
                            assert!(step <= if counter >= HIGH_PRESSURE { 512 } else { 2048 });
                        }
                    }
                    counter += step;
                    Ok(counter)
                })?;
                assert_eq!(counter, (backing as i64 + 1) * bytes);
                assert_eq!(charges == 1, counter <= PRESSURE_START);
                assert_eq!(owner.key, (1, backing));
            }
            ALLOCATIONS.with(|entries| {
                for backing in 1..=12 {
                    counter -= entries.borrow_mut().finalize((1, backing));
                }
            });
            assert_eq!(counter, bytes);
        }
        Ok(())
    }

    #[test]
    fn failed_charge_rolls_back_only_successful_steps() {
        let steps = [0, SINGLE_CHARGE_MAX, PRESSURE_STEP, 7];
        for fail_at in 0..steps.len() {
            let key = (2, 4);
            let mut calls = Vec::new();
            let result = register_backing(key, steps.iter().sum(), |step| {
                calls.push(step);
                if calls.len() == fail_at + 1 {
                    return Err(napi::Error::from_reason("simulated charge failure"));
                }
                Ok(PRESSURE_START - SINGLE_CHARGE_MAX)
            });
            assert!(result.is_err());
            let mut expected = steps[..=fail_at].to_vec();
            let accepted = steps[..fail_at].iter().sum::<i64>();
            if accepted > 0 {
                expected.push(-accepted);
            }
            assert_eq!(calls, expected);
            ALLOCATIONS.with(|entries| assert!(!entries.borrow().entries.contains_key(&key)));
        }
    }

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
