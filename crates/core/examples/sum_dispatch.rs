//! Bounded source-executable reduction diagnostic, not protected or package evidence.
//! Fixtures are created and dropped sequentially. Setup and scalar validation are
//! untimed; timed calls run inside one explicit local Rayon pool when compiled in.
//! This does not reproduce JavaScript/FFI calls into the global Rayon pool.

use ndarx_core::reduce::{reduce_to_scalar, ReduceOp};
use ndarx_core::{DType, NdArray};
use std::hint::black_box;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const OPERATIONS: [(&str, ReduceOp); 8] = [
    ("sum", ReduceOp::Sum),
    ("mean", ReduceOp::Mean),
    ("prod", ReduceOp::Prod),
    ("nansum", ReduceOp::NanSum),
    ("min", ReduceOp::Min),
    ("max", ReduceOp::Max),
    ("argmin", ReduceOp::ArgMin),
    ("argmax", ReduceOp::ArgMax),
];
const MAX_SIZE: usize = 10_000_000;
const MAX_CALLS: usize = 1_000_000;
const MAX_ELEMENTS_PER_ROUND: usize = 200_000_000;
const MAX_REQUESTED_MS: usize = 120_000;

#[derive(Debug, PartialEq)]
struct Config {
    operations: Vec<usize>,
    sizes: Vec<usize>,
    workers: usize,
    rounds: usize,
    target_ms: usize,
}

impl Default for Config {
    fn default() -> Self {
        let threshold = ndarx_core::tuning::PARALLEL_REDUCE_ALL_MIN_ELEMS;
        Self {
            operations: vec![0],
            sizes: vec![threshold - 1, threshold, threshold + 1],
            workers: 1,
            rounds: 6,
            target_ms: 10,
        }
    }
}

fn positive_integer(raw: &str) -> Result<usize, String> {
    if raw.is_empty() || !raw.bytes().all(|byte| byte.is_ascii_digit()) {
        return Err("expected a positive decimal integer".into());
    }
    raw.parse::<usize>()
        .ok()
        .filter(|&value| value > 0)
        .ok_or("integer is zero or out of range".into())
}

fn parse_args(args: impl IntoIterator<Item = String>) -> Result<Option<Config>, String> {
    let mut config = Config::default();
    let mut operations = Vec::new();
    let mut sizes = Vec::new();
    let mut seen = Vec::new();
    let mut args = args.into_iter();
    while let Some(flag) = args.next() {
        if flag == "--help" {
            return if seen.is_empty() && args.next().is_none() {
                Ok(None)
            } else {
                Err("--help must be used alone".into())
            };
        }
        if ![
            "--operation",
            "--size",
            "--workers",
            "--rounds",
            "--target-ms",
        ]
        .contains(&flag.as_str())
        {
            return Err(format!("unknown argument: {flag}"));
        }
        if !["--operation", "--size"].contains(&flag.as_str()) && seen.contains(&flag) {
            return Err(format!("duplicate option: {flag}"));
        }
        let raw = args.next().ok_or_else(|| format!("{flag} needs a value"))?;
        if flag == "--operation" {
            let op = OPERATIONS
                .iter()
                .position(|&(name, _)| name == raw)
                .ok_or_else(|| format!("unknown reduction operation: {raw}"))?;
            if operations.contains(&op) {
                return Err("duplicate operation".into());
            }
            operations.push(op);
        } else {
            let value = positive_integer(&raw).map_err(|error| format!("{flag}: {error}"))?;
            match flag.as_str() {
                "--size" if value <= MAX_SIZE && sizes.len() < 16 && !sizes.contains(&value) => {
                    sizes.push(value)
                }
                "--workers" if value <= 2 => config.workers = value,
                "--rounds" if value <= 60 => config.rounds = value,
                "--target-ms" if value <= 1_000 => config.target_ms = value,
                _ => {
                    return Err(format!(
                        "{flag} is duplicate or exceeds its supported limit"
                    ))
                }
            }
        }
        seen.push(flag);
    }
    if !operations.is_empty() {
        config.operations = operations;
    }
    if !sizes.is_empty() {
        config.sizes = sizes;
    }
    if !cfg!(feature = "parallel") && config.workers != 1 {
        return Err("a no-parallel build only supports --workers 1".into());
    }
    // Include two target windows per fixture for calibration overhead. This is
    // a requested-work cap, not a hard wall-clock deadline on a busy machine.
    let requested_ms =
        config.operations.len() * config.sizes.len() * 2 * (config.rounds + 2) * config.target_ms;
    if requested_ms > MAX_REQUESTED_MS {
        return Err("selection exceeds the 120 second requested-work budget".into());
    }
    Ok(Some(config))
}

#[derive(Clone, Copy, Debug)]
enum FixtureKind {
    Ones,
    MixedSafe,
}

impl FixtureKind {
    fn name(self) -> &'static str {
        match self {
            Self::Ones => "ones",
            Self::MixedSafe => "mixed-safe",
        }
    }

    fn value(self, index: usize) -> f64 {
        if matches!(self, Self::MixedSafe) && index.is_multiple_of(3) {
            -1.0
        } else {
            1.0
        }
    }

    fn expected(self, op: ReduceOp, size: usize) -> f64 {
        let mixed = matches!(self, Self::MixedSafe);
        let negatives = if mixed { size.div_ceil(3) } else { 0 };
        let sum = size as f64 - 2.0 * negatives as f64;
        match op {
            ReduceOp::Sum | ReduceOp::NanSum => sum,
            ReduceOp::Mean => sum / size as f64,
            ReduceOp::Prod => {
                if negatives.is_multiple_of(2) {
                    1.0
                } else {
                    -1.0
                }
            }
            ReduceOp::Min => {
                if mixed {
                    -1.0
                } else {
                    1.0
                }
            }
            ReduceOp::Max => {
                if mixed && size == 1 {
                    -1.0
                } else {
                    1.0
                }
            }
            ReduceOp::ArgMin => 0.0,
            ReduceOp::ArgMax => {
                if mixed && size > 1 {
                    1.0
                } else {
                    0.0
                }
            }
            _ => unreachable!("operation is restricted by the diagnostic catalogue"),
        }
    }
}

fn fixture(kind: FixtureKind, size: usize) -> Result<NdArray, String> {
    if size == 0 || size > MAX_SIZE {
        return Err("fixture size is outside its payload cap".into());
    }
    let mut values = Vec::new();
    values
        .try_reserve_exact(size)
        .map_err(|error| error.to_string())?;
    values.extend((0..size).map(|index| kind.value(index)));
    NdArray::from_f64_vec_owned(values, &[size], DType::Float64).map_err(|error| error.to_string())
}

fn check_scalar(actual: f64, expected: f64) -> Result<(), String> {
    if actual.is_finite() && actual == expected {
        Ok(())
    } else {
        Err(format!(
            "scalar validation failed: expected {expected}, got {actual}"
        ))
    }
}

#[derive(Debug, PartialEq)]
struct Sample {
    operations: usize,
    elapsed_ns: u128,
}

impl Sample {
    fn json(&self) -> String {
        format!(
            "{{\"operations\":{},\"elapsedNs\":{},\"nsPerOperation\":{},\"hz\":{}}}",
            self.operations,
            self.elapsed_ns,
            self.elapsed_ns as f64 / self.operations as f64,
            self.operations as f64 * 1e9 / self.elapsed_ns as f64
        )
    }
}

fn measure(
    operations: usize,
    execute: &mut impl FnMut() -> Result<f64, String>,
    now: &mut impl FnMut() -> Duration,
) -> Result<Sample, String> {
    if operations == 0 || operations > MAX_CALLS {
        return Err("invalid bounded call count".into());
    }
    let start = now();
    for _ in 0..operations {
        black_box(execute()?);
    }
    let elapsed_ns = now()
        .checked_sub(start)
        .filter(|value| !value.is_zero())
        .ok_or("measurement clock did not advance")?
        .as_nanos();
    Ok(Sample {
        operations,
        elapsed_ns,
    })
}

fn calibrated_calls(sample: &Sample, target_ns: u128, max_calls: usize) -> usize {
    (target_ns * sample.operations as u128)
        .div_ceil(sample.elapsed_ns)
        .clamp(1, max_calls as u128) as usize
}

fn calibrate(
    max_calls: usize,
    target_ns: u128,
    execute: &mut impl FnMut() -> Result<f64, String>,
    now: &mut impl FnMut() -> Duration,
) -> Result<(usize, Vec<Sample>), String> {
    if max_calls == 0 || max_calls > MAX_CALLS || target_ns == 0 {
        return Err("invalid calibration bounds".into());
    }
    let mut samples = Vec::new();
    let mut calls = 1;
    loop {
        let sample = measure(calls, execute, now)?;
        let done = sample.elapsed_ns >= target_ns.div_ceil(8) || calls == max_calls;
        let next = if done {
            calibrated_calls(&sample, target_ns, max_calls)
        } else {
            (calls * 2).min(max_calls)
        };
        samples.push(sample);
        if done {
            return Ok((next, samples));
        }
        calls = next;
    }
}

fn collect_case(
    config: &Config,
    op_index: usize,
    size: usize,
    kind: FixtureKind,
    actual_workers: usize,
) -> Result<String, String> {
    let (name, op) = OPERATIONS[op_index];
    let array = fixture(kind, size)?;
    let expected = kind.expected(op, size);
    let mut execute = || reduce_to_scalar(op, black_box(&array)).map_err(|error| error.to_string());
    check_scalar(execute()?, expected)?;
    for _ in 0..3 {
        black_box(execute()?);
    }
    let origin = Instant::now();
    let mut now = || origin.elapsed();
    let target_ns = config.target_ms as u128 * 1_000_000;
    let max_calls = (MAX_ELEMENTS_PER_ROUND / size).clamp(1, MAX_CALLS);
    let (calls, calibration) = calibrate(max_calls, target_ns, &mut execute, &mut now)?;
    let mut rounds = Vec::new();
    for _ in 0..config.rounds {
        rounds.push(measure(calls, &mut execute, &mut now)?.json());
    }
    check_scalar(execute()?, expected)?;
    Ok(format!("{{\"operation\":\"{name}\",\"size\":{size},\"fixture\":\"{}\",\"actualWorkers\":{actual_workers},\"expected\":{expected},\"validatedBeforeAndAfter\":true,\"callsPerRound\":{calls},\"maxCallsPerRound\":{max_calls},\"calibration\":[{}],\"rounds\":[{}]}}",
        kind.name(), calibration.iter().map(Sample::json).collect::<Vec<_>>().join(","), rounds.join(",")))
}

fn with_workers<T: Send>(
    workers: usize,
    action: impl FnOnce(usize) -> Result<T, String> + Send,
) -> Result<T, String> {
    if !(1..=2).contains(&workers) {
        return Err("workers must be 1 or 2".into());
    }
    #[cfg(feature = "parallel")]
    {
        rayon::ThreadPoolBuilder::new()
            .num_threads(workers)
            .build()
            .map_err(|error| error.to_string())?
            .install(|| action(rayon::current_num_threads()))
    }
    #[cfg(not(feature = "parallel"))]
    {
        if workers != 1 {
            return Err("a no-parallel build only supports one worker".into());
        }
        action(1)
    }
}

fn run(config: &Config) -> Result<String, String> {
    with_workers(config.workers, |actual_workers| {
        if actual_workers != config.workers {
            return Err("actual worker count differs from request".into());
        }
        let mut rows = Vec::new();
        for &operation in &config.operations {
            for &size in &config.sizes {
                for kind in [FixtureKind::Ones, FixtureKind::MixedSafe] {
                    rows.push(collect_case(config, operation, size, kind, actual_workers)?);
                }
            }
        }
        let timestamp_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|error| error.to_string())?
            .as_millis();
        let context = if cfg!(feature = "parallel") {
            "inside-local-rayon-worker"
        } else {
            "caller-thread"
        };
        Ok(format!("{{\"schemaVersion\":1,\"evidenceClass\":\"source-diagnostic-only\",\"fixtureContract\":\"reduction-safe-v1\",\"generatedAtUnixMs\":{timestamp_ms},\"profile\":{{\"parallelFeature\":{},\"debugAssertions\":{},\"targetArch\":\"{}\",\"targetOs\":\"{}\",\"executionContext\":\"{context}\",\"requestedWorkers\":{},\"actualWorkers\":{actual_workers}}},\"caseOrder\":\"operation-then-size-then-fixture\",\"rounds\":{},\"targetMs\":{},\"maxFixturePayloadBytes\":{},\"rows\":[{}]}}",
            cfg!(feature = "parallel"), cfg!(debug_assertions), std::env::consts::ARCH,
            std::env::consts::OS, config.workers, config.rounds, config.target_ms,
            MAX_SIZE * 8, rows.join(",")))
    })
}

fn main() {
    let result = parse_args(std::env::args().skip(1)).and_then(|config| match config {
        Some(config) => run(&config).map(|report| println!("{report}")),
        None => { println!("sum_dispatch [--operation sum|mean|prod|nansum|min|max|argmin|argmax]... [--size N]... [--workers 1|2] [--rounds 1..60] [--target-ms 1..1000]\nDefaults: sum at {:?}, workers=1, rounds=6, target-ms=10. At most 16 distinct sizes, each <=10000000; sequential ones/mixed-safe fixtures. Source diagnostic only; no-parallel builds require workers=1.", Config::default().sizes); Ok(()) }
    });
    if let Err(error) = result {
        eprintln!("sum_dispatch: {error}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(values: &[&str]) -> Result<Option<Config>, String> {
        parse_args(values.iter().map(|value| (*value).to_owned()))
    }

    #[test]
    fn defaults_and_local_selectors_are_bounded() -> Result<(), String> {
        assert_eq!(args(&[])?, Some(Config::default()));
        assert_eq!(args(&["--help"])?, None);
        let selected = args(&[
            "--operation",
            "max",
            "--operation",
            "sum",
            "--size",
            "17",
            "--size",
            "2",
            "--workers",
            "1",
            "--rounds",
            "2",
            "--target-ms",
            "1",
        ])?;
        assert_eq!(
            selected,
            Some(Config {
                operations: vec![5, 0],
                sizes: vec![17, 2],
                workers: 1,
                rounds: 2,
                target_ms: 1
            })
        );
        Ok(())
    }

    #[test]
    fn malformed_duplicate_and_excessive_requests_fail_closed() {
        for values in [
            vec!["--bad"],
            vec!["--size"],
            vec!["--size", "0"],
            vec!["--size", "1e3"],
            vec!["--size", "+1"],
            vec!["--size", "10000001"],
            vec!["--size", "1", "--size", "1"],
            vec!["--operation", "SUM"],
            vec!["--operation", "sum", "--operation", "sum"],
            vec!["--workers", "3"],
            vec!["--rounds", "61"],
            vec!["--target-ms", "1001"],
            vec!["--rounds", "1", "--rounds", "2"],
            vec!["--help", "--size", "1"],
            vec!["--size", "1", "--help"],
            vec!["--rounds", "60", "--target-ms", "1000"],
        ] {
            assert!(args(&values).is_err(), "{values:?}");
        }
        let too_many = (1..=17).flat_map(|size| ["--size".to_owned(), size.to_string()]);
        assert!(parse_args(too_many).is_err());
    }

    #[test]
    fn exact_fixture_oracles_hold_in_actual_worker_profiles() -> Result<(), String> {
        for workers in 1..=if cfg!(feature = "parallel") { 2 } else { 1 } {
            with_workers(workers, |actual| {
                assert_eq!(actual, workers);
                for size in [1, 2, 3, 17, 100_001, 500_001] {
                    for kind in [FixtureKind::Ones, FixtureKind::MixedSafe] {
                        let array = fixture(kind, size)?;
                        for (_, op) in OPERATIONS {
                            check_scalar(
                                reduce_to_scalar(op, &array).map_err(|error| error.to_string())?,
                                kind.expected(op, size),
                            )?;
                        }
                    }
                }
                Ok(())
            })?;
        }
        assert!(fixture(FixtureKind::Ones, 0).is_err());
        assert!(fixture(FixtureKind::Ones, MAX_SIZE + 1).is_err());
        assert!(check_scalar(f64::NAN, 1.0).is_err());
        assert!(check_scalar(2.0, 1.0).is_err());
        assert!(with_workers(0, |_| Ok(())).is_err());
        assert!(with_workers(3, |_| Ok(())).is_err());
        #[cfg(not(feature = "parallel"))]
        {
            assert!(args(&["--workers", "2"]).is_err());
            assert!(with_workers(2, |_| Ok(())).is_err());
        }
        Ok(())
    }

    #[test]
    fn synthetic_measurements_count_calls_reject_bad_clocks_and_bound_calibration(
    ) -> Result<(), String> {
        let mut calls = 0;
        let mut ticks = 0;
        let sample = measure(
            3,
            &mut || {
                calls += 1;
                Ok(1.0)
            },
            &mut || {
                ticks += 1;
                Duration::from_nanos(ticks * 10)
            },
        )?;
        assert_eq!(calls, 3);
        assert_eq!(
            sample,
            Sample {
                operations: 3,
                elapsed_ns: 10
            }
        );
        assert_eq!(calibrated_calls(&sample, 100, 50), 30);
        assert_eq!(calibrated_calls(&sample, 1, 50), 1);
        assert_eq!(calibrated_calls(&sample, 1_000_000, 50), 50);
        assert!(sample.json().contains("\"elapsedNs\":10"));
        assert!(measure(0, &mut || Ok(1.0), &mut || Duration::ZERO).is_err());
        assert!(measure(MAX_CALLS + 1, &mut || Ok(1.0), &mut || Duration::ZERO).is_err());
        assert!(measure(1, &mut || Ok(1.0), &mut || Duration::ZERO).is_err());
        assert_eq!(
            measure(1, &mut || Err("fixture failed".into()), &mut || {
                Duration::ZERO
            }),
            Err("fixture failed".into())
        );
        let mut calls = 0;
        let mut ticks = 0;
        let (selected, samples) = calibrate(
            5,
            80,
            &mut || {
                calls += 1;
                Ok(1.0)
            },
            &mut || {
                ticks += 1;
                Duration::from_nanos(ticks)
            },
        )?;
        assert_eq!(selected, 5);
        assert_eq!(calls, 12);
        assert_eq!(
            samples
                .iter()
                .map(|sample| sample.operations)
                .collect::<Vec<_>>(),
            [1, 2, 4, 5]
        );
        assert!(calibrate(0, 80, &mut || Ok(1.0), &mut || Duration::ZERO).is_err());
        assert!(calibrate(5, 0, &mut || Ok(1.0), &mut || Duration::ZERO).is_err());
        Ok(())
    }
}
