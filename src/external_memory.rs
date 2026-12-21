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
use ndarx_core::{ndarray::AllocationId, NdArray as CoreNdArray};

use crate::NdArray;

type Key = (usize, usize); // environment, logical owner (including its views)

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
    finalizer_nanos: u64,
}

struct Owner {
    wrappers: usize,
    write_requested: bool,
    bytes: i64,
    allocation: Option<AllocationId>,
}

#[derive(Default)]
struct Allocations {
    entries: HashMap<Key, Owner>,
    // Only large buffers can have multiple independent logical owners.
    owners: HashMap<(usize, AllocationId), usize>,
    #[cfg(feature = "benchmark-diagnostics")]
    totals: HashMap<usize, Totals>,
}

impl Allocations {
    fn retain(&mut self, key: Key, bytes: i64, allocation: Option<AllocationId>) -> i64 {
        #[cfg(feature = "benchmark-diagnostics")]
        {
            self.totals.entry(key.0).or_default().wrapper_registrations += 1;
        }
        if let Some(entry) = self.entries.get_mut(&key) {
            debug_assert_eq!(entry.bytes, bytes);
            debug_assert!(entry.allocation == allocation);
            entry.wrappers += 1;
            return 0;
        }
        self.entries.insert(
            key,
            Owner {
                wrappers: 1,
                write_requested: false,
                bytes,
                allocation,
            },
        );
        if let Some(id) = allocation {
            let count = self.owners.entry((key.0, id)).or_default();
            *count += 1;
            if *count > 1 {
                return 0;
            }
        }
        self.record_backing(key.0, bytes);
        bytes
    }

    fn record_backing(&mut self, _environment: usize, _bytes: i64) {
        #[cfg(feature = "benchmark-diagnostics")]
        {
            let totals = self.totals.entry(_environment).or_default();
            totals.backing_registrations += 1;
            totals.bytes_registered += _bytes as u64;
        }
    }

    fn begin_write(&mut self, key: Key) -> Option<(AllocationId, i64)> {
        let entry = self.entries.get_mut(&key)?;
        entry.write_requested = true;
        let id = entry.allocation?;
        (self.owners[&(key.0, id)] > 1).then_some((id, entry.bytes))
    }

    // Move the whole logical owner, including every surviving view. No JS
    // wrappers are registered or finalized by a first write.
    fn detach(&mut self, key: Key, old: AllocationId, new: AllocationId, bytes: i64) {
        let Some(count) = self.owners.get_mut(&(key.0, old)) else {
            unreachable!("registered shared allocation")
        };
        debug_assert!(*count > 1);
        *count -= 1;
        let previous = self.owners.insert((key.0, new), 1);
        debug_assert!(previous.is_none());
        let Some(entry) = self.entries.get_mut(&key) else {
            unreachable!("registered writer")
        };
        entry.allocation = Some(new);
        entry.bytes = bytes;
        self.record_backing(key.0, bytes);
    }

    fn release(&mut self, key: Key) -> i64 {
        let Some(entry) = self.entries.get_mut(&key) else {
            debug_assert!(false, "every charge must be released exactly once");
            return 0;
        };
        entry.wrappers -= 1;
        #[cfg(feature = "benchmark-diagnostics")]
        {
            self.totals.entry(key.0).or_default().wrapper_releases += 1;
        }
        if entry.wrappers != 0 {
            return 0;
        }
        let bytes = entry.bytes;
        let allocation = entry.allocation;
        self.entries.remove(&key);
        if let Some(id) = allocation {
            let Some(count) = self.owners.get_mut(&(key.0, id)) else {
                unreachable!("registered allocation")
            };
            *count -= 1;
            if *count != 0 {
                return 0;
            }
            self.owners.remove(&(key.0, id));
        }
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
        let mut seen = std::collections::HashSet::new();
        for (&(env, _), owner) in &self.entries {
            if env == environment {
                snapshot.live_wrappers += owner.wrappers as f64;
                if owner.allocation.is_some_and(|id| !seen.insert(id)) {
                    continue;
                }
                snapshot.live_backings += 1.0;
                snapshot.live_bytes += owner.bytes as f64;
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
            snapshot.finalizer_nanos = totals.finalizer_nanos as f64;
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
    /// Thread-local idle capacity, separate from live environment charges.
    pub pooled_bytes: f64,
    pub wrapper_registrations: f64,
    pub wrapper_releases: f64,
    pub backing_registrations: f64,
    pub backing_releases: f64,
    pub bytes_registered: f64,
    pub bytes_released: f64,
    pub finalized_wrappers: f64,
    /// Elapsed time dropping charged wrappers and updating the ledger,
    /// excluding the V8 adjustment which can invoke other finalizers.
    pub finalizer_nanos: f64,
}

#[cfg(feature = "benchmark-diagnostics")]
pub(crate) fn native_memory_snapshot(env: Env) -> MemorySnapshot {
    let mut snapshot = ALLOCATIONS.with(|entries| entries.borrow().snapshot(env.raw() as usize));
    snapshot.pooled_bytes = ndarx_core::pool::pooled_bytes() as f64;
    snapshot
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

// One composition keeps a 64 MB JS input and four 64 MB native backings.
// Start pacing on the next batch's first backing, while more allocations
// can still advance marking. Waiting until the last copies can leave three
// batches pending. Pacing every allocation regressed the CSV worker.
// The external counter is a scheduling hint only, never an RSS estimate.
const PRESSURE_START: i64 = 320 * 1024 * 1024;
// Small arrays keep the single-call path. Under pressure, faster copy
// bursts outpaced 8 KiB adjustments with serial marking on Node 22.
const SINGLE_CHARGE_MAX: i64 = 128 * 1024;
const PRESSURE_STEP: i64 = 2 * 1024;

// On Linux several medium-sized products can overlap before finalizers
// run. Start pacing this burst after six 16 MiB groups. Leave smaller
// buffers and the large composition/copy schedule on their usual path.
fn pressure_start(bytes: i64) -> i64 {
    const MIB: i64 = 1024 * 1024;
    if cfg!(target_os = "linux") && bytes > 8 * MIB && bytes <= 16 * MIB {
        96 * MIB
    } else {
        PRESSURE_START
    }
}

fn register_backing(
    key: Key,
    bytes: i64,
    allocation: Option<AllocationId>,
    adjust: impl FnMut(i64) -> Result<i64>,
) -> Result<MemoryCharge> {
    let delta = ALLOCATIONS.with(|entries| entries.borrow_mut().retain(key, bytes, allocation));
    if let Err(error) = charge(delta, adjust) {
        ALLOCATIONS.with(|entries| entries.borrow_mut().release(key));
        return Err(error);
    }
    Ok(MemoryCharge {
        key,
        _thread_bound: PhantomData,
    })
}

fn charge(delta: i64, mut adjust: impl FnMut(i64) -> Result<i64>) -> Result<()> {
    let mut reported = 0;
    let result = (|| -> Result<()> {
        // A zero adjustment reads V8's counter without changing it. Skip the
        // query for views and small, single-charge backings.
        let mut limit = if delta > SINGLE_CHARGE_MAX {
            pressure_start(delta)
                .saturating_sub(adjust(0)?)
                .max(PRESSURE_STEP)
        } else {
            delta
        };
        while reported < delta {
            let step = (delta - reported).min(limit);
            adjust(step)?;
            reported += step;
            limit = PRESSURE_STEP;
        }
        Ok(())
    })();
    if let Err(error) = result {
        // Roll back only accepted bytes. No borrow may span an adjustment.
        if reported > 0 {
            adjust(-reported)?;
        }
        return Err(error);
    }
    Ok(())
}

impl NdArray {
    // A scoped import can be refilled only when no view or independent
    // copy-on-write snapshot still observes the backing. No JS calls
    // between this check and the synchronous write.
    pub(crate) fn can_refill(&self) -> bool {
        self.charge.as_ref().is_some_and(|token| {
            ALLOCATIONS.with(|entries| {
                let ledger = entries.borrow();
                ledger.entries.get(&token.key).is_some_and(|owner| {
                    owner.wrappers == 1
                        && owner
                            .allocation
                            .is_none_or(|id| ledger.owners.get(&(token.key.0, id)) == Some(&1))
                })
            })
        })
    }

    // Views have the same ledger key. Avoid retaining a pair of old input
    // buffers per saved sum in workloads that rewrite either operand.
    pub(crate) fn can_snapshot_for_add(&self) -> bool {
        self.charge.as_ref().is_some_and(|token| {
            ALLOCATIONS.with(|entries| {
                entries
                    .borrow()
                    .entries
                    .get(&token.key)
                    .is_some_and(|owner| owner.wrappers == 1 && !owner.write_requested)
            })
        })
    }

    /// Reserve the possible first-write charge before entering core. No N-API
    /// call spans a lock or registry borrow. A rejected or no-op operation,
    /// or finalization of the last sibling during pressure, refunds the charge.
    pub(crate) fn mutate<T>(
        &self,
        mut env: Env,
        operation: impl FnOnce() -> Result<T>,
    ) -> Result<T> {
        let Some(token) = &self.charge else {
            return operation();
        };
        debug_assert_eq!(token.key.0, env.raw() as usize);
        with_charge(
            token.key,
            &self.inner,
            |step| env.adjust_external_memory(step),
            operation,
        )
    }
}

fn with_charge<T>(
    key: Key,
    array: &CoreNdArray,
    mut adjust: impl FnMut(i64) -> Result<i64>,
    operation: impl FnOnce() -> Result<T>,
) -> Result<T> {
    let shared = ALLOCATIONS.with(|entries| entries.borrow_mut().begin_write(key));
    let Some((old, bytes)) = shared else {
        return operation();
    };
    charge(bytes, &mut adjust)?;
    let result = operation();
    let (capacity, allocation) = array.allocation_info();
    if let Some(new) = allocation.filter(|id| *id != old) {
        // Only exact-capacity arrays share. Detach reserves exactly that size.
        debug_assert_eq!(capacity as i64, bytes);
        ALLOCATIONS.with(|entries| entries.borrow_mut().detach(key, old, new, bytes));
    } else {
        adjust(-bytes)?;
    }
    result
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
        let (capacity, allocation) = output.inner.allocation_info();
        let bytes = i64::try_from(capacity)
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
        array.charge = Some(register_backing(key, bytes, allocation, |step| {
            env.adjust_external_memory(step)
        })?);
        Ok(value)
    }
}

impl ObjectFinalize for NdArray {
    fn finalize(mut self, mut env: Env) -> Result<()> {
        let charge = self.charge.take();
        #[cfg(feature = "benchmark-diagnostics")]
        let started = std::time::Instant::now();
        // Release Rust ownership before reporting reclaimed bytes. The bounded
        // byte pool may retain storage within its existing bounded capacity.
        drop(self);
        if let Some(charge) = charge {
            debug_assert_eq!(charge.key.0, env.raw() as usize);
            let bytes = ALLOCATIONS.with(|entries| {
                let mut entries = entries.borrow_mut();
                let bytes = entries.finalize(charge.key);
                #[cfg(feature = "benchmark-diagnostics")]
                {
                    let totals = entries.totals.entry(charge.key.0).or_default();
                    totals.finalizer_nanos += started.elapsed().as_nanos() as u64;
                }
                bytes
            });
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
        register_backing, Allocations, ALLOCATIONS, PRESSURE_START, PRESSURE_STEP,
        SINGLE_CHARGE_MAX,
    };

    #[test]
    fn cow_failed_charge_rejected_write_and_successful_view_detach() -> napi::Result<()> {
        let array = super::CoreNdArray::try_zeros(&[1_100_000], ndarx_core::DType::Float64)
            .map_err(|e| napi::Error::from_reason(e.to_string()))?;
        let copy = array
            .try_copy_on_write()
            .map_err(|e| napi::Error::from_reason(e.to_string()))?;
        let (bytes, id) = array.allocation_info();
        let bytes = bytes as i64;
        let a = (77, array.storage_id());
        let b = (77, copy.storage_id());
        ALLOCATIONS.with(|cell| {
            let mut ledger = cell.borrow_mut();
            assert_eq!(ledger.retain(a, bytes, id), bytes);
            assert_eq!(ledger.retain(a, bytes, id), 0);
            assert_eq!(ledger.retain(b, bytes, id), 0);
        });
        let mut reported = 0;
        let result: napi::Result<()> = super::with_charge(
            a,
            &array,
            |step| {
                if reported > 0 && step > 0 {
                    return Err(napi::Error::from_reason("denied"));
                }
                reported += step;
                Ok(PRESSURE_START)
            },
            || unreachable!("failed pressure must block mutation"),
        );
        assert!(result.is_err());
        assert_eq!(reported, 0);
        let mut adjust = |step| {
            reported += step;
            Ok(0)
        };
        super::with_charge(a, &array, &mut adjust, || Ok(()))?;
        let rejected = super::with_charge(a, &array, &mut adjust, || {
            array
                .set_item_scalar(&[1_100_000], 4.)
                .map_err(|e| napi::Error::from_reason(e.to_string()))
        });
        assert!(rejected.is_err());
        assert!(array.allocation_info().1 == id);
        super::with_charge(a, &array, adjust, || {
            array
                .view()
                .set_item_scalar(&[0], 4.)
                .map_err(|e| napi::Error::from_reason(e.to_string()))
        })?;
        assert_eq!(reported, bytes);
        ALLOCATIONS.with(|cell| {
            let mut ledger = cell.borrow_mut();
            assert_eq!(ledger.finalize(a), 0);
            assert_eq!(ledger.finalize(b), bytes);
            assert_eq!(ledger.finalize(a), bytes);
            assert!(ledger.owners.is_empty());
        });
        Ok(())
    }

    #[test]
    fn cow_sibling_finalized_during_charge_refunds_reservation() -> napi::Result<()> {
        let array = super::CoreNdArray::try_zeros(&[1_100_000], ndarx_core::DType::Float64)
            .map_err(|e| napi::Error::from_reason(e.to_string()))?;
        let mut copy = Some(
            array
                .try_copy_on_write()
                .map_err(|e| napi::Error::from_reason(e.to_string()))?,
        );
        let (bytes, id) = array.allocation_info();
        let bytes = bytes as i64;
        ALLOCATIONS.with(|cell| {
            let mut ledger = cell.borrow_mut();
            assert_eq!(ledger.retain((79, 1), bytes, id), bytes);
            assert_eq!(ledger.retain((79, 2), bytes, id), 0);
        });
        let mut delta = 0;
        super::with_charge(
            (79, 1),
            &array,
            |step| {
                if copy.take().is_some() {
                    ALLOCATIONS.with(|cell| assert_eq!(cell.borrow_mut().finalize((79, 2)), 0));
                }
                delta += step;
                Ok(0)
            },
            || {
                array
                    .set_item_scalar(&[0], 1.)
                    .map_err(|e| napi::Error::from_reason(e.to_string()))
            },
        )?;
        assert_eq!(delta, 0);
        assert!(array.allocation_info().1 == id);
        ALLOCATIONS.with(|cell| assert_eq!(cell.borrow_mut().finalize((79, 1)), bytes));
        Ok(())
    }

    #[test]
    fn group_pressure_preserves_totals_and_large_copy_schedule() -> napi::Result<()> {
        const MIB: i64 = 1024 * 1024;
        for bytes in [8 * MIB, 8 * MIB + 1, 16_000_000, 16 * MIB, 16 * MIB + 1] {
            let start = if cfg!(target_os = "linux") && (8 * MIB + 1..=16 * MIB).contains(&bytes) {
                96 * MIB
            } else {
                PRESSURE_START
            };
            let mut steps = Vec::new();
            let current = start - bytes + PRESSURE_STEP + 1;
            super::charge(bytes, |step| {
                steps.push(step);
                Ok(current)
            })?;
            assert_eq!(steps, [0, bytes - PRESSURE_STEP - 1, PRESSURE_STEP, 1]);
        }
        Ok(())
    }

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
                    assert_eq!(ledger.retain((1, 3), 32, None), 32);
                    assert_eq!(ledger.finalize((1, 3)), 32);
                });
                steps.push(step);
                Ok(current)
            };
            let owner = register_backing(key, bytes, None, &mut adjust)?;
            let view = register_backing(key, bytes, None, adjust)?;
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
            let owner = register_backing(key, bytes, None, |step| {
                if calls == 0 {
                    assert_eq!(step, 0);
                } else {
                    let available = (start - current - total).max(PRESSURE_STEP);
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
    fn paces_the_first_backing_of_a_second_batch_without_overcharging() -> napi::Result<()> {
        // Simulate no finalizers between batches, including the retained JS
        // input. Cover the fast copy burst and the full composition separately.
        for bytes in [57_600_000, 64_000_000] {
            let mut counter = bytes;
            for backing in 1..=8 {
                let mut charges = 0;
                let owner = register_backing((1, backing), bytes, None, |step| {
                    if step > 0 {
                        charges += 1;
                        if charges > 1 || backing > 5 {
                            assert!(step <= 2 * 1024);
                        }
                    }
                    counter += step;
                    Ok(counter)
                })?;
                assert_eq!(counter, (backing as i64 + 1) * bytes);
                assert_eq!(charges == 1, backing <= 4);
                assert_eq!(owner.key, (1, backing));
            }
            ALLOCATIONS.with(|entries| {
                for backing in 1..=8 {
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
            let result = register_backing(key, steps.iter().sum(), None, |step| {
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
        assert_eq!(ledger.retain((1, 1), 64, None), 64);
        assert_eq!(ledger.retain((1, 1), 64, None), 0);
        assert_eq!(ledger.release((1, 1)), 0);
        assert_eq!(ledger.release((1, 1)), 64);
        assert!(ledger.entries.is_empty());
        assert_eq!(ledger.retain((1, 1), 32, None), 32); // address reuse
    }

    #[test]
    fn environments_and_independent_allocations_do_not_share_charges() {
        let mut ledger = Allocations::default();
        for key in [(1, 1), (1, 2), (2, 1)] {
            assert_eq!(ledger.retain(key, 64, None), 64);
        }
        for key in [(2, 1), (1, 2), (1, 1)] {
            assert_eq!(ledger.release(key), 64);
        }
        assert!(ledger.entries.is_empty());
    }

    #[test]
    fn empty_and_rolled_back_charges_leave_no_entry() {
        let mut ledger = Allocations::default();
        assert_eq!(ledger.retain((1, 1), 0, None), 0);
        assert_eq!(ledger.release((1, 1)), 0);
        assert_eq!(ledger.retain((1, 2), 64, None), 64);
        assert_eq!(ledger.release((1, 2)), 64); // failed pressure adjustment
        assert!(ledger.entries.is_empty());
    }

    #[cfg(feature = "benchmark-diagnostics")]
    #[test]
    fn snapshots_distinguish_views_copies_environments_and_address_reuse() {
        let mut ledger = Allocations::default();
        assert_eq!(ledger.snapshot(1).live_bytes, 0.0);
        ledger.retain((1, 10), 64, None);
        ledger.retain((1, 10), 64, None);
        ledger.retain((1, 20), 32, None);
        ledger.retain((2, 10), 128, None);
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
        ledger.retain((1, 10), 16, None); // Reused storage identity, new allocation.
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
