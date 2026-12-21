//! Report-only matched-layout diagnostic, not protected evidence or a JS lifetime benchmark.
//! `--list` exposes the versioned catalogue mirrored by benchmarks/layout-cases.mjs.
//! Timed operations include immediate result destruction; fixture setup, validation,
//! and materialization are untimed. No allocator, RSS or hardware-counter claim is made.

use ndarx_core::blas::{configured_matmul_backend, matmul};
use ndarx_core::ufunc::{binary_ufunc, BinaryOp};
use ndarx_core::{DType, NdArray};
use std::hint::black_box;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const CONTRACT_VERSION: usize = 1;
const FIXTURE_ID: &str = "ndarx-layout-fixtures-v1";
const SENTINEL: f64 = -987654.25;
const MAX_PAYLOAD_BYTES: usize = 64 * 1024 * 1024;
const MAX_OPERATIONS: usize = 1_000_000;
const MAX_FIXED_WORK: usize = 2_000_000_000;
const MAX_REQUESTED_MS: usize = 120_000;
const WARMUP_OPERATIONS: usize = 3;

#[derive(Clone, Copy, Debug, PartialEq)]
enum Operation {
    Add,
    Copy,
    Matmul,
}
impl Operation {
    fn name(self) -> &'static str {
        match self {
            Self::Add => "add",
            Self::Copy => "copy",
            Self::Matmul => "matmul",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Layout {
    Contiguous,
    Stride2,
    Reverse2,
    Transpose,
}
impl Layout {
    fn name(self) -> &'static str {
        match self {
            Self::Contiguous => "contiguous",
            Self::Stride2 => "stride2",
            Self::Reverse2 => "reverse2",
            Self::Transpose => "transpose",
        }
    }
}
const LAYOUTS: [Layout; 4] = [
    Layout::Contiguous,
    Layout::Stride2,
    Layout::Reverse2,
    Layout::Transpose,
];

#[derive(Clone, Debug, PartialEq)]
struct Case {
    id: String,
    operation: Operation,
    layout: Layout,
    a_shape: Vec<usize>,
    b_shape: Option<Vec<usize>>,
    output_shape: Vec<usize>,
}

fn product(shape: &[usize]) -> Result<usize, String> {
    if shape.is_empty() || shape.len() > 3 || shape.contains(&0) {
        return Err("fixture shape must have one to three positive dimensions".into());
    }
    shape.iter().try_fold(1usize, |count, &dimension| {
        count
            .checked_mul(dimension)
            .ok_or("fixture shape product overflow".into())
    })
}
fn shape_id(shape: &[usize]) -> String {
    shape
        .iter()
        .map(usize::to_string)
        .collect::<Vec<_>>()
        .join("x")
}

impl Case {
    fn new(
        operation: Operation,
        layout: Layout,
        a_shape: &[usize],
        b_shape: Option<&[usize]>,
        output_shape: &[usize],
    ) -> Self {
        Self {
            id: format!(
                "{}-{}{}-{}",
                operation.name(),
                shape_id(a_shape),
                b_shape.map_or_else(String::new, |shape| format!("-by-{}", shape_id(shape))),
                layout.name()
            ),
            operation,
            layout,
            a_shape: a_shape.to_vec(),
            b_shape: b_shape.map(<[usize]>::to_vec),
            output_shape: output_shape.to_vec(),
        }
    }
    fn output_bytes(&self) -> Result<usize, String> {
        product(&self.output_shape)?
            .checked_mul(8)
            .ok_or("output payload overflow".into())
    }
    fn fixture_bytes(&self) -> Result<usize, String> {
        let mut elements = product(&physical_shape(&self.a_shape, self.layout)?)?;
        if let Some(shape) = &self.b_shape {
            elements = elements
                .checked_add(product(&physical_shape(shape, self.layout)?)?)
                .ok_or("input payload overflow")?;
        }
        elements
            .checked_mul(8)
            .ok_or("input payload overflow".into())
    }
    fn validate(&self) -> Result<(), String> {
        let output = self.output_bytes()?;
        let budget = output
            .checked_mul(4)
            .and_then(|scratch| self.fixture_bytes().ok()?.checked_add(scratch))
            .filter(|&bytes| bytes <= MAX_PAYLOAD_BYTES)
            .ok_or("fixture and validation payload exceeds 64 MiB")?;
        if budget == 0 {
            return Err("empty payload is not a diagnostic case".into());
        }
        match self.operation {
            Operation::Copy if self.b_shape.is_none() && self.a_shape == self.output_shape => {}
            Operation::Add
                if self.b_shape.as_ref() == Some(&self.a_shape)
                    && self.a_shape == self.output_shape => {}
            Operation::Matmul => {
                let b = self.b_shape.as_ref().ok_or("matmul needs two operands")?;
                let rank = self.a_shape.len();
                if !(2..=3).contains(&rank)
                    || b.len() != rank
                    || self.output_shape.len() != rank
                    || self.a_shape[..rank - 2] != b[..rank - 2]
                    || self.output_shape[..rank - 2] != self.a_shape[..rank - 2]
                    || self.a_shape[rank - 1] != b[rank - 2]
                    || self.output_shape[rank - 2] != self.a_shape[rank - 2]
                    || self.output_shape[rank - 1] != b[rank - 1]
                    || self.a_shape[rank - 1] > 65
                {
                    return Err(
                        "matmul fixture dimensions do not match the bounded catalogue contract"
                            .into(),
                    );
                }
            }
            _ => return Err("operation fixture shape mismatch".into()),
        }
        Ok(())
    }
    fn json(&self) -> Result<String, String> {
        Ok(format!("{{\"id\":\"{}\",\"operation\":\"{}\",\"layout\":\"{}\",\"aShape\":{:?},\"bShape\":{},\"outputShape\":{:?},\"outputPayloadBytes\":{}}}",
            self.id, self.operation.name(), self.layout.name(), self.a_shape,
            self.b_shape.as_ref().map_or_else(|| "null".into(), |shape| format!("{shape:?}")), self.output_shape, self.output_bytes()?))
    }
}

fn catalogue() -> Vec<Case> {
    let mut cases = Vec::new();
    for operation in [Operation::Add, Operation::Copy] {
        for size in [
            999, 1000, 1001, 99999, 100000, 100001, 999999, 1000000, 1000001,
        ] {
            for layout in &LAYOUTS[..3] {
                cases.push(Case::new(
                    operation,
                    *layout,
                    &[size],
                    (operation == Operation::Add).then_some(&[size][..]),
                    &[size],
                ));
            }
        }
        for layout in LAYOUTS {
            cases.push(Case::new(
                operation,
                layout,
                &[64, 64],
                (operation == Operation::Add).then_some(&[64, 64][..]),
                &[64, 64],
            ));
        }
    }
    for (a, b, out) in [
        (vec![63, 63], vec![63, 63], vec![63, 63]),
        (vec![64, 64], vec![64, 64], vec![64, 64]),
        (vec![65, 65], vec![65, 65], vec![65, 65]),
        (vec![128, 32], vec![32, 16], vec![128, 16]),
        (vec![16, 32], vec![32, 128], vec![16, 128]),
        (vec![2, 2, 3], vec![2, 3, 2], vec![2, 2, 2]),
        (vec![2, 16, 32], vec![2, 32, 24], vec![2, 16, 24]),
    ] {
        for layout in LAYOUTS {
            cases.push(Case::new(Operation::Matmul, layout, &a, Some(&b), &out));
        }
    }
    cases
}

fn default_case(case: &Case) -> bool {
    if case.operation != Operation::Matmul {
        return if case.a_shape.len() == 1 {
            case.a_shape[0] == 1000
        } else {
            case.layout == Layout::Transpose
        };
    }
    case.a_shape[0] == 64
        || (case.layout == Layout::Contiguous && ![63, 65].contains(&case.a_shape[0]))
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Window {
    TargetMs(usize),
    Iterations(usize),
}
#[derive(Debug, PartialEq)]
struct Config {
    cases: Vec<Case>,
    rounds: usize,
    window: Window,
}
#[derive(Debug, PartialEq)]
enum Command {
    Help,
    List,
    Run(Config),
}
fn positive(raw: &str) -> Result<usize, String> {
    if raw.is_empty() || !raw.bytes().all(|byte| byte.is_ascii_digit()) {
        return Err("expected a positive decimal integer".into());
    }
    raw.parse::<usize>()
        .ok()
        .filter(|&value| value > 0)
        .ok_or("positive integer is out of bounds".into())
}

fn parse_args(args: impl IntoIterator<Item = String>) -> Result<Command, String> {
    let args = args.into_iter().collect::<Vec<_>>();
    if args == ["--help"] {
        return Ok(Command::Help);
    }
    if args == ["--list"] {
        return Ok(Command::List);
    }
    let all = catalogue();
    let mut cases = Vec::new();
    let mut rounds = 6;
    let mut window = Window::TargetMs(10);
    let mut seen = Vec::new();
    let mut values = args.iter();
    while let Some(flag) = values.next() {
        if !["--case", "--rounds", "--target-ms", "--iterations"].contains(&flag.as_str()) {
            return Err(format!("unknown or combined standalone option: {flag}"));
        }
        if flag != "--case" && seen.contains(flag) {
            return Err(format!("duplicate option: {flag}"));
        }
        let value = values
            .next()
            .ok_or_else(|| format!("{flag} needs a value"))?;
        match flag.as_str() {
            "--case" => {
                let case = all
                    .iter()
                    .find(|case| case.id == *value)
                    .ok_or_else(|| format!("unknown case: {value}"))?;
                if cases.contains(case) {
                    return Err(format!("duplicate case: {value}"));
                }
                cases.push(case.clone());
            }
            "--rounds" => {
                rounds = positive(value)?;
                if rounds > 60 {
                    return Err("rounds must be in 1..=60".into());
                }
            }
            "--target-ms" => {
                let time = positive(value)?;
                if time > 1000 {
                    return Err("target milliseconds must be in 1..=1000".into());
                }
                window = Window::TargetMs(time);
            }
            "--iterations" => {
                let count = positive(value)?;
                if count > MAX_OPERATIONS {
                    return Err("iteration count exceeds its cap".into());
                }
                window = Window::Iterations(count);
            }
            _ => return Err("unsupported option".into()),
        }
        seen.push(flag.clone());
    }
    if seen.iter().any(|flag| flag == "--target-ms")
        && seen.iter().any(|flag| flag == "--iterations")
    {
        return Err("--iterations and --target-ms are mutually exclusive".into());
    }
    if cases.is_empty() {
        cases = all.into_iter().filter(default_case).collect();
    }
    for case in &cases {
        case.validate()?;
    }
    match window {
        Window::TargetMs(ms) => {
            if cases
                .len()
                .checked_mul(rounds)
                .and_then(|count| count.checked_mul(ms))
                .is_none_or(|total| total > MAX_REQUESTED_MS)
            {
                return Err("requested timing windows exceed 120 seconds".into());
            }
        }
        Window::Iterations(iterations) => {
            let mut work = 0usize;
            for case in &cases {
                let scale = if case.operation == Operation::Matmul {
                    *case.a_shape.last().ok_or("missing contraction axis")?
                } else {
                    1
                };
                work = product(&case.output_shape)?
                    .checked_mul(scale)
                    .and_then(|count| count.checked_add(work))
                    .ok_or("fixed work overflow")?;
            }
            if work
                .checked_mul(rounds)
                .and_then(|count| count.checked_mul(iterations))
                .is_none_or(|total| total > MAX_FIXED_WORK)
            {
                return Err(
                    "fixed-iteration logical work exceeds two billion elements/products".into(),
                );
            }
        }
    }
    Ok(Command::Run(Config {
        cases,
        rounds,
        window,
    }))
}

fn logical_value(index: usize, operand: usize) -> f64 {
    if operand == 0 {
        (((index * 17 + 3) % 257) as f64 - 128.0) / 16.0
    } else {
        (((index * 29 + 11) % 251) as f64 - 125.0) / 32.0
    }
}
fn physical_shape(shape: &[usize], layout: Layout) -> Result<Vec<usize>, String> {
    product(shape)?;
    let mut physical = shape.to_vec();
    let last = shape.len() - 1;
    match layout {
        Layout::Stride2 | Layout::Reverse2 => {
            physical[last] = shape[last]
                .checked_mul(2)
                .and_then(|size| size.checked_add(1))
                .ok_or("physical shape overflow")?
        }
        Layout::Transpose => {
            if last == 0 {
                return Err("transpose requires at least two axes".into());
            }
            physical.swap(last - 1, last);
        }
        Layout::Contiguous => {}
    }
    Ok(physical)
}
fn physical_index(index: usize, shape: &[usize], layout: Layout) -> usize {
    let last = shape.len() - 1;
    let columns = shape[last];
    match layout {
        Layout::Contiguous => index,
        Layout::Stride2 | Layout::Reverse2 => {
            index / columns * (2 * columns + 1)
                + if layout == Layout::Stride2 {
                    1 + 2 * (index % columns)
                } else {
                    2 * columns - 1 - 2 * (index % columns)
                }
        }
        Layout::Transpose => {
            let rows = shape[last - 1];
            let matrix = rows * columns;
            index / matrix * matrix + (index % columns) * rows + (index % matrix) / columns
        }
    }
}
fn physical_value(index: usize, shape: &[usize], layout: Layout, operand: usize) -> f64 {
    let last = shape.len() - 1;
    let columns = shape[last];
    let logical = match layout {
        Layout::Contiguous => index,
        Layout::Stride2 | Layout::Reverse2 => {
            let physical_columns = 2 * columns + 1;
            let column = index % physical_columns;
            if column.is_multiple_of(2) {
                return SENTINEL;
            }
            index / physical_columns * columns
                + if layout == Layout::Stride2 {
                    (column - 1) / 2
                } else {
                    (2 * columns - 1 - column) / 2
                }
        }
        Layout::Transpose => {
            let rows = shape[last - 1];
            let matrix = rows * columns;
            index / matrix * matrix + (index % rows) * columns + (index % matrix) / rows
        }
    };
    logical_value(logical, operand)
}

struct Input {
    owner: NdArray,
    view: NdArray,
    shape: Vec<usize>,
    physical_shape: Vec<usize>,
    layout: Layout,
    operand: usize,
}
impl Input {
    fn new(shape: &[usize], layout: Layout, operand: usize) -> Result<Self, String> {
        let physical_shape = physical_shape(shape, layout)?;
        let count = product(&physical_shape)?;
        if count
            .checked_mul(8)
            .is_none_or(|bytes| bytes > MAX_PAYLOAD_BYTES)
        {
            return Err("input payload exceeds 64 MiB".into());
        }
        let mut values = vec![SENTINEL; count];
        for index in 0..product(shape)? {
            values[physical_index(index, shape, layout)] = logical_value(index, operand);
        }
        let owner = NdArray::from_f64_vec_owned(values, &physical_shape, DType::Float64)
            .map_err(|error| error.to_string())?;
        let last = shape.len() - 1;
        let dimension =
            isize::try_from(shape[last]).map_err(|_| "dimension exceeds signed slice bounds")?;
        let view = match layout {
            Layout::Contiguous => owner.view(),
            Layout::Stride2 => owner
                .slice_axis(last, Some(1), Some(2 * dimension), 2)
                .map_err(|error| error.to_string())?,
            Layout::Reverse2 => owner
                .slice_axis(last, Some(2 * dimension - 1), Some(0), -2)
                .map_err(|error| error.to_string())?,
            Layout::Transpose => {
                let mut axes = (0..shape.len())
                    .map(|axis| axis as isize)
                    .collect::<Vec<_>>();
                axes.swap(last - 1, last);
                owner
                    .transpose_axes(&axes)
                    .map_err(|error| error.to_string())?
            }
        };
        Ok(Self {
            owner,
            view,
            shape: shape.to_vec(),
            physical_shape,
            layout,
            operand,
        })
    }
    fn validate(&self) -> Result<(), String> {
        if self.view.shape() != self.shape
            || self.owner.shape() != self.physical_shape
            || self.view.dtype() != DType::Float64
            || self.owner.dtype() != DType::Float64
            || !self.view.shares_storage(&self.owner)
        {
            return Err("input shape, dtype or shared view ownership changed".into());
        }
        let last = self.shape.len() - 1;
        let mut strides =
            NdArray::try_c_strides(&self.physical_shape, 8).map_err(|error| error.to_string())?;
        let expected_offset = match self.layout {
            Layout::Contiguous => 0,
            Layout::Stride2 => {
                strides[last] *= 2;
                8
            }
            Layout::Reverse2 => {
                strides[last] *= -2;
                (2 * self.shape[last] - 1) * 8
            }
            Layout::Transpose => {
                strides.swap(last - 1, last);
                0
            }
        };
        if self.view.strides_bytes() != strides
            || self.view.offset() != expected_offset
            || self.view.is_c_contiguous() != (self.layout == Layout::Contiguous)
        {
            return Err("input stride, offset or layout changed".into());
        }
        let values = self.view.to_f64_vec().map_err(|error| error.to_string())?;
        for (index, value) in values.iter().enumerate() {
            if *value != logical_value(index, self.operand) {
                return Err(format!("logical input changed at {index}"));
            }
        }
        drop(values);
        let bytes = self.owner.snapshot_buffer();
        if bytes.len() != product(&self.physical_shape)? * 8 {
            return Err("input backing byte length changed".into());
        }
        for (index, chunk) in bytes.chunks_exact(8).enumerate() {
            let mut value = [0; 8];
            value.copy_from_slice(chunk);
            if f64::from_ne_bytes(value).to_bits()
                != physical_value(index, &self.shape, self.layout, self.operand).to_bits()
            {
                return Err(format!("input backing/sentinel changed at {index}"));
            }
        }
        Ok(())
    }
    fn json(&self) -> String {
        format!("{{\"shape\":{:?},\"strides\":{:?},\"stridesBytes\":{:?},\"offsetBytes\":{},\"dtype\":\"float64\",\"size\":{},\"isCContiguous\":{},\"isFContiguous\":{},\"physicalShape\":{:?},\"physicalPayloadBytes\":{}}}",
        self.view.shape(), self.view.strides_elements(), self.view.strides_bytes(), self.view.offset(), self.view.size(),
        self.view.is_c_contiguous(), self.view.is_f_contiguous(), self.physical_shape, self.owner.nbytes())
    }
}

struct Fixture {
    a: Input,
    b: Option<Input>,
    expected: Vec<f64>,
}
fn oracle(case: &Case) -> Result<Vec<f64>, String> {
    let size = product(&case.output_shape)?;
    if case.operation != Operation::Matmul {
        return Ok((0..size)
            .map(|index| {
                logical_value(index, 0)
                    + if case.operation == Operation::Add {
                        logical_value(index, 1)
                    } else {
                        0.0
                    }
            })
            .collect());
    }
    let rank = case.a_shape.len();
    let (m, k, n) = (
        case.a_shape[rank - 2],
        case.a_shape[rank - 1],
        case.output_shape[rank - 1],
    );
    Ok((0..size)
        .map(|index| {
            let batch = index / (m * n);
            let row = (index % (m * n)) / n;
            let column = index % n;
            (0..k)
                .map(|inner| {
                    logical_value(batch * m * k + row * k + inner, 0)
                        * logical_value(batch * k * n + inner * n + column, 1)
                })
                .sum()
        })
        .collect())
}
impl Fixture {
    fn new(case: &Case) -> Result<Self, String> {
        case.validate()?;
        Ok(Self {
            a: Input::new(&case.a_shape, case.layout, 0)?,
            b: case
                .b_shape
                .as_ref()
                .map(|shape| Input::new(shape, case.layout, 1))
                .transpose()?,
            expected: oracle(case)?,
        })
    }
    fn execute(&self, operation: Operation) -> Result<NdArray, String> {
        let a = black_box(&self.a.view);
        match operation {
            Operation::Copy => Ok(a.clone()),
            Operation::Add => binary_ufunc(
                BinaryOp::Add,
                a,
                black_box(&self.b.as_ref().ok_or("missing Add operand")?.view),
            )
            .map_err(|error| error.to_string()),
            Operation::Matmul => matmul(
                a,
                black_box(&self.b.as_ref().ok_or("missing matmul operand")?.view),
            )
            .map_err(|error| error.to_string()),
        }
    }
    fn check_output(&self, case: &Case, output: &NdArray) -> Result<(), String> {
        if output.shape() != case.output_shape
            || output.dtype() != DType::Float64
            || !output.is_c_contiguous()
            || output.shares_storage(&self.a.owner)
            || self
                .b
                .as_ref()
                .is_some_and(|input| output.shares_storage(&input.owner))
        {
            return Err("output shape, dtype, layout or nonalias contract failed".into());
        }
        if output.to_f64_vec().map_err(|error| error.to_string())? != self.expected {
            return Err("complete output oracle mismatch".into());
        }
        Ok(())
    }
    fn validate(&self, case: &Case) -> Result<(), String> {
        self.a.validate()?;
        if let Some(b) = &self.b {
            b.validate()?;
            if self.a.owner.shares_storage(&b.owner) {
                return Err("input operands alias".into());
            }
        }
        let first = self.execute(case.operation)?;
        let second = self.execute(case.operation)?;
        self.check_output(case, &first)?;
        self.check_output(case, &second)?;
        if first.shares_storage(&second) {
            return Err("independently live outputs alias".into());
        }
        let indices = vec![0; case.output_shape.len()];
        first
            .set_item_scalar(&indices, SENTINEL)
            .map_err(|error| error.to_string())?;
        if second.item(&indices).map_err(|error| error.to_string())? != self.expected[0] {
            return Err("mutation leaked between live outputs".into());
        }
        drop(first);
        drop(second);
        self.a.validate()?;
        if let Some(b) = &self.b {
            b.validate()?;
        }
        Ok(())
    }
}

#[derive(Debug, PartialEq)]
struct Sample {
    operations: usize,
    elapsed_ns: u128,
    target_reached: bool,
}
fn measure<T>(
    mut operation: impl FnMut() -> Result<T, String>,
    window: Window,
    mut clock: impl FnMut() -> Duration,
) -> Result<Sample, String> {
    let start = clock();
    let mut operations = 0;
    let maximum = match window {
        Window::Iterations(count) => count,
        Window::TargetMs(_) => MAX_OPERATIONS,
    };
    if maximum == 0 || maximum > MAX_OPERATIONS {
        return Err("invalid operation count".into());
    }
    loop {
        drop(black_box(operation()?));
        operations += 1;
        if matches!(window, Window::Iterations(_)) && operations < maximum {
            continue;
        }
        let elapsed = clock().checked_sub(start).ok_or("clock moved backwards")?;
        let target_reached = match window {
            Window::Iterations(_) => true,
            Window::TargetMs(ms) => elapsed >= Duration::from_millis(ms as u64),
        };
        if target_reached || operations == maximum {
            if elapsed.is_zero() {
                return Err("no measurable elapsed time; increase iterations".into());
            }
            return Ok(Sample {
                operations,
                elapsed_ns: elapsed.as_nanos(),
                target_reached,
            });
        }
    }
}

fn report_case(case: &Case, config: &Config) -> Result<String, String> {
    let fixture = Fixture::new(case)?;
    fixture.validate(case)?;
    for _ in 0..WARMUP_OPERATIONS {
        drop(black_box(fixture.execute(case.operation)?));
    }
    let mut samples = Vec::new();
    for round in 1..=config.rounds {
        let origin = Instant::now();
        let sample = measure(
            || fixture.execute(case.operation),
            config.window,
            || origin.elapsed(),
        )?;
        fixture.validate(case)?;
        samples.push(format!(
            "{{\"round\":{round},\"operations\":{},\"elapsedNs\":{},\"targetReached\":{}}}",
            sample.operations, sample.elapsed_ns, sample.target_reached
        ));
    }
    Ok(format!("{{\"case\":{},\"inputs\":{{\"a\":{},\"b\":{}}},\"fixturePayloadBytes\":{},\"correctness\":\"complete-oracle-and-backing-pass\",\"samples\":[{}]}}",
        case.json()?, fixture.a.json(), fixture.b.as_ref().map_or_else(|| "null".into(), Input::json), case.fixture_bytes()?, samples.join(",")))
}
fn list_json() -> Result<String, String> {
    Ok(format!(
        "{{\"contractVersion\":{CONTRACT_VERSION},\"fixtureId\":\"{FIXTURE_ID}\",\"cases\":[{}]}}",
        catalogue()
            .iter()
            .map(Case::json)
            .collect::<Result<Vec<_>, _>>()?
            .join(",")
    ))
}
fn run() -> Result<(), String> {
    let config = match parse_args(std::env::args().skip(1))? {
        Command::Help => {
            println!("Usage: cargo run --release --locked -p ndarx-core --example layout_matmul -- [options]\n\
          --list                 Print the shared 90-case JSON catalogue; no arrays or timings\n\
          --case ID              Select a known case; repeat without duplicates (default: 16 focused cases)\n\
          --rounds N             Raw rounds, 1..60 (default 6)\n\
          --target-ms N          Window target, 1..1000 (default 10), maximum one million operations\n\
          --iterations N         Exact operations/window; excludes --target-ms; bounded total logical work\n\
          --help                 Standalone help; no arrays or timings\n\
          JSON is printed only after complete validation. Caller owns capture/publication.\n\
          Core allocation and immediate destruction are timed; not equivalent to JS finalizer lifetimes.");
            return Ok(());
        }
        Command::List => {
            println!("{}", list_json()?);
            return Ok(());
        }
        Command::Run(config) => config,
    };
    if cfg!(debug_assertions) {
        return Err("timing requires a release build; use --release".into());
    }
    std::env::set_var("RAYON_NUM_THREADS", "1");
    #[cfg(feature = "parallel")]
    let threads = {
        rayon::ThreadPoolBuilder::new()
            .num_threads(1)
            .build_global()
            .map_err(|error| error.to_string())?;
        rayon::current_num_threads()
    };
    #[cfg(not(feature = "parallel"))]
    let threads = 0;
    let started = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_millis();
    let reports = config
        .cases
        .iter()
        .map(|case| report_case(case, &config))
        .collect::<Result<Vec<_>, _>>()?;
    let window = match config.window {
        Window::TargetMs(ms) => format!("{{\"mode\":\"target\",\"targetMs\":{ms}}}"),
        Window::Iterations(count) => format!("{{\"mode\":\"fixed\",\"iterations\":{count}}}"),
    };
    println!("{{\"schemaVersion\":1,\"suite\":\"ndarx-core-layout-matmul\",\"diagnosticOnly\":true,\"contractVersion\":{CONTRACT_VERSION},\"fixtureId\":\"{FIXTURE_ID}\",\"startedAtUnixMs\":{started},\"debugAssertions\":false,\"parallelFeature\":{},\"rayonThreads\":{threads},\"matmulBackend\":\"{}\",\"rounds\":{},\"window\":{window},\"maxOperationsPerSample\":{MAX_OPERATIONS},\"maxDiagnosticPayloadBytes\":{MAX_PAYLOAD_BYTES},\"warmupOperations\":{WARMUP_OPERATIONS},\"contracts\":{{\"lifetime\":\"core operation and immediate result destruction timed together; not a JS latest/batch/finalizer contract\",\"copy\":\"deep C-contiguous NdArray::clone, never the potentially aliasing to_c_contiguous\",\"validation\":\"full dyadic oracle, dtype/shape/layout, distinct live output storage and complete persistent input backing checked outside timing\",\"setup\":\"inverse-filled float64 constructors and shared layout views excluded; correctness and warmup perturb allocator/cache/pool state\",\"measurement\":\"fixed selected case order; raw rounds; target clock polled after each immediate drop, fixed iterations checked only at window end; warmed shared pool; no cross-case counterbalance\",\"memory\":\"fixture/validation payload bounds exclude metadata, internal kernel temporaries, pool retention and allocator overhead; no RSS/allocation-count/hardware-counter or protected-evidence claim\",\"threading\":\"Rayon fixed to one; optional self-threading backend threads are not controlled or observed; no-default-features disables Rayon, not CPU SIMD\"}},\"cases\":[{}]}}",
        cfg!(feature = "parallel"), configured_matmul_backend(), config.rounds, reports.join(","));
    Ok(())
}
fn main() {
    if let Err(error) = run() {
        eprintln!("layout_matmul: {error}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;
    use std::rc::Rc;
    fn parse(args: &[&str]) -> Result<Command, String> {
        parse_args(args.iter().map(|arg| (*arg).to_owned()))
    }

    #[test]
    fn catalogue_and_cli_are_bounded_and_explicit() -> Result<(), String> {
        let cases = catalogue();
        assert_eq!(cases.len(), 90);
        for (index, case) in cases.iter().enumerate() {
            case.validate()?;
            assert!(!cases[..index].iter().any(|other| other.id == case.id));
        }
        assert_eq!(cases.iter().filter(|case| default_case(case)).count(), 16);
        assert_eq!(parse(&["--help"])?, Command::Help);
        assert_eq!(parse(&["--list"])?, Command::List);
        for args in [
            vec!["--help", "--list"],
            vec!["--list", "--rounds", "1"],
            vec!["--case", "missing"],
            vec!["--rounds", "0"],
            vec!["--rounds", "+1"],
            vec!["--rounds", "61"],
            vec!["--rounds", "1", "--rounds", "2"],
            vec!["--target-ms", "0"],
            vec!["--target-ms", "1001"],
            vec!["--iterations", "0"],
            vec!["--iterations", "1000001"],
            vec!["--iterations", "1", "--target-ms", "1"],
            vec!["--iterations", "1000000"],
            vec!["--target-ms", "1000", "--rounds", "60"],
            vec!["--case"],
            vec!["--unknown"],
            vec![
                "--case",
                "copy-1000-contiguous",
                "--case",
                "copy-1000-contiguous",
            ],
        ] {
            assert!(parse(&args).is_err(), "accepted {args:?}");
        }
        let Command::Run(config) = parse(&[
            "--case",
            "copy-1000-stride2",
            "--rounds",
            "2",
            "--iterations",
            "3",
        ])?
        else {
            return Err("expected run config".into());
        };
        assert_eq!(config.cases.len(), 1);
        assert_eq!(config.window, Window::Iterations(3));
        assert!(physical_shape(&[usize::MAX], Layout::Stride2).is_err());
        assert!(physical_shape(&[1], Layout::Transpose).is_err());
        assert!(Input::new(&[MAX_PAYLOAD_BYTES], Layout::Contiguous, 0).is_err());
        assert!(list_json()?.contains("\"outputPayloadBytes\":8000008"));
        Ok(())
    }

    #[test]
    fn every_layout_preserves_logical_values_and_complete_backing() -> Result<(), String> {
        for shape in [vec![3, 5], vec![2, 3, 5]] {
            for layout in LAYOUTS {
                for operand in 0..2 {
                    let input = Input::new(&shape, layout, operand)?;
                    input.validate()?;
                    if layout == Layout::Stride2 || layout == Layout::Reverse2 {
                        input
                            .owner
                            .set_item_scalar(&vec![0; shape.len()], 0.0)
                            .map_err(|error| error.to_string())?;
                        assert!(
                            input.validate().is_err(),
                            "unused backing sentinels must be checked"
                        );
                    }
                }
            }
        }
        Ok(())
    }

    #[test]
    fn add_copy_and_matmul_have_exact_oracles_and_independent_outputs() -> Result<(), String> {
        for layout in LAYOUTS {
            for operation in [Operation::Add, Operation::Copy] {
                let case = Case::new(
                    operation,
                    layout,
                    &[3, 5],
                    (operation == Operation::Add).then_some(&[3, 5][..]),
                    &[3, 5],
                );
                Fixture::new(&case)?.validate(&case)?;
            }
            for (a, b, out) in [
                (vec![3, 5], vec![5, 2], vec![3, 2]),
                (vec![2, 3, 5], vec![2, 5, 2], vec![2, 3, 2]),
            ] {
                let case = Case::new(Operation::Matmul, layout, &a, Some(&b), &out);
                let fixture = Fixture::new(&case)?;
                fixture.validate(&case)?;
                let output = fixture.execute(Operation::Matmul)?;
                output
                    .set_item_scalar(&vec![0; out.len()], 0.0)
                    .map_err(|error| error.to_string())?;
                assert!(fixture.check_output(&case, &output).is_err());
            }
        }
        Ok(())
    }

    #[test]
    fn synthetic_clock_windows_drop_each_output_and_bound_counts() -> Result<(), String> {
        struct Dropped(Rc<Cell<usize>>);
        impl Drop for Dropped {
            fn drop(&mut self) {
                self.0.set(self.0.get() + 1);
            }
        }
        let drops = Rc::new(Cell::new(0));
        let mut calls = 0;
        let mut ticks = 0;
        let sample = measure(
            || {
                assert_eq!(drops.get(), calls);
                calls += 1;
                Ok(Dropped(Rc::clone(&drops)))
            },
            Window::Iterations(3),
            || {
                ticks += 1;
                Duration::from_nanos(ticks)
            },
        )?;
        assert_eq!(calls, 3);
        assert_eq!(drops.get(), 3);
        assert_eq!(ticks, 2);
        assert_eq!(sample.operations, 3);
        assert_eq!(sample.elapsed_ns, 1);
        let mut time = 0;
        let mut count = 0;
        let target = measure(
            || {
                count += 1;
                Ok(())
            },
            Window::TargetMs(3),
            || {
                time += 1;
                Duration::from_millis(time)
            },
        )?;
        assert_eq!(count, 3);
        assert!(target.target_reached);
        assert!(measure(|| Ok(()), Window::Iterations(0), || Duration::ZERO).is_err());
        assert!(measure(|| Ok(()), Window::Iterations(1), || Duration::ZERO).is_err());
        let error = measure(
            || Err::<(), _>("operation failed".into()),
            Window::Iterations(3),
            || Duration::ZERO,
        );
        assert_eq!(error, Err("operation failed".into()));
        Ok(())
    }
}
