#!/usr/bin/env python3
"""Manifest-driven NumPy comparison runner for ndarx.

The script is one-shot and non-interactive. Human-readable output is the
default; ``--json`` emits a machine-readable report consumed by
``benchmarks/comparison-report.mjs``.

Every measurement is keyed by an explicit case in the selected manifest so
operation, shape, dtype, input fixture, allocation contract, and thread policy
cannot be accidentally mixed after measurement.
"""

from __future__ import annotations

import argparse
import contextlib
import gc
import hashlib
import io
import json
import math
import os
import platform
import statistics
import sys
import time
from importlib.metadata import PackageNotFoundError, version as package_version
from pathlib import Path
from typing import Any, Callable


HERE = Path(__file__).resolve().parent
DEFAULT_MANIFEST = HERE / "comparison-cases.json"
MANIFEST_SCHEMA_VERSION = 1
CURRENT_ALPHA_MANIFEST_SCHEMA_VERSION = 2
CURRENT_ALPHA_POLICY = "alpha-current-numpy-v1"
REPORT_SCHEMA_VERSION = 3
MAX_SAFE_INTEGER = 2**53 - 1


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    parser.add_argument("--target-ms", type=float, default=150.0)
    parser.add_argument("--rounds", type=int, default=12)
    parser.add_argument("--warmup", type=int, default=3)
    parser.add_argument(
        "--threads",
        default="1",
        help="1, another positive integer, or inherited",
    )
    parser.add_argument("--allocation-budget-mib", type=float, default=128.0)
    parser.add_argument("--case", action="append", dest="case_ids")
    parser.add_argument("--json", action="store_true", dest="json_output")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if not math.isfinite(args.target_ms) or args.target_ms <= 0:
        parser.error("--target-ms must be positive and finite")
    if args.rounds <= 0:
        parser.error("--rounds must be positive")
    if args.warmup < 0:
        parser.error("--warmup must be non-negative")
    if args.threads != "inherited":
        try:
            threads = int(args.threads)
        except ValueError:
            parser.error("--threads must be inherited or a positive integer")
        if threads <= 0:
            parser.error("--threads must be inherited or a positive integer")
    if not math.isfinite(args.allocation_budget_mib) or args.allocation_budget_mib <= 0:
        parser.error("--allocation-budget-mib must be positive and finite")
    allocation_budget_bytes = args.allocation_budget_mib * 1024 * 1024
    if not 1 <= allocation_budget_bytes <= MAX_SAFE_INTEGER:
        parser.error("--allocation-budget-mib must encode 1 to 2^53-1 bytes")
    return args


ARGS = parse_args()
ALLOCATION_ITERATION_BUDGET_BYTES = int(ARGS.allocation_budget_mib * 1024 * 1024)
ABSOLUTE_ITERATION_CAP = 5_000_000
# Shared comparison protocol version; CPython reference-deallocation is unchanged.
LIFECYCLE_POLICY = f"bounded-output-{ALLOCATION_ITERATION_BUDGET_BYTES}-bytes-v3"

# Thread libraries inspect these variables while NumPy is importing, so they
# must be set before the import below. Existing values are deliberately
# replaced when the caller requests an explicit fair-comparison thread count.
THREAD_ENV_KEYS = (
    "RAYON_NUM_THREADS",
    "OMP_NUM_THREADS",
    "MKL_NUM_THREADS",
    "OPENBLAS_NUM_THREADS",
    "NUMEXPR_NUM_THREADS",
    "VECLIB_MAXIMUM_THREADS",
    "BLIS_NUM_THREADS",
)
if ARGS.threads != "inherited":
    for key in THREAD_ENV_KEYS:
        os.environ[key] = ARGS.threads

THREAD_ENVIRONMENT = {key: os.environ.get(key, "unset") for key in THREAD_ENV_KEYS}
THREAD_POLICY = (
    f"fixed:{ARGS.threads}"
    if ARGS.threads != "inherited"
    else "inherited:" + ";".join(
        f"{key}={THREAD_ENVIRONMENT[key]}" for key in THREAD_ENV_KEYS
    )
)

import numpy as np  # noqa: E402  (thread policy must be applied first)

try:
    THREADPOOLCTL_VERSION = package_version("threadpoolctl")
except PackageNotFoundError:
    THREADPOOLCTL_VERSION = None


def json_safe(value: Any) -> Any:
    """Convert NumPy/config values into deterministic JSON-compatible data."""
    try:
        return json.loads(json.dumps(value, default=str))
    except (TypeError, ValueError):
        return str(value)


def detect_numpy_config() -> dict[str, Any]:
    try:
        return json_safe(np.show_config(mode="dicts"))
    except TypeError:
        stream = io.StringIO()
        with contextlib.redirect_stdout(stream):
            np.show_config()
        return {"text": stream.getvalue().strip()}


def detect_threadpools() -> list[dict[str, Any]]:
    try:
        from threadpoolctl import threadpool_info

        return json_safe(threadpool_info())
    except (ImportError, RuntimeError):
        return []


OPERATION_CONTRACTS: dict[str, dict[str, Any]] = {
    "add": {
        "rank": 1,
        "fixture": "arange",
        "allocations": {
            "allocate": (["stable", "experimental"], ["Float64Array"]),
            "preallocate": (["experimental"], ["Float64Array", "ndarray-ops"]),
        },
    },
    "sum": {
        "rank": 1,
        "fixture": "arange",
        "allocations": {
            "scalar-result": (
                ["stable", "experimental"],
                ["Float64Array", "ndarray-ops"],
            ),
        },
    },
    "matmul": {
        "rank": 2,
        "fixture": "arange",
        "square": True,
        "allocations": {"allocate": (["stable", "experimental"], [])},
    },
    "concatenate": {
        "rank": 2,
        "fixture": "arange-rank2",
        "first_dimension": 1,
        "allocations": {
            "allocate": (["stable", "experimental"], ["Float64Array"]),
        },
    },
    "cumsum": {
        "rank": 1,
        "fixture": "arange",
        "allocations": {
            "allocate": (["experimental"], ["Float64Array"]),
            "preallocate": (["experimental"], ["Float64Array"]),
        },
    },
    "sort": {
        "rank": 1,
        "fixture": "modular-permutation",
        "allocations": {
            "allocate": (["experimental"], ["Float64Array"]),
        },
    },
}

# Schema 2 deliberately covers only the supported stable-root scorecard.
# Keep the legacy schema-1 experimental comparison contract separate.
CURRENT_ALPHA_ALLOCATIONS: dict[str, tuple[str, list[str]]] = {
    "add": ("allocate", ["Float64Array"]),
    "sum": ("scalar-result", ["Float64Array"]),
    "matmul": ("allocate", []),
    "concatenate": ("allocate", ["Float64Array"]),
}


def validate_manifest(manifest: dict[str, Any]) -> None:
    current_alpha = manifest["schemaVersion"] == CURRENT_ALPHA_MANIFEST_SCHEMA_VERSION
    expected_fields = {"schemaVersion", "numpyVersion", "fixture", "cases"}
    if current_alpha:
        expected_fields.add("policy")
    if set(manifest) != expected_fields:
        raise ValueError("comparison manifest contains missing or unknown top-level fields")
    expected_numpy = "2.5.3" if current_alpha else "2.2.6"
    if manifest.get("numpyVersion") != expected_numpy:
        raise ValueError(f"comparison manifest numpyVersion must be exactly {expected_numpy}")
    if current_alpha and manifest.get("policy") != CURRENT_ALPHA_POLICY:
        raise ValueError(f"comparison manifest policy must be exactly {CURRENT_ALPHA_POLICY}")
    fixture = manifest.get("fixture")
    if fixture != {
        "arange": "float64 values 0..n-1",
        "sort": "float64 modular sequence ((i + 1) * 48271) % 2147483647",
        "sortMultiplier": 48271,
        "sortModulus": 2147483647,
    }:
        raise ValueError("comparison manifest fixture must match the canonical contract")
    seen: set[str] = set()
    for index, benchmark_case in enumerate(manifest["cases"]):
        at = f"cases[{index}]"
        if not isinstance(benchmark_case, dict):
            raise ValueError(f"{at} must be an object")
        if set(benchmark_case) != {
            "id",
            "operation",
            "dtype",
            "allocation",
            "inputFixture",
            "shape",
            "label",
            "ndarxSurfaces",
            "jsBaselines",
        }:
            raise ValueError(f"{at} contains missing or unknown fields")
        case_id = benchmark_case.get("id")
        if not isinstance(case_id, str) or not case_id:
            raise ValueError(f"{at}.id must be a non-empty string")
        if case_id in seen:
            raise ValueError(f"{at}.id duplicates {case_id}")
        seen.add(case_id)
        operation = benchmark_case.get("operation")
        contract = OPERATION_CONTRACTS.get(operation)
        if contract is None or (current_alpha and operation not in CURRENT_ALPHA_ALLOCATIONS):
            raise ValueError(f"{at}.operation is unsupported")
        allocation = benchmark_case.get("allocation")
        allocation_contract = contract["allocations"].get(allocation)
        if current_alpha:
            alpha_allocation, alpha_baselines = CURRENT_ALPHA_ALLOCATIONS[operation]
            allocation_contract = (
                (["stable"], alpha_baselines)
                if allocation == alpha_allocation else None
            )
        if allocation_contract is None:
            raise ValueError(f"{at}.allocation is invalid for {operation}")
        expected_prefix = f"{operation}/{benchmark_case.get('dtype')}/{allocation}/"
        if not case_id.startswith(expected_prefix) or len(case_id) == len(expected_prefix):
            raise ValueError(f"{at}.id must encode operation, dtype, and allocation")
        shape = benchmark_case.get("shape")
        if (
            not isinstance(shape, list)
            or len(shape) != contract["rank"]
            or any(
                not isinstance(value, int)
                or isinstance(value, bool)
                or value <= 0
                or value > MAX_SAFE_INTEGER
                for value in shape
            )
        ):
            raise ValueError(f"{at}.shape is invalid for {operation}")
        if contract.get("square") and shape[0] != shape[1]:
            raise ValueError(f"{at}.shape must be square")
        if "first_dimension" in contract and shape[0] != contract["first_dimension"]:
            raise ValueError(f"{at}.shape first dimension is invalid")
        if benchmark_case.get("dtype") != "float64":
            raise ValueError(f"{at}.dtype must be float64")
        if benchmark_case.get("inputFixture") != contract["fixture"]:
            raise ValueError(f"{at}.inputFixture is invalid for {operation}")
        expected_surfaces, expected_baselines = allocation_contract
        if benchmark_case.get("ndarxSurfaces") != expected_surfaces:
            raise ValueError(f"{at}.ndarxSurfaces does not match the operation contract")
        if benchmark_case.get("jsBaselines") != expected_baselines:
            raise ValueError(f"{at}.jsBaselines does not match the operation contract")
        if not isinstance(benchmark_case.get("label"), str) or not benchmark_case["label"]:
            raise ValueError(f"{at}.label must be a non-empty string")


def load_manifest(path: Path) -> tuple[dict[str, Any], str]:
    manifest_bytes = path.read_bytes()
    manifest = json.loads(manifest_bytes.decode("utf-8"))
    if not isinstance(manifest, dict):
        raise ValueError("comparison manifest must be an object")
    schema_version = manifest.get("schemaVersion")
    if type(schema_version) is not int or schema_version not in (
        MANIFEST_SCHEMA_VERSION, CURRENT_ALPHA_MANIFEST_SCHEMA_VERSION
    ):
        raise ValueError(
            "comparison manifest schema must be 1 or 2; "
            f"received {schema_version!r}"
        )
    cases = manifest.get("cases")
    if not isinstance(cases, list) or not cases:
        raise ValueError("comparison manifest must contain a non-empty cases array")
    validate_manifest(manifest)
    return manifest, hashlib.sha256(manifest_bytes).hexdigest()


def modular_fixture(n: int, multiplier: int, modulus: int) -> np.ndarray:
    indices = np.arange(1, n + 1, dtype=np.int64)
    return ((indices * multiplier) % modulus).astype(np.float64)


def checksum(values: Any) -> dict[str, Any]:
    flat = np.asarray(values, dtype="<f8").reshape(-1)
    exact_sha256 = hashlib.sha256(flat.tobytes(order="C")).hexdigest()
    if flat.size == 0:
        return {
            "length": 0,
            "encoding": "float64-le",
            "exactSha256": exact_sha256,
            "sampleIndices": [],
            "sampleValues": [],
            "weightedSample": 0.0,
        }
    indices = sorted({0, flat.size // 3, (flat.size * 2) // 3, flat.size - 1})
    samples = [float(flat[index]) for index in indices]
    return {
        "length": int(flat.size),
        "encoding": "float64-le",
        "exactSha256": exact_sha256,
        "sampleIndices": indices,
        "sampleValues": samples,
        "weightedSample": float(sum((offset + 1) * value for offset, value in enumerate(samples))),
    }


def assert_close(actual: float, expected: float, label: str) -> None:
    if not math.isclose(actual, expected, rel_tol=1e-10, abs_tol=1e-9):
        raise AssertionError(f"{label}: expected {expected}, received {actual}")


def matmul_expected(n: int, row: int, column: int) -> float:
    # Both operands contain arange(n*n).reshape(n, n). This independent scalar
    # oracle checks representative output cells without another matrix product.
    return float(sum((row * n + k) * (k * n + column) for k in range(n)))


def validate_output(
    benchmark_case: dict[str, Any],
    output: Any,
    fixture: dict[str, Any],
) -> dict[str, Any]:
    operation = benchmark_case["operation"]
    shape = benchmark_case["shape"]
    n = int(shape[-1])
    actual = np.asarray(output)
    expected_shape: tuple[int, ...]
    if operation == "sum":
        expected_shape = ()
    elif operation == "matmul":
        expected_shape = (n, n)
    elif operation == "concatenate":
        expected_shape = (2, n)
    elif operation in {"add", "cumsum", "sort"}:
        expected_shape = (n,)
    else:
        raise ValueError(f"unsupported comparison operation {operation!r}")
    if actual.shape != expected_shape:
        raise AssertionError(
            f"{operation} output shape: expected {expected_shape}, received {actual.shape}"
        )

    if operation == "add":
        flat = actual.reshape(-1)
        for index in sorted({0, flat.size // 2, flat.size - 1}):
            assert_close(float(flat[index]), float(2 * index), f"add[{index}]")
    elif operation == "sum":
        assert_close(float(output), float(n * (n - 1) // 2), "sum")
    elif operation == "matmul":
        matrix = actual
        for row, column in ((0, 0), (n // 2, n // 3), (n - 1, n - 1)):
            assert_close(
                float(matrix[row, column]),
                matmul_expected(n, row, column),
                f"matmul[{row},{column}]",
            )
    elif operation == "concatenate":
        matrix = actual
        for row, column in ((0, 0), (0, n - 1), (1, n // 2)):
            assert_close(float(matrix[row, column]), float(column), f"concatenate[{row},{column}]")
    elif operation == "cumsum":
        flat = actual.reshape(-1)
        for index in sorted({0, flat.size // 2, flat.size - 1}):
            assert_close(
                float(flat[index]),
                float(index * (index + 1) // 2),
                f"cumsum[{index}]",
            )
    elif operation == "sort":
        flat = actual.reshape(-1)
        expected = np.sort(modular_fixture(
            n,
            int(fixture["sortMultiplier"]),
            int(fixture["sortModulus"]),
        ))
        if not np.array_equal(flat, expected):
            mismatch = int(np.flatnonzero(flat != expected)[0])
            raise AssertionError(f"sort membership/order mismatch at index {mismatch}")
    return checksum(output)


def setup_case(
    benchmark_case: dict[str, Any], fixture: dict[str, Any]
) -> tuple[Callable[[], Any], list[tuple[str, np.ndarray]]]:
    operation = benchmark_case["operation"]
    allocation = benchmark_case["allocation"]
    shape = benchmark_case["shape"]
    n = int(shape[-1])

    if operation == "add":
        left = np.arange(n, dtype=np.float64)
        right = np.arange(n, dtype=np.float64)
        if allocation == "preallocate":
            out = np.empty(n, dtype=np.float64)
            return lambda: np.add(left, right, out=out), [("left", left), ("right", right)]
        return lambda: np.add(left, right), [("left", left), ("right", right)]
    if operation == "sum":
        source = np.arange(n, dtype=np.float64)
        return lambda: np.sum(source), [("source", source)]
    if operation == "matmul":
        left = np.arange(n * n, dtype=np.float64).reshape(n, n)
        right = np.arange(n * n, dtype=np.float64).reshape(n, n)
        return lambda: np.matmul(left, right), [("left", left), ("right", right)]
    if operation == "concatenate":
        left = np.arange(n, dtype=np.float64).reshape(1, n)
        right = np.arange(n, dtype=np.float64).reshape(1, n)
        return lambda: np.concatenate((left, right), axis=0), [("left", left), ("right", right)]
    if operation == "cumsum":
        source = np.arange(n, dtype=np.float64)
        if allocation == "preallocate":
            out = np.empty(n, dtype=np.float64)
            return lambda: np.cumsum(source, out=out), [("source", source)]
        return lambda: np.cumsum(source), [("source", source)]
    if operation == "sort":
        source = modular_fixture(
            n,
            int(fixture["sortMultiplier"]),
            int(fixture["sortModulus"]),
        )
        return lambda: np.sort(source), [("source", source)]
    raise ValueError(f"unsupported comparison operation {operation!r}")


def input_records(inputs: list[tuple[str, np.ndarray]], phase: str) -> list[dict[str, Any]]:
    return [
        {
            "name": name,
            "dtype": str(values.dtype),
            "shape": list(values.shape),
            phase: checksum(values),
        }
        for name, values in inputs
    ]


def allocation_proof(
    benchmark_case: dict[str, Any],
    first_output: Any,
    second_output: Any,
    inputs: list[tuple[str, np.ndarray]],
) -> dict[str, Any]:
    allocation = benchmark_case["allocation"]
    if allocation == "scalar-result":
        return {
            "contract": "scalar-result",
            "proof": "scalar-result",
            "secondCallSameObject": None,
            "firstSecondShareMemory": None,
            "outputSharesInput": None,
        }
    if not isinstance(first_output, np.ndarray) or not isinstance(second_output, np.ndarray):
        raise AssertionError(f"{benchmark_case['id']} non-scalar allocation did not return ndarrays")
    proof = {
        "contract": allocation,
        "proof": "fresh-non-shared" if allocation == "allocate" else "supplied-destination",
        "secondCallSameObject": first_output is second_output,
        "firstSecondShareMemory": bool(np.shares_memory(first_output, second_output)),
        "outputSharesInput": any(np.shares_memory(first_output, values) for _, values in inputs),
    }
    expected = (
        (False, False, False)
        if allocation == "allocate"
        else (True, True, False)
    )
    actual = (
        proof["secondCallSameObject"],
        proof["firstSecondShareMemory"],
        proof["outputSharesInput"],
    )
    if actual != expected:
        raise AssertionError(
            f"{benchmark_case['id']} does not satisfy its {allocation} allocation contract: "
            f"expected {expected}, received {actual}"
        )
    return proof


def input_checksum(benchmark_case: dict[str, Any], fixture: dict[str, Any]) -> dict[str, Any]:
    n = int(benchmark_case["shape"][-1])
    if benchmark_case["inputFixture"] == "modular-permutation":
        source = modular_fixture(
            n,
            int(fixture["sortMultiplier"]),
            int(fixture["sortModulus"]),
        )
    else:
        length = n * n if benchmark_case["operation"] == "matmul" else n
        source = np.arange(length, dtype=np.float64)
    return checksum(source)


def output_bytes_per_call(benchmark_case: dict[str, Any]) -> int:
    n = int(benchmark_case["shape"][-1])
    if benchmark_case["operation"] == "matmul":
        return n * n * 8
    if benchmark_case["operation"] == "concatenate":
        return n * 2 * 8
    if benchmark_case["operation"] == "sum":
        return 8
    return n * 8


def iteration_cap_for(benchmark_case: dict[str, Any]) -> int:
    if benchmark_case["allocation"] != "allocate":
        return ABSOLUTE_ITERATION_CAP
    return max(
        1,
        min(
            ABSOLUTE_ITERATION_CAP,
            ALLOCATION_ITERATION_BUDGET_BYTES // output_bytes_per_call(benchmark_case),
        ),
    )


def calibrate_iterations(
    fn: Callable[[], Any],
    target_seconds: float,
    iteration_cap: int,
) -> int:
    probe_iterations = 1
    minimum_probe_seconds = min(0.010, target_seconds / 5.0)
    while True:
        start = time.perf_counter_ns()
        for _ in range(probe_iterations):
            fn()
        elapsed = max(1, time.perf_counter_ns() - start) / 1_000_000_000
        if elapsed >= minimum_probe_seconds or probe_iterations >= iteration_cap:
            break
        probe_iterations = min(iteration_cap, probe_iterations * 4)
    per_call = elapsed / probe_iterations
    return max(1, min(iteration_cap, int(target_seconds / per_call)))


def measure(
    fn: Callable[[], Any],
    target_ms: float,
    rounds: int,
    warmup: int,
    iteration_cap: int,
) -> dict[str, Any]:
    for _ in range(min(warmup, iteration_cap)):
        fn()
    target_seconds = target_ms / 1000.0
    iterations = calibrate_iterations(fn, target_seconds, iteration_cap)
    round_hz: list[float] = []
    global _SINK
    for _ in range(rounds):
        _SINK = None
        gc.collect()
        start = time.perf_counter_ns()
        value = None
        for _iteration in range(iterations):
            value = fn()
        elapsed_seconds = max(1, time.perf_counter_ns() - start) / 1_000_000_000
        _SINK = value
        round_hz.append(iterations / elapsed_seconds)

    median_hz = statistics.median(round_hz)
    deviations = [abs(value - median_hz) for value in round_hz]
    mad = statistics.median(deviations)
    return {
        "medianHz": median_hz,
        "medianNs": 1_000_000_000 / median_hz,
        "roundHz": round_hz,
        "iterationsPerRound": iterations,
        "madPercent": 0.0 if median_hz == 0 else mad / median_hz * 100.0,
    }


def run_case(benchmark_case: dict[str, Any], fixture: dict[str, Any]) -> dict[str, Any]:
    fn, inputs = setup_case(benchmark_case, fixture)
    recorded_inputs = input_records(inputs, "before")
    verification_output = fn()
    output_dtype = str(np.asarray(verification_output).dtype)
    if output_dtype != benchmark_case["dtype"]:
        raise AssertionError(
            f"{benchmark_case['id']} output dtype: expected {benchmark_case['dtype']}, received {output_dtype}"
        )
    second_output = (
        None
        if benchmark_case["allocation"] == "scalar-result"
        else fn()
    )
    output_checksum = validate_output(benchmark_case, verification_output, fixture)
    allocation = allocation_proof(benchmark_case, verification_output, second_output, inputs)
    statistics_result = measure(
        fn,
        ARGS.target_ms,
        ARGS.rounds,
        ARGS.warmup,
        iteration_cap_for(benchmark_case),
    )
    after_records = input_records(inputs, "after")
    for before, after in zip(recorded_inputs, after_records, strict=True):
        before["after"] = after["after"]
        if before["before"]["exactSha256"] != before["after"]["exactSha256"]:
            raise AssertionError(f"{benchmark_case['id']} mutated input {before['name']}")
    return {
        "library": "NumPy",
        "libraryVersion": np.__version__,
        "apiSurface": "not-applicable",
        "statistics": statistics_result,
        "correctness": {
            "status": "pass",
            "outputDtype": output_dtype,
            "outputShape": list(np.asarray(verification_output).shape),
            "checksum": output_checksum,
            "allocation": allocation,
            "inputs": recorded_inputs,
        },
    }


def main() -> int:
    manifest, manifest_sha256 = load_manifest(ARGS.manifest)
    expected_numpy = manifest.get("numpyVersion")
    if np.__version__ != expected_numpy:
        raise ValueError(
            f"NumPy {expected_numpy} is required for comparable evidence; "
            f"found {np.__version__}"
        )
    if THREADPOOLCTL_VERSION != "3.6.0":
        raise ValueError(
            "threadpoolctl 3.6.0 is required for comparable evidence; "
            f"found {THREADPOOLCTL_VERSION or 'not installed'}"
        )
    selected = set(ARGS.case_ids or [])
    known_ids = {case["id"] for case in manifest["cases"]}
    unknown = sorted(selected - known_ids)
    if unknown:
        raise ValueError(f"unknown --case values: {', '.join(unknown)}")

    cases = []
    for benchmark_case in manifest["cases"]:
        if selected and benchmark_case["id"] not in selected:
            continue
        cases.append({
            **benchmark_case,
            "threadPolicy": THREAD_POLICY,
            "lifecyclePolicy": LIFECYCLE_POLICY,
            "timingPolicy": {
                "targetMillisecondsPerRound": ARGS.target_ms,
                "rounds": ARGS.rounds,
                "warmupCalls": ARGS.warmup,
            },
            "outputBytesPerCall": output_bytes_per_call(benchmark_case),
            "iterationCap": iteration_cap_for(benchmark_case),
            "inputChecksum": input_checksum(benchmark_case, manifest["fixture"]),
            "measurements": [run_case(benchmark_case, manifest["fixture"])],
        })

    report = {
        "schemaVersion": REPORT_SCHEMA_VERSION,
        "suite": "ndarx-operation-aligned-comparison",
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "runtime": "python",
        "manifest": {
            "path": str(ARGS.manifest.resolve()),
            "sha256": manifest_sha256,
            "selectedCaseIds": [benchmark_case["id"] for benchmark_case in cases],
        },
        "environment": {
            "python": platform.python_version(),
            "pythonImplementation": platform.python_implementation(),
            "platform": platform.platform(),
            "machine": platform.machine(),
            "processor": platform.processor() or "unavailable",
            "numpy": np.__version__,
            "threadpoolctl": THREADPOOLCTL_VERSION,
            "numpyConfig": detect_numpy_config(),
            "threadMode": ARGS.threads,
            "threadPolicy": THREAD_POLICY,
            "threadEnvironment": THREAD_ENVIRONMENT,
            "threadPools": detect_threadpools(),
        },
        "policy": {
            "clock": "time.perf_counter_ns",
            "statistic": "median throughput across rounds",
            "targetMillisecondsPerRound": ARGS.target_ms,
            "rounds": ARGS.rounds,
            "warmupCalls": ARGS.warmup,
            "inputConstructionTimed": False,
            "correctnessGuardTimed": False,
            "lifecycle": {
                "id": LIFECYCLE_POLICY,
                "allocationIterationBudgetBytes": ALLOCATION_ITERATION_BUDGET_BYTES,
                "allocationIterationCap": "floor(budget/outputBytesPerCall), at least 1",
                "pythonLifecycle": "CPython reference deallocation plus the shared iteration cap",
                "pythonGarbageCollection": "outside timed region before each round",
            },
        },
        "cases": cases,
    }

    encoded = json.dumps(report, indent=2, sort_keys=False)
    if ARGS.output:
        ARGS.output.parent.mkdir(parents=True, exist_ok=True)
        ARGS.output.write_text(encoded + "\n", encoding="utf-8")
    if ARGS.json_output:
        print(encoded)
    else:
        print(f"NumPy {np.__version__} operation-aligned baseline")
        print(f"Threads: {ARGS.threads}; rounds: {ARGS.rounds}; target: {ARGS.target_ms:g} ms/round")
        for benchmark_case in cases:
            measurement = benchmark_case["measurements"][0]
            stats = measurement["statistics"]
            print(
                f"  {benchmark_case['id']:<44} "
                f"{stats['medianHz']:>12,.1f} ops/s  MAD {stats['madPercent']:.2f}%"
            )
        if ARGS.output:
            print(f"Wrote {ARGS.output}")
    return 0


_SINK: Any = None

if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (AssertionError, KeyError, OSError, TypeError, ValueError) as error:
        print(f"NumPy comparison failed: {error}", file=sys.stderr)
        raise SystemExit(2) from error
