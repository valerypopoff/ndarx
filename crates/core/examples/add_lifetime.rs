//! A short, dependency-free ownership diagnostic, not a regression benchmark.
//!
//! Run with `cargo run --release -p ndarx-core --example add_lifetime -- --help`.
//! The JSON report distinguishes immediate destruction, retained output batches,
//! and caller-owned output. It measures elapsed time, not allocator calls or RSS.

use ndarx_core::ufunc::{binary_ufunc, binary_ufunc_into, BinaryOp};
use ndarx_core::{DType, NdArray};
use std::hint::black_box;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const MIB: usize = 1024 * 1024;
const MAX_BATCH: usize = 256;
const MAX_BATCHES: usize = 100_000;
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
}

impl Default for Config {
    fn default() -> Self {
        Self {
            sizes: vec![1_000, 100_000, 1_000_000],
            rounds: 6,
            target_ms: 10,
            budget_bytes: 32 * MIB,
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
        if !["--size", "--rounds", "--target-ms", "--budget-mib"].contains(&flag.as_str()) {
            return Err(format!("unknown argument: {flag}"));
        }
        if flag != "--size" && seen.contains(&flag) {
            return Err(format!("duplicate option: {flag}"));
        }
        let raw = args.next().ok_or_else(|| format!("{flag} needs a value"))?;
        if raw.is_empty() || !raw.bytes().all(|byte| byte.is_ascii_digit()) {
            return Err(format!("{flag} needs a positive decimal integer"));
        }
        let value: usize = raw.parse().map_err(|_| format!("{flag} is too large"))?;
        if value == 0 {
            return Err(format!("{flag} must be positive"));
        }
        match flag.as_str() {
            "--size" if sizes.len() < 16 && !sizes.contains(&value) => sizes.push(value),
            "--size" => return Err("at most 16 distinct --size values are allowed".into()),
            "--rounds" if value <= 60 => config.rounds = value,
            "--target-ms" if value <= 1_000 => config.target_ms = value as u64,
            "--budget-mib" if value <= 256 => config.budget_bytes = value * MIB,
            _ => return Err(format!("{flag} exceeds its supported limit")),
        }
        seen.push(flag);
    }
    if !sizes.is_empty() {
        config.sizes = sizes;
    }
    for &size in &config.sizes {
        batch_size(size, config.budget_bytes)?;
    }
    Ok(Some(config))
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

fn inputs(size: usize) -> Result<(NdArray, NdArray, NdArray), String> {
    let a: Vec<f64> = (0..size).map(|i| (i % 97) as f64 * 0.25 - 12.0).collect();
    let a = NdArray::from_f64_vec_owned(a, &[size], DType::Float64)
        .map_err(|error| error.to_string())?;
    let b: Vec<f64> = (0..size).map(|i| (i % 89) as f64 * 0.5 + 1.0).collect();
    let b = NdArray::from_f64_vec_owned(b, &[size], DType::Float64)
        .map_err(|error| error.to_string())?;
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
            --help            Show this help\n\
            JSON is written only after all sizes pass. Pool retention and allocator overhead\n\
            are outside the payload bound. A target is checked between batches, not a timeout."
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
