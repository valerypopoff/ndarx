//! Bounded logical-address diagnostic for the preallocated core Add path.
//!
//! Run with `cargo run --release -p ndarx-core --example preallocated_layout -- --help`.
//! This changes only fixture placement, not the allocator or numerical kernel.
//! Pointer residues describe setup, not hardware counters or a causal diagnosis.

use ndarx_core::flags::ArrayFlags;
use ndarx_core::ufunc::{binary_ufunc_into, BinaryOp};
use ndarx_core::{DType, NdArray};
use std::hint::black_box;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const PAGE: usize = 4096;
const GUARD: usize = 64;
const SENTINEL: u8 = 0xa5;
const MAX_SIZE: usize = 249_999;
const MAX_BATCH_OPERATIONS: usize = 256;
const MAX_BATCHES: usize = 100_000;
const MAX_OPERATIONS: usize = 1_000_000;
const WARMUP_OPERATIONS: usize = 3;
const ROLES: [&str; 3] = ["left", "right", "out"];
const POINTER_PAIRS: [[usize; 2]; 3] = [[0, 1], [0, 2], [1, 2]];
const BASELINE_RESIDUES: [[usize; 3]; 6] = [
    [0, 0, 0],
    [0, 0, 8],
    [0, 0, 32],
    [0, 0, 64],
    [0, 0, 2048],
    [0, 2048, 0],
];
const OFFSET_RESIDUES: [[usize; 3]; 6] = [
    [0, 0, 16],
    [0, 0, 24],
    [8, 16, 0],
    [24, 8, 0],
    [8, 24, 16],
    [16, 8, 24],
];
// A six-treatment Williams cycle. Within each cycle every treatment occupies
// every position once, and every directed pair occurs once within a round.
// Between-round transitions are not included in that carryover guarantee.
const ORDERS: [[usize; 6]; 6] = [
    [0, 1, 5, 2, 4, 3],
    [1, 2, 0, 3, 5, 4],
    [2, 3, 1, 4, 0, 5],
    [3, 4, 2, 5, 1, 0],
    [4, 5, 3, 0, 2, 1],
    [5, 0, 4, 1, 3, 2],
];

#[derive(Clone, Copy, Debug, PartialEq)]
enum LayoutSet {
    Baseline,
    Offsets,
}

impl LayoutSet {
    fn name(self) -> &'static str {
        match self {
            Self::Baseline => "baseline",
            Self::Offsets => "offsets",
        }
    }

    fn residues(self) -> &'static [[usize; 3]; 6] {
        match self {
            Self::Baseline => &BASELINE_RESIDUES,
            Self::Offsets => &OFFSET_RESIDUES,
        }
    }
}

#[derive(Debug, PartialEq)]
struct Config {
    sizes: Vec<usize>,
    prepare_size: Option<usize>,
    rounds: usize,
    target_ms: u64,
    layout_set: LayoutSet,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            sizes: vec![1_000, 100_000],
            prepare_size: None,
            rounds: 12,
            target_ms: 20,
            layout_set: LayoutSet::Baseline,
        }
    }
}

fn parse_args(args: impl IntoIterator<Item = String>) -> Result<Option<Config>, String> {
    let mut config = Config::default();
    let mut sizes = Vec::new();
    let mut seen = Vec::new();
    let mut args = args.into_iter();
    while let Some(flag) = args.next() {
        if flag == "--help" {
            if !seen.is_empty() || !sizes.is_empty() || args.next().is_some() {
                return Err("--help must be used alone".into());
            }
            return Ok(None);
        }
        if ![
            "--size",
            "--prepare-size",
            "--rounds",
            "--target-ms",
            "--layout-set",
        ]
        .contains(&flag.as_str())
        {
            return Err(format!("unknown argument: {flag}"));
        }
        if flag != "--size" && seen.contains(&flag) {
            return Err(format!("duplicate option: {flag}"));
        }
        let raw = args.next().ok_or_else(|| format!("{flag} needs a value"))?;
        if flag == "--layout-set" {
            config.layout_set = match raw.as_str() {
                "baseline" => LayoutSet::Baseline,
                "offsets" => LayoutSet::Offsets,
                _ => return Err("--layout-set must be baseline or offsets".into()),
            };
            seen.push(flag);
            continue;
        }
        if raw.is_empty() || !raw.bytes().all(|byte| byte.is_ascii_digit()) {
            return Err(format!("{flag} needs a positive decimal integer"));
        }
        let value: usize = raw.parse().map_err(|_| format!("{flag} is too large"))?;
        match flag.as_str() {
            "--size"
                if (1..=MAX_SIZE).contains(&value)
                    && sizes.len() < 4
                    && !sizes.contains(&value) =>
            {
                sizes.push(value);
            }
            "--size" => {
                return Err(format!(
                    "at most four distinct --size values in 1..={MAX_SIZE} are allowed"
                ));
            }
            "--prepare-size" if (1..=MAX_SIZE).contains(&value) => {
                config.prepare_size = Some(value);
            }
            "--prepare-size" => {
                return Err(format!("--prepare-size must be in 1..={MAX_SIZE}"));
            }
            "--rounds" if (6..=60).contains(&value) && value.is_multiple_of(ORDERS.len()) => {
                config.rounds = value;
            }
            "--target-ms" if (1..=1_000).contains(&value) => config.target_ms = value as u64,
            "--rounds" => return Err("--rounds must be a multiple of six in 6..=60".into()),
            _ => return Err("--target-ms must be in 1..=1000".into()),
        }
        seen.push(flag);
    }
    if !sizes.is_empty() {
        config.sizes = sizes;
    }
    Ok(Some(config))
}

#[derive(Clone, Copy)]
struct Placement {
    capacity: usize,
    backing_len: usize,
    offset: usize,
    logical_bytes: usize,
    // Only residues and relative distances are serialized, never this address.
    logical_pointer: usize,
}

struct Fixture {
    array: NdArray,
    placement: Placement,
}

#[cfg(test)]
std::thread_local! {
    static FIXTURE_COUNTS: std::cell::Cell<(usize, usize)> = const { std::cell::Cell::new((0, 0)) };
}

#[cfg(test)]
impl Drop for Fixture {
    fn drop(&mut self) {
        FIXTURE_COUNTS.with(|counts| {
            let (live, peak) = counts.get();
            counts.set((live - 1, peak));
        });
    }
}

struct Layout {
    arrays: [Fixture; 3],
    lock_order: [usize; 3],
}

fn logical_offset(base_residue: usize, requested_residue: usize) -> Result<usize, String> {
    if base_residue >= PAGE || requested_residue >= PAGE || !requested_residue.is_multiple_of(8) {
        return Err("invalid placement residue".into());
    }
    Ok(GUARD + (requested_residue + PAGE - (base_residue + GUARD) % PAGE) % PAGE)
}

fn expected_value(role: usize, index: usize, added: bool) -> f64 {
    match role {
        0 => index as f64,
        1 => index as f64 + 1.0,
        _ if added => index as f64 * 2.0 + 1.0,
        _ => 0.0,
    }
}

fn fixture(size: usize, residue: usize, role: usize) -> Result<Fixture, String> {
    if !(1..=MAX_SIZE).contains(&size) || role >= ROLES.len() {
        return Err("invalid fixture size or role".into());
    }
    let logical_bytes = size * 8;
    // Both guards are nonempty. At most PAGE - 1 extra bytes select any residue
    // without reallocating, retyping ownership, or relying on Vec<u8> alignment.
    let mut bytes = vec![SENTINEL; logical_bytes + 2 * GUARD + PAGE - 1];
    let base_residue = bytes.as_ptr() as usize % PAGE;
    let offset = logical_offset(base_residue, residue)?;
    for (index, element) in bytes[offset..offset + logical_bytes]
        .chunks_exact_mut(8)
        .enumerate()
    {
        element.copy_from_slice(&expected_value(role, index, false).to_ne_bytes());
    }
    let placement = Placement {
        capacity: bytes.capacity(),
        backing_len: bytes.len(),
        offset,
        logical_bytes,
        logical_pointer: (bytes.as_ptr() as usize)
            .checked_add(offset)
            .ok_or("logical pointer overflow")?,
    };
    if placement.logical_pointer % PAGE != residue || !placement.logical_pointer.is_multiple_of(8) {
        return Err("logical placement did not meet the requested residue".into());
    }
    let owner = Arc::new(bytes);
    if Arc::strong_count(&owner) != 1 || Arc::weak_count(&owner) != 0 {
        return Err("fixture must have sole byte ownership before construction".into());
    }
    // IntoSharedBuffer unwraps this sole Arc<Vec<u8>>, then SharedBuffer::new
    // stores that Vec unchanged. Thus these setup residues survive the checked
    // constructor; snapshot_buffer would copy and cannot remeasure the address.
    let array = NdArray::from_raw_parts(
        owner,
        vec![size],
        vec![8],
        offset,
        DType::Float64,
        ArrayFlags::new_c_owned(&[size]),
    )
    .map_err(|error| error.to_string())?;
    #[cfg(test)]
    FIXTURE_COUNTS.with(|counts| {
        let (live, peak) = counts.get();
        counts.set((live + 1, peak.max(live + 1)));
    });
    Ok(Fixture { array, placement })
}

fn data_placement(pointers: [usize; 3]) -> ([usize; 3], [usize; 3]) {
    let mut order = [0, 1, 2];
    order.sort_unstable_by_key(|&role| pointers[role]);
    let distances = POINTER_PAIRS.map(|[a, b]| pointers[a].abs_diff(pointers[b]));
    (order, distances)
}

fn data_distances_json(distances: [usize; 3]) -> String {
    POINTER_PAIRS
        .iter()
        .zip(distances)
        .map(|(&[a, b], distance)| {
            // A usize distance need not fit JSON consumers' exact integer range.
            format!(
                "{{\"roles\":[\"{}\",\"{}\"],\"absoluteDistanceBytes\":\"{distance}\"}}",
                ROLES[a], ROLES[b]
            )
        })
        .collect::<Vec<_>>()
        .join(",")
}

fn layouts(size: usize, layout_set: LayoutSet) -> Result<Vec<Layout>, String> {
    layout_set
        .residues()
        .iter()
        .map(|residues| {
            let arrays = [
                fixture(size, residues[0], 0)?,
                fixture(size, residues[1], 1)?,
                fixture(size, residues[2], 2)?,
            ];
            let mut lock_order = [0, 1, 2];
            lock_order.sort_unstable_by_key(|&role| arrays[role].array.storage_id());
            Ok(Layout { arrays, lock_order })
        })
        .collect()
}

fn validate_bytes(
    bytes: &[u8],
    placement: Placement,
    size: usize,
    role: usize,
    added: bool,
) -> Result<(), String> {
    let end = placement.offset + placement.logical_bytes;
    if bytes.len() != placement.backing_len
        || placement.logical_bytes != size * 8
        || placement.offset < GUARD
        || end > bytes.len().saturating_sub(GUARD)
    {
        return Err("backing bounds or padding changed".into());
    }
    if bytes[..placement.offset]
        .iter()
        .chain(bytes[end..].iter())
        .any(|&byte| byte != SENTINEL)
    {
        return Err("sentinel padding was modified".into());
    }
    for (index, element) in bytes[placement.offset..end].chunks_exact(8).enumerate() {
        let actual = f64::from_ne_bytes(element.try_into().map_err(|_| "invalid element width")?);
        if actual.to_bits() != expected_value(role, index, added).to_bits() {
            return Err(format!("{} value mismatch at index {index}", ROLES[role]));
        }
    }
    Ok(())
}

fn validate(
    layouts: &[Layout],
    layout_set: LayoutSet,
    size: usize,
    added: bool,
) -> Result<(), String> {
    let residues = layout_set.residues();
    if layouts.len() != residues.len() {
        return Err("missing live fixtures".into());
    }
    let mut ids = Vec::with_capacity(residues.len() * ROLES.len());
    for (case, layout) in layouts.iter().enumerate() {
        let mut observed_order = [0, 1, 2];
        observed_order.sort_unstable_by_key(|&role| layout.arrays[role].array.storage_id());
        if observed_order != layout.lock_order {
            return Err("storage lock order changed".into());
        }
        for (role, fixture) in layout.arrays.iter().enumerate() {
            let array = &fixture.array;
            if array.dtype() != DType::Float64
                || array.shape() != [size]
                || array.strides_bytes() != [8]
                || !array.is_c_contiguous()
                || array.offset() != fixture.placement.offset
                || fixture.placement.logical_pointer % PAGE != residues[case][role]
            {
                return Err("unexpected dtype, shape, contiguity, offset or setup residue".into());
            }
            if ids.contains(&array.storage_id()) {
                return Err("fixtures must have 18 distinct live storage owners".into());
            }
            ids.push(array.storage_id());
            validate_bytes(
                &array.snapshot_buffer(),
                fixture.placement,
                size,
                role,
                added,
            )?;
        }
    }
    Ok(())
}

fn add(layout: &Layout) -> Result<(), String> {
    binary_ufunc_into(
        BinaryOp::Add,
        black_box(&layout.arrays[0].array),
        black_box(&layout.arrays[1].array),
        black_box(&layout.arrays[2].array),
    )
    .map_err(|error| error.to_string())
}

fn prepare_layouts(size: usize, layout_set: LayoutSet) -> Result<Vec<Layout>, String> {
    let layouts = layouts(size, layout_set)?;
    validate(&layouts, layout_set, size, false)?;
    for layout in &layouts {
        for _ in 0..WARMUP_OPERATIONS {
            add(layout)?;
        }
    }
    validate(&layouts, layout_set, size, true)?;
    Ok(layouts)
}

fn prepare_size(size: usize, layout_set: LayoutSet) -> Result<(), String> {
    // Destruction finishes before measured fixtures are allocated. This does
    // not reset allocator/TLS state or mimic a timed size's report allocation.
    drop(prepare_layouts(size, layout_set)?);
    Ok(())
}

fn batch_operations(size: usize) -> usize {
    (262_144 / size).clamp(1, MAX_BATCH_OPERATIONS)
}

struct Sample {
    round: usize,
    position: usize,
    case: usize,
    operations: usize,
    batches: usize,
    timed_ns: u128,
    wall_ns: u128,
    target_reached: bool,
}

fn measure(layout: &Layout, batch: usize, target: Duration) -> Result<Sample, String> {
    let wall_start = Instant::now();
    let mut timed = Duration::ZERO;
    let mut batches = 0;
    let mut operations = 0;
    while wall_start.elapsed() < target && batches < MAX_BATCHES && operations < MAX_OPERATIONS {
        let count = batch.min(MAX_OPERATIONS - operations);
        let start = Instant::now();
        for _ in 0..count {
            add(layout)?;
        }
        timed += start.elapsed();
        batches += 1;
        operations += count;
    }
    let wall = wall_start.elapsed();
    if operations == 0 || timed.is_zero() {
        return Err("no measurable operations completed".into());
    }
    Ok(Sample {
        round: 0,
        position: 0,
        case: 0,
        operations,
        batches,
        timed_ns: timed.as_nanos(),
        wall_ns: wall.as_nanos(),
        target_reached: wall >= target,
    })
}

fn median(values: &mut [f64]) -> f64 {
    values.sort_by(f64::total_cmp);
    let middle = values.len() / 2;
    if values.len().is_multiple_of(2) {
        (values[middle - 1] + values[middle]) / 2.0
    } else {
        values[middle]
    }
}

fn report_size(config: &Config, size: usize) -> Result<String, String> {
    let residues = config.layout_set.residues();
    // All 18 fixtures are live before any warmup or sample. Full backing-byte
    // snapshots, input/output checks, and report construction stay outside time.
    let layouts = prepare_layouts(size, config.layout_set)?;
    let batch = batch_operations(size);
    let mut samples = Vec::with_capacity(config.rounds * residues.len());
    for round in 0..config.rounds {
        for (position, &case) in ORDERS[round % ORDERS.len()].iter().enumerate() {
            let mut sample = measure(
                &layouts[case],
                batch,
                Duration::from_millis(config.target_ms),
            )?;
            sample.round = round;
            sample.position = position;
            sample.case = case;
            samples.push(sample);
        }
    }
    validate(&layouts, config.layout_set, size, true)?;
    let cases = layouts.iter().enumerate().map(|(case, layout)| {
        let placements = layout.arrays.iter().enumerate().map(|(role, fixture)| {
            let p = fixture.placement;
            format!("{{\"role\":\"{}\",\"capacityBytesAtSetup\":{},\"backingLengthBytes\":{},\"logicalOffsetBytes\":{},\"logicalBytes\":{},\"logicalPointerMod64AtSetup\":{},\"logicalPointerMod4096AtSetup\":{},\"logicalPointerMod65536AtSetup\":{},\"logicalPointerMod2097152AtSetup\":{}}}",
                ROLES[role], p.capacity, p.backing_len, p.offset, p.logical_bytes, p.logical_pointer % 64, p.logical_pointer % PAGE,
                p.logical_pointer % 65_536, p.logical_pointer % 2_097_152)
        }).collect::<Vec<_>>().join(",");
        let order = layout.lock_order.iter().map(|&role| format!("\"{}\"", ROLES[role])).collect::<Vec<_>>().join(",");
        let (data_order, distances) = data_placement(layout.arrays.each_ref().map(|fixture| fixture.placement.logical_pointer));
        let data_order = data_order.iter().map(|&role| format!("\"{}\"", ROLES[role])).collect::<Vec<_>>().join(",");
        let distances = data_distances_json(distances);
        format!("{{\"case\":{case},\"requestedResiduesMod4096\":{:?},\"storageLockOrder\":[{order}],\"dataPointerOrderAtSetup\":[{data_order}],\"dataPointerDistancesAtSetup\":[{distances}],\"placements\":[{placements}]}}", residues[case])
    }).collect::<Vec<_>>().join(",");
    let raw = samples.iter().map(|s| format!(
        "{{\"round\":{},\"position\":{},\"case\":{},\"operations\":{},\"batches\":{},\"timedNs\":{},\"wallNs\":{},\"targetReached\":{}}}",
        s.round, s.position, s.case, s.operations, s.batches, s.timed_ns, s.wall_ns, s.target_reached,
    )).collect::<Vec<_>>().join(",");
    let summaries = (0..residues.len()).map(|case| {
        let mut values: Vec<f64> = samples.iter().filter(|s| s.case == case)
            .map(|s| s.timed_ns as f64 / s.operations as f64).collect();
        let center = median(&mut values);
        let mut deviations: Vec<f64> = values.iter().map(|value| (value - center).abs()).collect();
        let mad = median(&mut deviations);
        format!("{{\"case\":{case},\"medianNsPerOp\":{center},\"madNsPerOp\":{mad},\"madPercent\":{}}}", mad / center * 100.0)
    }).collect::<Vec<_>>().join(",");
    Ok(format!(
        "{{\"size\":{size},\"batchOperations\":{batch},\"simultaneousLiveArrays\":18,\"correctnessPassed\":true,\"cases\":[{cases}],\"samples\":[{raw}],\"summaries\":[{summaries}]}}"
    ))
}

fn run() -> Result<(), String> {
    let Some(config) = parse_args(std::env::args().skip(1))? else {
        println!(
            "Usage: cargo run --release -p ndarx-core --example preallocated_layout -- [OPTIONS]\n\
            --size N          Up to four distinct sizes in 1..249999 (default: 1000, 100000)\n\
            --prepare-size N  One untimed fixture preparation in 1..249999 before measured sizes\n\
            --rounds N        6..60, multiple of six (default: 12)\n\
            --target-ms N     1..1000 ms wall target per layout/round (default: 20)\n\
            --layout-set NAME baseline or offsets (default: baseline)\n\
            --help            Show this help, used alone\n\
            Each set has six input/output logical-pointer residue triplets. Baseline\n\
            preserves the original placements; offsets adds output residues 16/24\n\
            and independently shifted inputs. Both sets use complete Williams\n\
            cycles. Optional preparation constructs all 18 fixtures, validates, runs three\n\
            adds per layout, validates and drops them; no timed loop or report formatting.\n\
            It changes process history without resetting allocator/TLS state.\n\
            Core Add, loop and black-box overhead are timed; fixture construction,\n\
            validation and destruction are excluded. Targets are checked between bounded\n\
            batches, not enforced as timeouts. JSON appears only after all sizes pass.\n\
            Virtual distances use exact decimal strings; residues are integers.\n\
            This is diagnostic only: no allocator/RSS measurement, protected regression\n\
            eligibility, in-process CPU pinning, physical page guarantee, or hardware-cause claim."
        );
        return Ok(());
    };
    if cfg!(debug_assertions) {
        return Err("timing requires a release build; use cargo run --release".into());
    }
    // No fixtures or worker pool exist yet in this standalone process.
    std::env::set_var("RAYON_NUM_THREADS", "1");
    #[cfg(feature = "parallel")]
    let observed_threads = {
        rayon::ThreadPoolBuilder::new()
            .num_threads(1)
            .build_global()
            .map_err(|error| format!("cannot establish one-thread Rayon pool: {error}"))?;
        rayon::current_num_threads()
    };
    #[cfg(not(feature = "parallel"))]
    let observed_threads = 0;
    #[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
    let runtime_avx2_available = std::is_x86_feature_detected!("avx2");
    #[cfg(not(any(target_arch = "x86", target_arch = "x86_64")))]
    let runtime_avx2_available = false;
    let started_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_millis();
    if let Some(size) = config.prepare_size {
        prepare_size(size, config.layout_set)?;
    }
    let reports = config
        .sizes
        .iter()
        .map(|&size| report_size(&config, size))
        .collect::<Result<Vec<_>, _>>()?;
    println!(
        "{{\"schemaVersion\":1,\"suite\":\"ndarx-core-preallocated-layout\",\"diagnosticOnly\":true,\"startedAtUnixMs\":{started_at},\"debugAssertions\":false,\"parallelFeature\":{},\"rayonThreads\":{observed_threads},\"architecture\":\"{}\",\"os\":\"{}\",\"runtimeAvx2Available\":{runtime_avx2_available},\"layoutSet\":\"{}\",\"prepareSize\":{},\"rounds\":{},\"completeCounterbalance\":true,\"targetMs\":{},\"warmupOperationsPerLayout\":{WARMUP_OPERATIONS},\"maxBatchOperations\":{MAX_BATCH_OPERATIONS},\"maxBatchesPerSample\":{MAX_BATCHES},\"maxOperationsPerSample\":{MAX_OPERATIONS},\"contracts\":{{\"preparation\":\"prepareSize null means none; otherwise all six layouts (18 fixtures) of the selected set are constructed and fully validated, receive three Add warmups per layout, are fully validated again and dropped before measured fixtures are allocated; no timed loop or per-size report formatting; allocator/TLS state is not reset\",\"timing\":\"core binary_ufunc_into Add plus loop and black-box overhead; setup, validation and destruction excluded\",\"placement\":\"residues and relative data-pointer distances/order derive from virtual logical pointers captured before sole-owner checked byte-storage construction; distances are exact decimal strings; no absolute addresses, physical-page or hardware-cause inference\",\"ownership\":\"18 distinct byte-owned fixtures live throughout each size; full logical bytes and sentinel padding checked before warmup, after warmup, and after timing\",\"order\":\"complete six-round Williams cycles; positions and within-round directed pairs balanced; storage lock order recorded separately from data-pointer order\",\"limits\":\"wall target checked between bounded batches; targetReached exposes caps; no in-process CPU pinning, allocator or RSS instrumentation; not protected regression evidence\"}},\"sizes\":[{}]}}",
        cfg!(feature = "parallel"), std::env::consts::ARCH, std::env::consts::OS,
        config.layout_set.name(), config.prepare_size.map_or_else(|| "null".to_owned(), |size| size.to_string()),
        config.rounds, config.target_ms, reports.join(","),
    );
    Ok(())
}

fn main() {
    if let Err(error) = run() {
        eprintln!("preallocated_layout: {error}");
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
    fn cli_accepts_only_bounded_complete_cycles() -> Result<(), String> {
        assert_eq!(parse(&[])?, Some(Config::default()));
        assert_eq!(parse(&["--help"])?, None);
        assert_eq!(
            parse(&[
                "--size",
                "1",
                "--size",
                "249999",
                "--rounds",
                "60",
                "--target-ms",
                "1000"
            ])?
            .ok_or("missing config")?,
            Config {
                sizes: vec![1, MAX_SIZE],
                prepare_size: None,
                rounds: 60,
                target_ms: 1000,
                layout_set: LayoutSet::Baseline,
            }
        );
        for args in [
            vec!["--size", "0"],
            vec!["--size", "250000"],
            vec!["--size", "1", "--size", "1"],
            vec![
                "--size", "1", "--size", "2", "--size", "3", "--size", "4", "--size", "5",
            ],
            vec!["--rounds", "1"],
            vec!["--rounds", "7"],
            vec!["--rounds", "66"],
            vec!["--rounds", "6", "--rounds", "12"],
            vec!["--target-ms", "0"],
            vec!["--target-ms", "1001"],
            vec!["--target-ms", "1", "--target-ms", "2"],
            vec!["--layout-set"],
            vec!["--layout-set", ""],
            vec!["--layout-set", "other"],
            vec!["--layout-set", "1"],
            vec!["--layout-set", "baseline", "--layout-set", "baseline"],
            vec!["--layout-set", "baseline", "--layout-set", "offsets"],
            vec!["--layout-set", "offsets", "--help"],
            vec!["--help", "--layout-set", "offsets"],
            vec!["--size", "+1"],
            vec!["--size", "1e3"],
            vec!["--size", "1.0"],
            vec!["--size", "184467440737095516160"],
            vec!["--size", ""],
            vec!["--size"],
            vec!["--help", "--size", "1"],
            vec!["--size", "1", "--help"],
            vec!["--unknown"],
        ] {
            assert!(parse(&args).is_err(), "accepted {args:?}");
        }
        Ok(())
    }

    #[test]
    fn layout_selection_preserves_baseline_and_other_options() -> Result<(), String> {
        assert_eq!(
            parse(&["--layout-set", "baseline"])?,
            Some(Config::default())
        );
        let offsets = parse(&[
            "--size",
            "9",
            "--layout-set",
            "offsets",
            "--rounds",
            "6",
            "--target-ms",
            "1",
        ])?
        .ok_or("missing offsets config")?;
        assert_eq!(
            offsets,
            Config {
                sizes: vec![9],
                prepare_size: None,
                rounds: 6,
                target_ms: 1,
                layout_set: LayoutSet::Offsets,
            }
        );
        assert_eq!(LayoutSet::Baseline.name(), "baseline");
        assert_eq!(LayoutSet::Offsets.name(), "offsets");
        assert_eq!(
            LayoutSet::Baseline.residues(),
            &[
                [0, 0, 0],
                [0, 0, 8],
                [0, 0, 32],
                [0, 0, 64],
                [0, 0, 2048],
                [0, 2048, 0],
            ]
        );
        assert_eq!(
            LayoutSet::Offsets.residues(),
            &[
                [0, 0, 16],
                [0, 0, 24],
                [8, 16, 0],
                [24, 8, 0],
                [8, 24, 16],
                [16, 8, 24],
            ]
        );
        Ok(())
    }

    #[test]
    fn preparation_is_optional_bounded_and_singleton() -> Result<(), String> {
        for size in [1, MAX_SIZE] {
            let config = parse_args([
                "--prepare-size".to_owned(),
                size.to_string(),
                "--layout-set".to_owned(),
                "offsets".to_owned(),
            ])?
            .ok_or("missing preparation config")?;
            assert_eq!(config.prepare_size, Some(size));
            assert_eq!(config.sizes, Config::default().sizes);
            assert_eq!(config.layout_set, LayoutSet::Offsets);
        }
        let config = parse(&["--size", "17", "--prepare-size", "17"])?
            .ok_or("missing same-size preparation config")?;
        assert_eq!(config.sizes, [17]);
        assert_eq!(config.prepare_size, Some(17));
        for args in [
            vec!["--prepare-size"],
            vec!["--prepare-size", ""],
            vec!["--prepare-size", "0"],
            vec!["--prepare-size", "250000"],
            vec!["--prepare-size", "+1"],
            vec!["--prepare-size", "1.0"],
            vec!["--prepare-size", "184467440737095516160"],
            vec!["--prepare-size", "17", "--prepare-size", "17"],
            vec!["--prepare-size", "17", "--prepare-size", "19"],
            vec!["--prepare-size", "17", "--help"],
            vec!["--help", "--prepare-size", "17"],
        ] {
            assert!(parse(&args).is_err(), "accepted {args:?}");
        }
        Ok(())
    }

    #[test]
    fn preparation_validates_and_releases_all_fixtures() -> Result<(), String> {
        for layout_set in [LayoutSet::Baseline, LayoutSet::Offsets] {
            for size in [1, 17, 1000] {
                FIXTURE_COUNTS.with(|counts| counts.set((0, 0)));
                prepare_size(size, layout_set)?;
                assert_eq!(FIXTURE_COUNTS.with(std::cell::Cell::get), (0, 18));
            }
        }
        FIXTURE_COUNTS.with(|counts| counts.set((0, 0)));
        assert!(prepare_size(0, LayoutSet::Baseline).is_err());
        assert!(prepare_size(MAX_SIZE + 1, LayoutSet::Baseline).is_err());
        assert_eq!(FIXTURE_COUNTS.with(std::cell::Cell::get), (0, 0));
        Ok(())
    }

    #[test]
    fn relative_data_placement_is_ordered_and_overflow_safe() {
        for order in [
            [0, 1, 2],
            [0, 2, 1],
            [1, 0, 2],
            [1, 2, 0],
            [2, 0, 1],
            [2, 1, 0],
        ] {
            let mut pointers = [0; 3];
            for (rank, &role) in order.iter().enumerate() {
                pointers[role] = 65_536 + rank * 2_097_152 + role * 8;
            }
            let (observed, distances) = data_placement(pointers);
            assert_eq!(observed, order);
            for (&[a, b], distance) in POINTER_PAIRS.iter().zip(distances) {
                assert_eq!(
                    distance,
                    pointers[a].max(pointers[b]) - pointers[a].min(pointers[b])
                );
            }
            for (role, pointer) in pointers.iter().enumerate() {
                assert_eq!(pointer % 65_536, role * 8);
                assert_eq!(pointer % 2_097_152, 65_536 + role * 8);
            }
        }
        assert_eq!(
            data_placement([usize::MAX, 0, 8]),
            ([1, 2, 0], [usize::MAX, usize::MAX - 8, 8])
        );
        let encoded = data_distances_json([usize::MAX, 8, 16]);
        assert!(encoded.contains(&format!("\"absoluteDistanceBytes\":\"{}\"", usize::MAX)));
        assert!(encoded.contains("\"roles\":[\"left\",\"out\"],\"absoluteDistanceBytes\":\"8\""));
        assert!(encoded.contains("\"roles\":[\"right\",\"out\"],\"absoluteDistanceBytes\":\"16\""));
    }

    #[test]
    fn williams_cycle_balances_positions_and_directed_pairs() {
        let mut pairs = [[0; 6]; 6];
        for order in ORDERS {
            let mut sorted = order;
            sorted.sort_unstable();
            assert_eq!(sorted, [0, 1, 2, 3, 4, 5]);
            for pair in order.windows(2) {
                pairs[pair[0]][pair[1]] += 1;
            }
        }
        for case in 0..6 {
            for position in 0..6 {
                assert_eq!(
                    ORDERS
                        .iter()
                        .filter(|order| order[position] == case)
                        .count(),
                    1
                );
                assert_eq!(pairs[case][position], usize::from(case != position));
            }
        }
    }

    #[test]
    fn every_possible_byte_alignment_has_bounded_guarded_placement() -> Result<(), String> {
        for base in 0..PAGE {
            for residue in [0, 8, 16, 24, 32, 64, 2048] {
                let offset = logical_offset(base, residue)?;
                assert!((GUARD..GUARD + PAGE).contains(&offset));
                assert_eq!((base + offset) % PAGE, residue);
                assert_eq!((base + offset) % 8, 0);
                assert!(2 * GUARD + PAGE - 1 - offset >= GUARD);
            }
        }
        for (base, residue) in [(PAGE, 0), (0, PAGE), (0, 3)] {
            assert!(logical_offset(base, residue).is_err());
        }
        Ok(())
    }

    #[test]
    fn live_core_call_preserves_all_inputs_and_padding() -> Result<(), String> {
        for layout_set in [LayoutSet::Baseline, LayoutSet::Offsets] {
            for size in [1, 2, 3, 4, 5, 7, 8, 9, 17, 999, 1000, 1001] {
                let cases = layouts(size, layout_set)?;
                validate(&cases, layout_set, size, false)?;
                for case in &cases {
                    add(case)?;
                    add(case)?;
                }
                validate(&cases, layout_set, size, true)?;
            }
        }
        Ok(())
    }

    #[test]
    fn validator_rejects_wrong_layout_set_and_incomplete_fixtures() -> Result<(), String> {
        for (selected, other) in [
            (LayoutSet::Baseline, LayoutSet::Offsets),
            (LayoutSet::Offsets, LayoutSet::Baseline),
        ] {
            let cases = layouts(17, selected)?;
            assert!(validate(&cases, other, 17, false).is_err());
            assert!(validate(&cases[..5], selected, 17, false).is_err());
        }
        Ok(())
    }

    #[test]
    fn validator_detects_prefix_suffix_and_logical_corruption() -> Result<(), String> {
        let fixture = fixture(17, 32, 2)?;
        let good = fixture.array.snapshot_buffer();
        validate_bytes(&good, fixture.placement, 17, 2, false)?;
        for index in [0, fixture.placement.offset, good.len() - 1] {
            let mut bad = good.clone();
            bad[index] ^= 1;
            assert!(validate_bytes(&bad, fixture.placement, 17, 2, false).is_err());
        }
        assert!(validate_bytes(&good[..good.len() - 1], fixture.placement, 17, 2, false).is_err());
        Ok(())
    }

    #[test]
    fn batches_and_summary_statistics_are_bounded() {
        for size in [1, 17, 1000, 100000, MAX_SIZE] {
            assert!((1..=MAX_BATCH_OPERATIONS).contains(&batch_operations(size)));
        }
        assert_eq!(median(&mut [1.0, 9.0, 3.0, 5.0]), 4.0);
        assert_eq!(median(&mut [9.0, 1.0, 3.0]), 3.0);
    }
}
