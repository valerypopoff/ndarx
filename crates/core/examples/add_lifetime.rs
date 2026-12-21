//! A short, dependency-free ownership diagnostic, not a regression benchmark.
//!
//! Run with `cargo run --release -p ndarx-core --example add_lifetime -- --help`.
//! The JSON report distinguishes immediate destruction, retained output batches,
//! and caller-owned output. It measures elapsed time, not allocator calls or RSS.
//! Opt-in cold sequences instead observe one retained burst per ordered stage,
//! with no allocating-add warmup before the first stage of a fresh process.

use ndarx_core::ufunc::{binary_ufunc, binary_ufunc_into, BinaryOp};
use ndarx_core::{DType, NdArray};
use std::hint::black_box;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const MIB: usize = 1024 * 1024;
const MAX_BATCH: usize = 256;
const MAX_BATCHES: usize = 100_000;
const MAX_COLD_BATCH: usize = 64;
const MAX_COLD_PAYLOAD_BYTES: usize = 64 * MIB;
const MAX_COLD_INPUT_BYTES: usize = 64 * MIB;
const ORDERS: [[usize; 3]; 6] = [
    [0, 1, 2],
    [2, 1, 0],
    [1, 2, 0],
    [0, 2, 1],
    [2, 0, 1],
    [1, 0, 2],
];
const MODES: [&str; 3] = ["immediate-drop", "retained-batch", "preallocated-output"];

#[derive(Debug, PartialEq)]
struct Config {
    sizes: Vec<usize>,
    rounds: usize,
    target_ms: u64,
    budget_bytes: usize,
    cold_batch: Option<usize>,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            sizes: vec![1_000, 100_000, 1_000_000],
            rounds: 6,
            target_ms: 10,
            budget_bytes: 32 * MIB,
            cold_batch: None,
        }
    }
}

fn parse_args(args: impl IntoIterator<Item = String>) -> Result<Option<Config>, String> {
    let mut config = Config::default();
    let mut sizes = Vec::new();
    let mut cold_sizes = None;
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
            "--rounds",
            "--target-ms",
            "--budget-mib",
            "--cold-sequence",
            "--batch",
        ]
        .contains(&flag.as_str())
        {
            return Err(format!("unknown argument: {flag}"));
        }
        if flag != "--size" && seen.contains(&flag) {
            return Err(format!("duplicate option: {flag}"));
        }
        let raw = args.next().ok_or_else(|| format!("{flag} needs a value"))?;
        if flag == "--cold-sequence" {
            let sequence = raw
                .split(',')
                .take(17)
                .map(|value| positive_integer(value, &flag))
                .collect::<Result<Vec<_>, _>>()?;
            if sequence.len() > 16 {
                return Err("--cold-sequence permits at most 16 ordered stages".into());
            }
            cold_sizes = Some(sequence);
            seen.push(flag);
            continue;
        }
        let value = positive_integer(&raw, &flag)?;
        match flag.as_str() {
            "--size" if sizes.len() < 16 && !sizes.contains(&value) => sizes.push(value),
            "--size" => return Err("at most 16 distinct --size values are allowed".into()),
            "--rounds" if value <= 60 => config.rounds = value,
            "--target-ms" if value <= 1_000 => config.target_ms = value as u64,
            "--budget-mib" if value <= 256 => config.budget_bytes = value * MIB,
            "--batch" if value <= MAX_COLD_BATCH => config.cold_batch = Some(value),
            _ => return Err(format!("{flag} exceeds its supported limit")),
        }
        seen.push(flag);
    }
    if let Some(sequence) = cold_sizes {
        if seen
            .iter()
            .any(|flag| ["--size", "--rounds", "--target-ms"].contains(&flag.as_str()))
        {
            return Err("--cold-sequence excludes --size, --rounds and --target-ms".into());
        }
        let batch = config
            .cold_batch
            .ok_or("--cold-sequence requires an explicit --batch")?;
        if config.budget_bytes > MAX_COLD_PAYLOAD_BYTES {
            return Err("cold sequence output payload budget exceeds 64 MiB".into());
        }
        config.sizes = sequence;
        cold_input_payload_bytes(&config.sizes)?;
        for &size in &config.sizes {
            if batch > batch_size(size, config.budget_bytes)? {
                return Err("cold sequence batch exceeds a stage's payload budget".into());
            }
        }
    } else if config.cold_batch.is_some() {
        return Err("--batch requires --cold-sequence".into());
    } else if !sizes.is_empty() {
        config.sizes = sizes;
    }
    for &size in &config.sizes {
        batch_size(size, config.budget_bytes)?;
    }
    Ok(Some(config))
}

fn positive_integer(raw: &str, flag: &str) -> Result<usize, String> {
    if raw.is_empty() || !raw.bytes().all(|byte| byte.is_ascii_digit()) {
        return Err(format!("{flag} needs a positive decimal integer"));
    }
    let value = raw.parse().map_err(|_| format!("{flag} is too large"))?;
    if value == 0 {
        return Err(format!("{flag} must be positive"));
    }
    Ok(value)
}

fn cold_input_payload_bytes(sizes: &[usize]) -> Result<usize, String> {
    let mut total = 0usize;
    for (index, size) in sizes.iter().enumerate() {
        if sizes[..index].contains(size) {
            continue;
        }
        total = size
            .checked_mul(16)
            .and_then(|bytes| total.checked_add(bytes))
            .filter(|&bytes| bytes <= MAX_COLD_INPUT_BYTES)
            .ok_or("distinct cold input pairs exceed the 64 MiB payload cap")?;
    }
    Ok(total)
}

fn batch_size(size: usize, budget_bytes: usize) -> Result<usize, String> {
    let bytes = size.checked_mul(8).filter(|&bytes| bytes > 0);
    match bytes {
        Some(bytes) if bytes <= budget_bytes => Ok((budget_bytes / bytes).min(MAX_BATCH)),
        _ => Err(format!(
            "size {size} cannot fit one float64 result in the payload budget"
        )),
    }
}

fn input_pair(size: usize) -> Result<(NdArray, NdArray), String> {
    let a: Vec<f64> = (0..size).map(|i| (i % 97) as f64 * 0.25 - 12.0).collect();
    let a = NdArray::from_f64_vec_owned(a, &[size], DType::Float64)
        .map_err(|error| error.to_string())?;
    let b: Vec<f64> = (0..size).map(|i| (i % 89) as f64 * 0.5 + 1.0).collect();
    let b = NdArray::from_f64_vec_owned(b, &[size], DType::Float64)
        .map_err(|error| error.to_string())?;
    Ok((a, b))
}

fn inputs(size: usize) -> Result<(NdArray, NdArray, NdArray), String> {
    let (a, b) = input_pair(size)?;
    let out = NdArray::try_zeros(&[size], DType::Float64).map_err(|error| error.to_string())?;
    Ok((a, b, out))
}

fn add(a: &NdArray, b: &NdArray) -> Result<NdArray, String> {
    binary_ufunc(BinaryOp::Add, black_box(a), black_box(b)).map_err(|error| error.to_string())
}

fn check_values(
    array: &NdArray,
    size: usize,
    expected: impl Fn(usize) -> f64,
) -> Result<(), String> {
    if array.dtype() != DType::Float64 || array.shape() != [size] || !array.is_c_contiguous() {
        return Err("unexpected dtype, shape or layout".into());
    }
    let values = array.to_f64_vec().map_err(|error| error.to_string())?;
    if values.len() != size {
        return Err("materialized value count differs from the complete array size".into());
    }
    for (index, &value) in values.iter().enumerate() {
        if value != expected(index) {
            return Err(format!("incorrect value at element {index}: {value}"));
        }
    }
    Ok(())
}

fn left_value(i: usize) -> f64 {
    (i % 97) as f64 * 0.25 - 12.0
}

fn right_value(i: usize) -> f64 {
    (i % 89) as f64 * 0.5 + 1.0
}

fn validate(a: &NdArray, b: &NdArray, out: &NdArray, batch: usize) -> Result<(), String> {
    let size = a.size();
    if a.shares_storage(b) || a.shares_storage(out) || b.shares_storage(out) {
        return Err("input/preallocated output storage aliases".into());
    }
    let mut retained = Vec::with_capacity(batch);
    for _ in 0..batch {
        let result = add(a, b)?;
        if result.shares_storage(a)
            || result.shares_storage(b)
            || result.shares_storage(out)
            || retained.iter().any(|other| result.shares_storage(other))
        {
            return Err("allocating add aliases live storage".into());
        }
        check_values(&result, size, |i| left_value(i) + right_value(i))?;
        retained.push(result);
    }
    // Exercise mutation, too: identity checks alone must not hide shared writes.
    retained[0]
        .set_item_scalar(&[0], 987.0)
        .map_err(|error| error.to_string())?;
    for result in retained.iter().skip(1) {
        if result.item(&[0]).map_err(|error| error.to_string())? != left_value(0) + right_value(0) {
            return Err("mutation leaked between retained outputs".into());
        }
    }
    binary_ufunc_into(BinaryOp::Add, a, b, out).map_err(|error| error.to_string())?;
    check_values(out, size, |i| left_value(i) + right_value(i))?;
    check_values(a, size, left_value)?;
    check_values(b, size, right_value)?;
    Ok(())
}

struct Sample {
    round: usize,
    position: usize,
    mode: usize,
    operations: usize,
    batches: usize,
    timed_ns: u128,
    release_ns: u128,
    wall_ns: u128,
    target_reached: bool,
}

fn measure(
    mode: usize,
    a: &NdArray,
    b: &NdArray,
    out: &NdArray,
    batch: usize,
    target: Duration,
) -> Result<Sample, String> {
    // The holder is allocated once outside timing. Its push/clear bookkeeping is
    // included below; core output shape/strides/Arc allocation is also included.
    let mut retained = Vec::with_capacity(batch);
    let wall_start = Instant::now();
    let mut timed = Duration::ZERO;
    let mut released = Duration::ZERO;
    let mut batches = 0;
    while wall_start.elapsed() < target && batches < MAX_BATCHES {
        let start = Instant::now();
        for _ in 0..batch {
            match mode {
                0 => drop(black_box(add(a, b)?)),
                1 => retained.push(black_box(add(a, b)?)),
                2 => binary_ufunc_into(BinaryOp::Add, black_box(a), black_box(b), black_box(out))
                    .map_err(|error| error.to_string())?,
                _ => return Err("unknown timing mode".into()),
            }
        }
        black_box(&retained);
        timed += start.elapsed();
        if mode == 1 {
            let release_start = Instant::now();
            retained.clear();
            released += release_start.elapsed();
        }
        batches += 1;
    }
    let wall = wall_start.elapsed();
    if batches == 0 || timed.is_zero() {
        return Err("no measurable operations completed".into());
    }
    Ok(Sample {
        round: 0,
        position: 0,
        mode,
        operations: batches * batch,
        batches,
        timed_ns: timed.as_nanos(),
        release_ns: released.as_nanos(),
        wall_ns: wall.as_nanos(),
        target_reached: wall >= target,
    })
}

#[derive(Debug)]
struct ColdStage {
    stage_index: usize,
    size: usize,
    batch: usize,
    allocation_ns: u128,
    release_ns: u128,
}

impl ColdStage {
    fn check_elapsed(&self) -> Result<(), String> {
        if self.allocation_ns == 0 || self.release_ns == 0 {
            return Err(format!(
                "cold stage {} has an unresolved allocation/release timing window; use a larger batch in a fresh process",
                self.stage_index,
            ));
        }
        Ok(())
    }
}

fn validate_cold_inputs(inputs: &[(NdArray, NdArray)]) -> Result<(), String> {
    for (a, b) in inputs {
        if a.shares_storage(b) {
            return Err("cold input pair storage aliases".into());
        }
        check_values(a, a.size(), left_value)?;
        check_values(b, a.size(), right_value)?;
    }
    Ok(())
}

fn validate_cold_outputs(
    inputs: &[(NdArray, NdArray)],
    outputs: &[NdArray],
    size: usize,
) -> Result<(), String> {
    for (index, output) in outputs.iter().enumerate() {
        if inputs
            .iter()
            .any(|(a, b)| output.shares_storage(a) || output.shares_storage(b))
            || outputs[..index]
                .iter()
                .any(|other| output.shares_storage(other))
        {
            return Err("cold allocating add aliases live storage".into());
        }
        check_values(output, size, |i| left_value(i) + right_value(i))?;
    }
    validate_cold_inputs(inputs)
}

fn collect_cold(
    config: &Config,
    mut operation: impl FnMut(&NdArray, &NdArray) -> Result<NdArray, String>,
) -> Result<Vec<ColdStage>, String> {
    let batch = config.cold_batch.ok_or("cold batch is missing")?;
    let mut inputs = Vec::new();
    for &size in &config.sizes {
        if !inputs
            .iter()
            .any(|(a, _): &(NdArray, NdArray)| a.size() == size)
        {
            // Typed input ownership avoids a throwaway pooled output. Input
            // construction/checks still affect allocator and cache state.
            inputs.push(input_pair(size)?);
        }
    }
    validate_cold_inputs(&inputs)?;
    let mut stages = Vec::with_capacity(config.sizes.len());
    for (stage_index, &size) in config.sizes.iter().enumerate() {
        let (a, b) = inputs
            .iter()
            .find(|(a, _)| a.size() == size)
            .ok_or("cold input fixture is missing")?;
        // No allocating-add preflight, calibration or repeated timed rounds.
        // The holder is excluded; all outputs remain alive through validation.
        let mut outputs = Vec::with_capacity(batch);
        let allocation_start = Instant::now();
        for _ in 0..batch {
            outputs.push(black_box(operation(black_box(a), black_box(b))?));
        }
        black_box(&outputs);
        let allocation_ns = allocation_start.elapsed().as_nanos();
        validate_cold_outputs(&inputs, &outputs, size)?;
        let release_start = Instant::now();
        outputs.clear();
        let release_ns = release_start.elapsed().as_nanos();
        // Holder destruction is excluded and occurs before the next stage.
        drop(outputs);
        // Include the final release in input-immutability validation, too.
        // This scratch allocation is outside both recorded windows.
        validate_cold_inputs(&inputs)?;
        let stage = ColdStage {
            stage_index,
            size,
            batch,
            allocation_ns,
            release_ns,
        };
        stage.check_elapsed()?;
        stages.push(stage);
    }
    Ok(stages)
}

fn cold_report(
    config: &Config,
    stages: &[ColdStage],
    started_at: u128,
    observed_threads: usize,
) -> Result<String, String> {
    for stage in stages {
        stage.check_elapsed()?;
    }
    let sizes = config
        .sizes
        .iter()
        .map(usize::to_string)
        .collect::<Vec<_>>()
        .join(",");
    let rows = stages.iter().map(|stage| format!(
        "{{\"stageIndex\":{},\"size\":{},\"operations\":{},\"retainedOutputPayloadBytes\":{},\"allocationNs\":{},\"releaseNs\":{},\"correctnessPassed\":true}}",
        stage.stage_index, stage.size, stage.batch, stage.size * 8 * stage.batch,
        stage.allocation_ns, stage.release_ns,
    )).collect::<Vec<_>>().join(",");
    Ok(format!(
        "{{\"schemaVersion\":1,\"suite\":\"ndarx-core-add-cold-sequence\",\"diagnosticOnly\":true,\"startedAtUnixMs\":{started_at},\"debugAssertions\":{},\"parallelFeature\":{},\"rayonThreads\":{observed_threads},\"sizes\":[{sizes}],\"batchOperations\":{},\"retainedPayloadBudgetBytes\":{},\"distinctInputPayloadBytes\":{},\"maxBatchResults\":{MAX_COLD_BATCH},\"maxDistinctInputPayloadBytes\":{MAX_COLD_INPUT_BYTES},\"contracts\":{{\"allocation\":\"one core allocating-add burst per stage with every result retained; holder push included, holder allocation excluded\",\"release\":\"clear all output handles after full validation, including pool return or allocator deallocation; holder destruction excluded\",\"validation\":\"complete output values, shape, dtype, contiguity, independent live storage and persistent input immutability checked outside both windows\",\"pool\":\"fresh process required; first stage has no allocating-add warmup, later ordered stages share the resulting pool; no pool reset or arena\",\"setup\":\"one typed input pair per distinct size remains alive for the complete sequence; setup and input/value-check scratch allocations still affect process allocator and cache state\",\"timing\":\"one observation per ordered stage, no calibration, target, repeated rounds or counterbalancing; repeat fresh processes externally\",\"memory\":\"payload caps exclude metadata, pool retention, holder and validation scratch; no allocator, RSS, pristine-cache or protected-evidence claim\"}},\"stages\":[{rows}]}}",
        cfg!(debug_assertions), cfg!(feature = "parallel"),
        config.cold_batch.ok_or("cold batch is missing")?, config.budget_bytes,
        cold_input_payload_bytes(&config.sizes)?,
    ))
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
    let batch = batch_size(size, config.budget_bytes)?;
    let (a, b, out) = inputs(size)?;
    validate(&a, &b, &out, batch)?;
    let mut samples = Vec::with_capacity(config.rounds * 3);
    for round in 0..config.rounds {
        for (position, &mode) in ORDERS[round % ORDERS.len()].iter().enumerate() {
            let mut sample = measure(
                mode,
                &a,
                &b,
                &out,
                batch,
                Duration::from_millis(config.target_ms),
            )?;
            sample.round = round;
            sample.position = position;
            samples.push(sample);
        }
    }
    check_values(&a, size, left_value)?;
    check_values(&b, size, right_value)?;
    check_values(&out, size, |i| left_value(i) + right_value(i))?;
    let raw = samples.iter().map(|sample| format!(
        "{{\"round\":{},\"position\":{},\"mode\":\"{}\",\"operations\":{},\"batches\":{},\"timedNs\":{},\"releaseNs\":{},\"wallNs\":{},\"targetReached\":{}}}",
        sample.round, sample.position, MODES[sample.mode], sample.operations, sample.batches,
        sample.timed_ns, sample.release_ns, sample.wall_ns, sample.target_reached,
    )).collect::<Vec<_>>().join(",");
    let summaries = MODES.iter().enumerate().map(|(mode, name)| {
        let mut values: Vec<f64> = samples.iter().filter(|sample| sample.mode == mode)
            .map(|sample| sample.timed_ns as f64 / sample.operations as f64).collect();
        let center = median(&mut values);
        let mut deviations: Vec<f64> = values.iter().map(|value| (value - center).abs()).collect();
        let mad = median(&mut deviations);
        format!("{{\"mode\":\"{name}\",\"medianNsPerOp\":{center},\"madNsPerOp\":{mad},\"madPercent\":{}}}", mad / center * 100.0)
    }).collect::<Vec<_>>().join(",");
    Ok(format!(
        "{{\"size\":{size},\"resultPayloadBytes\":{},\"batchOperations\":{batch},\"maxRetainedPayloadBytes\":{},\"correctnessPassed\":true,\"samples\":[{raw}],\"summaries\":[{summaries}]}}",
        size * 8, batch * size * 8,
    ))
}

fn run() -> Result<(), String> {
    let Some(config) = parse_args(std::env::args().skip(1))? else {
        println!(
            "Usage: cargo run --release -p ndarx-core --example add_lifetime -- [OPTIONS]\n\
            --size N          Repeat for up to 16 distinct sizes (default: 1000, 100000, 1000000)\n\
            --rounds N        1..60 rounds (default: 6; each block of six balances all orders)\n\
            --target-ms N     1..1000 ms wall target per mode/round (default: 10)\n\
            --budget-mib N    1..256 MiB retained result payload (default: 32; <=256 results)\n\
            --cold-sequence N,...  Opt-in 1..16 ordered stages, repeats allowed; one retained burst per stage\n\
            --batch N         Required with --cold-sequence only: 1..64 retained results per stage\n\
            --help            Show this help\n\
            JSON is written only after all sizes pass. Pool retention and allocator overhead\n\
            are outside the payload bound. A target is checked between batches, not a timeout.\n\
            Cold sequences exclude --size/--rounds/--target-ms and cap both output payload\n\
            and distinct input-pair payload at 64 MiB. Use a fresh process for each sequence;\n\
            only the first stage lacks prior Add bursts. Setup still affects allocator/cache state."
        );
        return Ok(());
    };
    if cfg!(debug_assertions) {
        return Err("timing requires a release build; use cargo run --release".into());
    }
    // This standalone process has not created arrays or worker pools yet.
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
    let started_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_millis();
    if config.cold_batch.is_some() {
        let stages = collect_cold(&config, add)?;
        println!(
            "{}",
            cold_report(&config, &stages, started_at, observed_threads)?
        );
        return Ok(());
    }
    let reports = config
        .sizes
        .iter()
        .map(|&size| report_size(&config, size))
        .collect::<Result<Vec<_>, _>>()?;
    println!(
        "{{\"schemaVersion\":1,\"suite\":\"ndarx-core-add-lifetime\",\"diagnosticOnly\":true,\"startedAtUnixMs\":{started_at},\"debugAssertions\":false,\"parallelFeature\":{},\"rayonThreads\":{observed_threads},\"rounds\":{},\"completeCounterbalance\":{},\"targetMs\":{},\"retainedPayloadBudgetBytes\":{},\"maxBatchResults\":{MAX_BATCH},\"maxBatchesPerSample\":{MAX_BATCHES},\"contracts\":{{\"immediate-drop\":\"core add and result destruction timed together\",\"retained-batch\":\"core add and holder push timed; batch destruction recorded separately\",\"preallocated-output\":\"core binary_ufunc_into; output allocation excluded\",\"common\":\"inputs and correctness checks excluded; warmed shared thread-local pool; no allocator or RSS instrumentation; targets checked between batches\"}},\"sizes\":[{}]}}",
        cfg!(feature = "parallel"), config.rounds, config.rounds % ORDERS.len() == 0,
        config.target_ms, config.budget_bytes, reports.join(","),
    );
    Ok(())
}

fn main() {
    if let Err(error) = run() {
        eprintln!("add_lifetime: {error}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ndarx_core::ndarray::{IntoSharedBuffer, SharedBuffer};
    use ndarx_core::ArrayFlags;
    use std::sync::{Arc, Weak};

    fn parse(args: &[&str]) -> Result<Option<Config>, String> {
        parse_args(args.iter().map(|value| (*value).to_owned()))
    }

    #[test]
    fn options_are_bounded_and_unambiguous() -> Result<(), String> {
        assert_eq!(parse(&[])?, Some(Config::default()));
        assert_eq!(parse(&["--help"])?, None);
        let config = parse(&["--size", "1000", "--size", "100000", "--budget-mib", "1"])?
            .ok_or("missing configuration")?;
        assert_eq!(config.sizes, vec![1000, 100000]);
        for args in [
            vec!["--size", "0"],
            vec!["--size", "1000", "--size", "1000"],
            vec!["--size", "18446744073709551615"],
            vec!["--rounds", "61"],
            vec!["--rounds", "1", "--rounds", "2"],
            vec!["--target-ms", "0"],
            vec!["--budget-mib", "257"],
            vec!["--size", "1000000", "--budget-mib", "1"],
            vec!["--size", "+1"],
            vec!["--help", "--size", "1"],
            vec!["--unknown"],
        ] {
            assert!(parse(&args).is_err(), "accepted {args:?}");
        }
        Ok(())
    }

    #[test]
    fn batches_obey_the_payload_bound() -> Result<(), String> {
        assert_eq!(batch_size(1000, 32 * MIB)?, MAX_BATCH);
        assert_eq!(batch_size(1_000_000, 32 * MIB)?, 4);
        assert!(batch_size(0, MIB).is_err());
        assert!(batch_size(usize::MAX, MIB).is_err());
        Ok(())
    }

    #[test]
    fn cold_sequence_requires_explicit_bounded_nonconflicting_options() -> Result<(), String> {
        let config = parse(&[
            "--cold-sequence",
            "100000,131072,100000",
            "--batch",
            "41",
            "--budget-mib",
            "64",
        ])?
        .ok_or("missing cold configuration")?;
        assert_eq!(config.sizes, vec![100000, 131072, 100000]);
        assert_eq!(config.cold_batch, Some(41));
        assert_eq!(cold_input_payload_bytes(&config.sizes)?, 3_697_152);
        assert_eq!(
            cold_input_payload_bytes(&[MAX_COLD_INPUT_BYTES / 16; 16])?,
            MAX_COLD_INPUT_BYTES,
        );
        assert!(cold_input_payload_bytes(&[usize::MAX]).is_err());
        assert!(cold_input_payload_bytes(&[2_097_152, 2_097_153]).is_err());
        for args in [
            vec!["--batch", "1"],
            vec!["--cold-sequence"],
            vec!["--cold-sequence", "", "--batch", "1"],
            vec!["--cold-sequence", "17"],
            vec!["--cold-sequence", "17", "--batch"],
            vec!["--cold-sequence", "17", "--batch", ""],
            vec!["--cold-sequence", "17", "--batch", "1", "--help"],
            vec!["--help", "--cold-sequence", "17", "--batch", "1"],
            vec!["--cold-sequence", "17", "--batch", "0"],
            vec!["--cold-sequence", "17", "--batch", "65"],
            vec!["--cold-sequence", "17", "--batch", "1", "--batch", "2"],
            vec![
                "--cold-sequence",
                "17",
                "--cold-sequence",
                "31",
                "--batch",
                "1",
            ],
            vec!["--cold-sequence", "17", "--batch", "1", "--size", "31"],
            vec!["--rounds", "1", "--cold-sequence", "17", "--batch", "1"],
            vec!["--cold-sequence", "17", "--batch", "1", "--target-ms", "1"],
            vec![
                "--cold-sequence",
                "17",
                "--batch",
                "1",
                "--budget-mib",
                "65",
            ],
            vec![
                "--cold-sequence",
                "131073",
                "--batch",
                "64",
                "--budget-mib",
                "64",
            ],
            vec![
                "--cold-sequence",
                "4194305",
                "--batch",
                "1",
                "--budget-mib",
                "64",
            ],
            vec!["--cold-sequence", "0,17", "--batch", "1"],
            vec!["--cold-sequence", "17,", "--batch", "1"],
            vec!["--cold-sequence", "17,,31", "--batch", "1"],
            vec!["--cold-sequence", "17, 31", "--batch", "1"],
            vec!["--cold-sequence", "17,+31", "--batch", "1"],
            vec!["--cold-sequence", "17,18446744073709551616", "--batch", "1"],
        ] {
            assert!(parse(&args).is_err(), "accepted {args:?}");
        }
        let too_many = std::iter::repeat_n("17", 17).collect::<Vec<_>>().join(",");
        assert!(parse(&["--cold-sequence", &too_many, "--batch", "1"]).is_err());
        let maximum = std::iter::repeat_n("17", 16).collect::<Vec<_>>().join(",");
        assert_eq!(
            parse(&["--cold-sequence", &maximum, "--batch", "1"])?
                .ok_or("missing maximum-length cold configuration")?
                .sizes
                .len(),
            16,
        );
        // The distant malformed token must never be parsed: cap collection at
        // the first overflow entry instead of allocating the entire sequence.
        let oversized = format!("{}not-a-number", "17,".repeat(100_000));
        assert_eq!(
            parse(&["--cold-sequence", &oversized, "--batch", "1"]),
            Err("--cold-sequence permits at most 16 ordered stages".into()),
        );
        Ok(())
    }

    #[test]
    fn cold_bursts_have_no_extra_adds_keep_inputs_and_release_before_next_stage(
    ) -> Result<(), String> {
        const BATCH: usize = 32;
        let config = parse(&["--cold-sequence", "17,31,17", "--batch", "32"])?
            .ok_or("missing cold configuration")?;
        let mut calls = 0usize;
        let mut live: Vec<Weak<SharedBuffer>> = Vec::new();
        let mut input_ids = Vec::new();
        let mut stages = collect_cold(&config, |a, b| {
            if calls.is_multiple_of(BATCH) {
                assert!(
                    live.iter().all(|storage| storage.strong_count() == 0),
                    "the preceding burst must be destroyed before the next Add"
                );
                live.clear();
            } else {
                assert!(
                    live.iter().all(|storage| storage.strong_count() == 1),
                    "every output in the current burst must remain alive"
                );
            }
            input_ids.push((a.storage_id(), b.storage_id()));
            assert_eq!(a.size(), config.sizes[calls / BATCH]);
            calls += 1;
            let bytes: Vec<u8> = (0..a.size())
                .flat_map(|i| (left_value(i) + right_value(i)).to_ne_bytes())
                .collect();
            let storage = Arc::new(bytes).into_shared();
            live.push(Arc::downgrade(&storage));
            NdArray::from_raw_parts(
                storage,
                vec![a.size()],
                vec![8],
                0,
                DType::Float64,
                ArrayFlags::new_c_owned(&[a.size()]),
            )
            .map_err(|error| error.to_string())
        })?;
        assert_eq!(
            calls,
            3 * BATCH,
            "only the requested three retained bursts may execute Add"
        );
        assert!(live.iter().all(|storage| storage.strong_count() == 0));
        assert_eq!(
            input_ids[0],
            input_ids[2 * BATCH],
            "repeated sizes must reuse persistent inputs"
        );
        assert_ne!(input_ids[0], input_ids[BATCH]);
        assert_eq!(
            stages
                .iter()
                .map(|stage| (stage.stage_index, stage.size, stage.batch))
                .collect::<Vec<_>>(),
            vec![(0, 17, BATCH), (1, 31, BATCH), (2, 17, BATCH)]
        );
        let report = cold_report(&config, &stages, 123, 1)?;
        assert!(report.contains("\"suite\":\"ndarx-core-add-cold-sequence\""));
        assert!(report.contains("\"sizes\":[17,31,17]"));
        assert_eq!(report.matches("\"correctnessPassed\":true").count(), 3);
        assert!(!report.contains("\"targetMs\""));
        assert!(!report.contains("\"rounds\""));
        let allocation_ns = stages[0].allocation_ns;
        stages[0].allocation_ns = 0;
        assert!(cold_report(&config, &stages, 123, 1).is_err());
        stages[0].allocation_ns = allocation_ns;
        stages[0].release_ns = 0;
        assert!(cold_report(&config, &stages, 123, 1).is_err());
        Ok(())
    }

    #[test]
    fn cold_live_core_values_aliases_and_failures_are_checked() -> Result<(), String> {
        const BATCH: usize = 32;
        let config = parse(&["--cold-sequence", "17,31,17", "--batch", "32"])?
            .ok_or("missing cold configuration")?;
        assert_eq!(collect_cold(&config, add)?.len(), 3);
        assert!(collect_cold(&config, |a, _| Ok(a.clone())).is_err());
        assert!(
            collect_cold(&config, |a, b| {
                let output = add(a, b)?;
                output
                    .set_item_scalar(&[a.size() - 1], f64::NAN)
                    .map_err(|error| error.to_string())?;
                Ok(output)
            })
            .is_err(),
            "complete validation must reject a corrupted final element"
        );
        let mut calls = 0;
        assert!(collect_cold(&config, |a, b| {
            calls += 1;
            if calls == BATCH + 1 {
                return Err("injected second-stage failure".into());
            }
            add(a, b)
        })
        .is_err());
        assert_eq!(calls, BATCH + 1, "no stage may continue after failure");
        Ok(())
    }

    #[test]
    fn six_round_schedule_balances_every_position() {
        for mode in 0..3 {
            for position in 0..3 {
                assert_eq!(
                    ORDERS
                        .iter()
                        .filter(|order| order[position] == mode)
                        .count(),
                    2
                );
            }
        }
    }

    #[test]
    fn live_core_path_preserves_values_and_ownership() -> Result<(), String> {
        let (a, b, out) = inputs(17)?;
        validate(&a, &b, &out, 4)
    }
}
