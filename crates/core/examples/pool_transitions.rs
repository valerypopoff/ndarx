//! Untimed, process-wide System allocator observations for ordered add workloads.
//! The counting allocator exists only in this diagnostic executable. Counts are
//! requested allocation layouts, never RSS, physical peaks, or protected evidence.

use ndarx_core::ufunc::{binary_ufunc, BinaryOp};
use ndarx_core::{DType, NdArray};
use std::alloc::{GlobalAlloc, Layout, System};
use std::hint::black_box;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

const MIB: usize = 1024 * 1024;
const MAX_INPUT_BYTES: usize = 256 * MIB;
const COUNTER_NAMES: [&str; 12] = [
    "allocCalls",
    "allocZeroedCalls",
    "allocRequestedBytes",
    "allocSucceededBytes",
    "allocFailedCalls",
    "reallocCalls",
    "reallocRequestedBytes",
    "reallocSucceededBytes",
    "reallocOldBytesReleased",
    "reallocFailedCalls",
    "deallocCalls",
    "deallocBytes",
];

struct Counters([AtomicU64; COUNTER_NAMES.len()]);

impl Counters {
    const fn new() -> Self {
        Self([const { AtomicU64::new(0) }; COUNTER_NAMES.len()])
    }

    fn add(&self, index: usize, value: usize) {
        self.0[index].fetch_add(value as u64, Ordering::Relaxed);
    }

    fn snapshot(&self) -> Snapshot {
        Snapshot(std::array::from_fn(|index| {
            self.0[index].load(Ordering::Relaxed)
        }))
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Snapshot([u64; COUNTER_NAMES.len()]);

impl Snapshot {
    fn difference(self, before: Self) -> Result<Self, String> {
        let mut values = [0; COUNTER_NAMES.len()];
        for (index, value) in values.iter_mut().enumerate() {
            *value = self.0[index]
                .checked_sub(before.0[index])
                .ok_or_else(|| format!("allocator counter {} wrapped", COUNTER_NAMES[index]))?;
        }
        Ok(Self(values))
    }

    fn json(self) -> String {
        let fields = COUNTER_NAMES
            .iter()
            .zip(self.0)
            .map(|(name, value)| format!("\"{name}\":{value}"))
            .collect::<Vec<_>>()
            .join(",");
        format!("{{{fields}}}")
    }
}

struct CountingSystem<'a>(&'a Counters);

// SAFETY: every allocation operation forwards its original pointer/layout
// unchanged to System. Counter updates use only initialized atomics: no heap
// allocation, formatting, locks, thread-local initialization, or callbacks.
unsafe impl GlobalAlloc for CountingSystem<'_> {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let pointer = unsafe { System.alloc(layout) };
        self.0.add(0, 1);
        self.0.add(2, layout.size());
        if pointer.is_null() {
            self.0.add(4, 1);
        } else {
            self.0.add(3, layout.size());
        }
        pointer
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        let pointer = unsafe { System.alloc_zeroed(layout) };
        self.0.add(1, 1);
        self.0.add(2, layout.size());
        if pointer.is_null() {
            self.0.add(4, 1);
        } else {
            self.0.add(3, layout.size());
        }
        pointer
    }

    unsafe fn realloc(&self, pointer: *mut u8, old: Layout, new_size: usize) -> *mut u8 {
        let resized = unsafe { System.realloc(pointer, old, new_size) };
        self.0.add(5, 1);
        self.0.add(6, new_size);
        if resized.is_null() {
            self.0.add(9, 1);
        } else {
            self.0.add(7, new_size);
            self.0.add(8, old.size());
        }
        resized
    }

    unsafe fn dealloc(&self, pointer: *mut u8, layout: Layout) {
        unsafe {
            System.dealloc(pointer, layout);
        }
        self.0.add(10, 1);
        self.0.add(11, layout.size());
    }
}

static COUNTERS: Counters = Counters::new();
#[global_allocator]
static ALLOCATOR: CountingSystem<'static> = CountingSystem(&COUNTERS);

#[derive(Debug, PartialEq)]
struct Config {
    sizes: Vec<usize>,
    cycles: usize,
    batch: Option<usize>,
    budget_bytes: usize,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            sizes: vec![100_000, 1_000_000, 100_000],
            cycles: 2,
            batch: None,
            budget_bytes: 32 * MIB,
        }
    }
}

impl Config {
    fn batch_for(&self, size: usize) -> Result<usize, String> {
        let bytes = size
            .checked_mul(8)
            .filter(|&bytes| bytes > 0)
            .ok_or("size must fit a positive float64 payload")?;
        if bytes > self.budget_bytes {
            return Err("one output exceeds the stage payload budget".into());
        }
        let maximum = (self.budget_bytes / bytes).min(256);
        match self.batch {
            Some(batch) if batch > maximum => {
                Err("explicit batch exceeds the stage payload budget".into())
            }
            Some(batch) => Ok(batch),
            None => Ok(maximum),
        }
    }

    fn input_payload_bytes(&self) -> Result<usize, String> {
        let mut distinct = Vec::new();
        let mut total = 0usize;
        for &size in &self.sizes {
            if distinct.contains(&size) {
                continue;
            }
            distinct.push(size);
            let bytes = size.checked_mul(16).ok_or("input payload overflows")?;
            total = total.checked_add(bytes).ok_or("input payload overflows")?;
            if total > MAX_INPUT_BYTES {
                return Err("distinct input pairs exceed the 256 MiB input payload cap".into());
            }
        }
        Ok(total)
    }
}

fn parse_args(args: impl IntoIterator<Item = String>) -> Result<Option<Config>, String> {
    let mut config = Config::default();
    let mut sizes = Vec::new();
    let mut seen = Vec::new();
    let mut args = args.into_iter();
    while let Some(flag) = args.next() {
        if flag == "--help" {
            if !seen.is_empty() || args.next().is_some() {
                return Err("--help must be used alone".into());
            }
            return Ok(None);
        }
        if !["--size", "--cycles", "--batch", "--budget-mib"].contains(&flag.as_str()) {
            return Err(format!("unknown option: {flag}"));
        }
        if flag != "--size" && seen.contains(&flag) {
            return Err(format!("duplicate option: {flag}"));
        }
        let value = args
            .next()
            .ok_or_else(|| format!("missing value for {flag}"))?;
        if value.is_empty() || !value.bytes().all(|byte| byte.is_ascii_digit()) {
            return Err(format!("{flag} requires a positive integer"));
        }
        let value: usize = value.parse().map_err(|_| format!("{flag} is too large"))?;
        if value == 0 {
            return Err(format!("{flag} must be positive"));
        }
        match flag.as_str() {
            "--size" if sizes.len() < 16 => sizes.push(value),
            "--cycles" if value <= 8 => config.cycles = value,
            "--batch" if value <= 256 => config.batch = Some(value),
            "--budget-mib" if value <= 256 => config.budget_bytes = value * MIB,
            _ => return Err(format!("{flag} exceeds its supported limit")),
        }
        seen.push(flag);
    }
    if !sizes.is_empty() {
        config.sizes = sizes;
    }
    for &size in &config.sizes {
        config.batch_for(size)?;
    }
    config.input_payload_bytes()?;
    Ok(Some(config))
}

fn left_value(index: usize) -> f64 {
    (index % 97) as f64 * 0.25 - 12.0
}
fn right_value(index: usize) -> f64 {
    (index % 89) as f64 * 0.5 + 1.0
}

struct Inputs {
    size: usize,
    left: NdArray,
    right: NdArray,
}

impl Inputs {
    fn new(size: usize) -> Result<Self, String> {
        let array = |value: fn(usize) -> f64| {
            NdArray::from_f64_vec_owned((0..size).map(value).collect(), &[size], DType::Float64)
                .map_err(|error| error.to_string())
        };
        Ok(Self {
            size,
            left: array(left_value)?,
            right: array(right_value)?,
        })
    }

    fn validate(&self) -> Result<(), String> {
        if self.left.shares_storage(&self.right) {
            return Err("input arrays alias".into());
        }
        check_values(&self.left, self.size, left_value)?;
        check_values(&self.right, self.size, right_value)
    }

    fn add(&self) -> Result<NdArray, String> {
        binary_ufunc(BinaryOp::Add, black_box(&self.left), black_box(&self.right))
            .map_err(|error| error.to_string())
    }
}

fn check_values(
    array: &NdArray,
    size: usize,
    expected: impl Fn(usize) -> f64,
) -> Result<(), String> {
    if array.dtype() != DType::Float64 || array.shape() != [size] || !array.is_c_contiguous() {
        return Err("dtype, shape or contiguous layout differs".into());
    }
    for (index, value) in array
        .to_f64_vec()
        .map_err(|error| error.to_string())?
        .iter()
        .enumerate()
    {
        if *value != expected(index) {
            return Err(format!("incorrect element {index}"));
        }
    }
    Ok(())
}

fn validate_outputs(inputs: &Inputs, outputs: &[NdArray]) -> Result<(), String> {
    for (index, output) in outputs.iter().enumerate() {
        if output.shares_storage(&inputs.left)
            || output.shares_storage(&inputs.right)
            || outputs[..index]
                .iter()
                .any(|other| output.shares_storage(other))
        {
            return Err("live allocating outputs alias other storage".into());
        }
        check_values(output, inputs.size, |i| left_value(i) + right_value(i))?;
    }
    inputs.validate()
}

struct Stage {
    cycle: usize,
    position: usize,
    size: usize,
    batch: usize,
    allocation_before: Snapshot,
    allocation_after: Snapshot,
    release_before: Snapshot,
    release_after: Snapshot,
}

impl Stage {
    fn json(&self) -> Result<String, String> {
        Ok(format!(
            "{{\"cycle\":{},\"position\":{},\"size\":{},\"batch\":{},\"retainedOutputPayloadBytes\":{},\"correctnessPassed\":true,\"allocation\":{{\"before\":{},\"after\":{},\"delta\":{}}},\"release\":{{\"before\":{},\"after\":{},\"delta\":{}}}}}",
            self.cycle, self.position, self.size, self.batch, self.size * 8 * self.batch,
            self.allocation_before.json(), self.allocation_after.json(),
            self.allocation_after.difference(self.allocation_before)?.json(),
            self.release_before.json(), self.release_after.json(),
            self.release_after.difference(self.release_before)?.json(),
        ))
    }
}

fn observe_stage(inputs: &Inputs, batch: usize, counters: &Counters) -> Result<Stage, String> {
    inputs.validate()?;
    let mut outputs = Vec::with_capacity(batch);
    let allocation_before = counters.snapshot();
    for _ in 0..batch {
        outputs.push(black_box(inputs.add()?));
    }
    black_box(&outputs);
    let allocation_after = counters.snapshot();
    // Materialization for full validation allocates. It is deliberately between
    // observation windows, while every measured output is still alive.
    validate_outputs(inputs, &outputs)?;
    let release_before = counters.snapshot();
    outputs.clear();
    let release_after = counters.snapshot();
    inputs.validate()?;
    Ok(Stage {
        cycle: 0,
        position: 0,
        size: inputs.size,
        batch,
        allocation_before,
        allocation_after,
        release_before,
        release_after,
    })
}

fn collect(config: &Config) -> Result<Vec<Stage>, String> {
    let mut inputs = Vec::new();
    for &size in &config.sizes {
        if inputs.iter().any(|input: &Inputs| input.size == size) {
            continue;
        }
        inputs.push(Inputs::new(size)?);
    }
    // Validate persistent inputs without an allocating-add warmup: the first
    // observed stage must perform the first output-size transition itself.
    for input in &inputs {
        input.validate()?;
    }
    let mut stages = Vec::with_capacity(config.cycles * config.sizes.len());
    for cycle in 0..config.cycles {
        for (position, &size) in config.sizes.iter().enumerate() {
            let input = inputs
                .iter()
                .find(|input| input.size == size)
                .ok_or("missing input fixture")?;
            let mut stage = observe_stage(input, config.batch_for(size)?, &COUNTERS)?;
            stage.cycle = cycle;
            stage.position = position;
            stages.push(stage);
        }
    }
    Ok(stages)
}

fn run() -> Result<(), String> {
    let Some(config) = parse_args(std::env::args().skip(1))? else {
        println!("Usage: cargo run --locked --release -p ndarx-core --example pool_transitions -- [OPTIONS]\n\
            --size N          Ordered size; repeats allowed, up to 16 entries (default: 100000,1000000,100000)\n\
            --cycles N        Repeat the complete sequence 1..8 times (default: 2)\n\
            --batch N         Exact retained outputs per stage, 1..256 (default: auto within payload budget)\n\
            --budget-mib N    Per-stage output payload limit, 1..256 MiB (default: 32)\n\
            --help            Help only; no workloads\n\
            Distinct input pairs must fit 256 MiB in total. Counts are process-wide System\n\
            allocator requests, not timings or physical memory. Validation and holder\n\
            allocations are outside observation windows. Use release for product-like codegen.");
        return Ok(());
    };
    std::env::set_var("RAYON_NUM_THREADS", "1");
    #[cfg(feature = "parallel")]
    let threads = {
        rayon::ThreadPoolBuilder::new()
            .num_threads(1)
            .build_global()
            .map_err(|error| format!("cannot establish one-thread Rayon pool: {error}"))?;
        rayon::current_num_threads()
    };
    #[cfg(not(feature = "parallel"))]
    let threads = 0;
    let stages = collect(&config)?;
    let stage_json = stages
        .iter()
        .map(Stage::json)
        .collect::<Result<Vec<_>, _>>()?
        .join(",");
    let generated_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_millis();
    let sizes = config
        .sizes
        .iter()
        .map(usize::to_string)
        .collect::<Vec<_>>()
        .join(",");
    let batch = config
        .batch
        .map_or_else(|| "null".into(), |batch| batch.to_string());
    println!(
        "{{\"schemaVersion\":1,\"suite\":\"ndarx-core-pool-transitions\",\"diagnosticOnly\":true,\"generatedAtUnixMs\":{generated_at},\"debugAssertions\":{},\"parallelFeature\":{},\"rayonThreads\":{threads},\"counterScope\":\"process-wide\",\"sizes\":[{sizes}],\"cycles\":{},\"requestedBatch\":{batch},\"outputPayloadBudgetBytes\":{},\"distinctInputPayloadBytes\":{},\"maxDistinctInputPayloadBytes\":{MAX_INPUT_BYTES},\"contracts\":{{\"allocation\":\"core allocating add with all outputs alive; preallocated holder excluded\",\"release\":\"drop all output handles, including pool return or allocator deallocation; holder deallocation excluded\",\"preflight\":\"validated input pairs retained for the complete sequence; no add warmup, pool reset or arena; full output validation allocates typed scratch between allocation and release snapshots\",\"counters\":\"allocRequestedBytes includes alloc and alloc_zeroed requests; reallocRequestedBytes includes failed requests; succeeded bytes and failures are separate; snapshots use nontransactional atomic loads and can include other process threads\",\"memory\":\"deallocation and successful realloc old-layout bytes may belong to allocations predating the window; no live-byte, RSS or physical-peak inference; pool capacity, staging and validation allocations are outside payload bounds\"}},\"stages\":[{stage_json}]}}",
        cfg!(debug_assertions), cfg!(feature = "parallel"), config.cycles,
        config.budget_bytes, config.input_payload_bytes()?,
    );
    Ok(())
}

fn main() {
    if let Err(error) = run() {
        eprintln!("pool_transitions: {error}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(args: &[&str]) -> Result<Option<Config>, String> {
        parse_args(args.iter().map(|value| (*value).to_owned()))
    }

    #[test]
    fn counter_deltas_reject_wraparound() -> Result<(), String> {
        let before = Snapshot([7; COUNTER_NAMES.len()]);
        assert_eq!(
            before.difference(before)?,
            Snapshot([0; COUNTER_NAMES.len()])
        );
        for (index, name) in COUNTER_NAMES.iter().enumerate() {
            let mut after = Snapshot([9; COUNTER_NAMES.len()]);
            after.0[index] = 6;
            assert_eq!(
                after.difference(before).err(),
                Some(format!("allocator counter {name} wrapped"))
            );
        }
        Ok(())
    }

    #[test]
    fn ordered_repeats_and_every_cli_limit_are_explicit() -> Result<(), String> {
        assert_eq!(parse(&[])?, Some(Config::default()));
        assert_eq!(parse(&["--help"])?, None);
        let repeated = parse(&[
            "--size", "17", "--size", "17", "--batch", "3", "--cycles", "8",
        ])?
        .ok_or("missing config")?;
        assert_eq!(repeated.sizes, vec![17, 17]);
        assert_eq!(repeated.input_payload_bytes()?, 17 * 16);
        assert_eq!(repeated.batch_for(17)?, 3);
        assert_eq!(Config::default().batch_for(100_000)?, 41);
        assert_eq!(Config::default().batch_for(1_000_000)?, 4);
        for args in [
            vec!["--size", "0"],
            vec!["--size", "18446744073709551615"],
            vec!["--size", "+1"],
            vec!["--cycles", "9"],
            vec!["--batch", "257"],
            vec!["--budget-mib", "257"],
            vec!["--batch", "41"],
            vec!["--size", "1000000", "--budget-mib", "1"],
            vec![
                "--size",
                "8388608",
                "--size",
                "8388609",
                "--budget-mib",
                "256",
            ],
            vec!["--cycles", "1", "--cycles", "2"],
            vec!["--size"],
            vec!["--help", "--size", "1"],
            vec!["--unknown"],
        ] {
            assert!(parse(&args).is_err(), "accepted {args:?}");
        }
        let too_many: Vec<String> = (0..17)
            .flat_map(|_| ["--size".to_owned(), "1".to_owned()])
            .collect();
        assert!(parse_args(too_many).is_err());
        Ok(())
    }

    #[test]
    fn real_system_calls_preserve_data_and_count_old_lifetimes() -> Result<(), String> {
        let counters = Counters::new();
        let allocator = CountingSystem(&counters);
        let original = Layout::from_size_align(32, 8).map_err(|error| error.to_string())?;
        let resized_layout = Layout::from_size_align(64, 8).map_err(|error| error.to_string())?;
        // SAFETY: every non-null allocation is accessed only within its valid
        // layout and released exactly once through the same System wrapper.
        unsafe {
            let pointer = allocator.alloc(original);
            if pointer.is_null() {
                return Err("test allocation failed".into());
            }
            pointer.write_bytes(0x35, original.size());
            let resized = allocator.realloc(pointer, original, resized_layout.size());
            if resized.is_null() {
                allocator.dealloc(pointer, original);
                return Err("test realloc failed".into());
            }
            assert!(std::slice::from_raw_parts(resized, original.size())
                .iter()
                .all(|&byte| byte == 0x35));
            let before_drop = counters.snapshot();
            allocator.dealloc(resized, resized_layout);
            let released = counters.snapshot().difference(before_drop)?;
            assert_eq!(
                released.0[3], 0,
                "old allocations need not appear in this window"
            );
            assert_eq!(released.0[10], 1);
            assert_eq!(released.0[11], 64);
            let zeroed = allocator.alloc_zeroed(original);
            if zeroed.is_null() {
                return Err("test zeroed allocation failed".into());
            }
            assert!(std::slice::from_raw_parts(zeroed, original.size())
                .iter()
                .all(|&byte| byte == 0));
            allocator.dealloc(zeroed, original);
        }
        assert_eq!(
            counters.snapshot().0,
            [1, 1, 64, 64, 0, 1, 64, 64, 32, 0, 2, 96]
        );
        Ok(())
    }

    #[test]
    fn ordered_stage_counts_preserve_live_outputs_and_inputs() -> Result<(), String> {
        let config = Config {
            sizes: vec![17, 33, 17],
            cycles: 2,
            batch: Some(3),
            budget_bytes: MIB,
        };
        let stages = collect(&config)?;
        assert_eq!(stages.len(), 6);
        assert_eq!(
            stages.iter().map(|stage| stage.size).collect::<Vec<_>>(),
            vec![17, 33, 17, 17, 33, 17]
        );
        for (index, stage) in stages.iter().enumerate() {
            assert_eq!(stage.batch, 3);
            assert_eq!(stage.cycle, index / 3);
            assert_eq!(stage.position, index % 3);
            let allocated = stage.allocation_after.difference(stage.allocation_before)?;
            let released = stage.release_after.difference(stage.release_before)?;
            assert!(allocated.0[0] >= 3);
            assert!(released.0[10] >= 3);
            assert!(stage.json()?.contains("\"correctnessPassed\":true"));
        }
        Ok(())
    }

    #[test]
    fn pooled_size_transitions_preserve_stage_and_ownership_contracts() -> Result<(), String> {
        let config = Config {
            sizes: vec![1024, 4096, 1024],
            cycles: 2,
            batch: Some(12),
            budget_bytes: MIB,
        };
        let stages = collect(&config)?;
        assert_eq!(stages.len(), 6);
        for (index, stage) in stages.iter().enumerate() {
            assert_eq!(stage.cycle, index / 3);
            assert_eq!(stage.position, index % 3);
            assert_eq!(stage.size, config.sizes[index % 3]);
            assert_eq!(stage.batch, 12);
            // Concurrent test threads can contribute allocator traffic. Check
            // the observation contract, not an exact pool-hit or byte count.
            stage.allocation_after.difference(stage.allocation_before)?;
            stage.release_after.difference(stage.release_before)?;
            assert!(stage.json()?.contains("\"correctnessPassed\":true"));
        }
        Ok(())
    }
}
