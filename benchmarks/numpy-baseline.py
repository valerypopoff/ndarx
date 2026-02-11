#!/usr/bin/env python3
"""
NumPy performance baseline — matching the vs-alternatives.bench.ts benchmark.

Operations:
  - elementwise add  (float64, array + array)  at 1K / 100K / 1M
  - sum reduction    (float64, all elements)   at 100K / 1M / 10M
  - matrix multiply  (float64, square NxN)     at 64 / 256 / 512

Run:
    python benchmarks/numpy-baseline.py
"""

import time
import numpy as np

REPS_BASE = 500  # repetitions for small arrays; scaled down for large
WARMUP = 5       # warmup repetitions (excluded from timing)


def reps_for(n: int) -> int:
    """Scale repetition count by array size to avoid memory exhaustion."""
    if n <= 1_000:
        return REPS_BASE
    if n <= 100_000:
        return 200
    if n <= 1_000_000:
        return 50
    return 10


def bench(label: str, fn, reps: int = REPS_BASE) -> float:
    """Return mean duration in ms and print one result line."""
    for _ in range(WARMUP):
        fn()
    t0 = time.perf_counter()
    for _ in range(reps):
        fn()
    elapsed = time.perf_counter() - t0
    ms = elapsed / reps * 1000
    hz = reps / elapsed
    print(f"  {label:<30}  {hz:>10.1f} hz   {ms:>8.3f} ms/call")
    return hz


print(f"NumPy {np.__version__} — performance baseline")
print(f"Platform: {np.__config__.blas_opt_info.get('libraries', ['unknown BLAS'])[0] if hasattr(np.__config__, 'blas_opt_info') else 'N/A'}")
print()

# ── elementwise add ───────────────────────────────────────────────────────────
print("add — NumPy (allocates output, np.add(a, b))")
add_sizes = [1_000, 100_000, 1_000_000]
add_labels = ["1K", "100K", "1M"]
add_results = {}

for n, label in zip(add_sizes, add_labels):
    a = np.arange(n, dtype=np.float64)
    b = np.arange(n, dtype=np.float64)
    hz = bench(label, lambda: np.add(a, b), reps=reps_for(n))
    add_results[label] = hz

print()
print("add — NumPy (pre-alloc output, np.add(a, b, out=out))")
add_prealloc_results = {}
for n, label in zip(add_sizes, add_labels):
    a = np.arange(n, dtype=np.float64)
    b = np.arange(n, dtype=np.float64)
    out = np.empty(n, dtype=np.float64)
    hz = bench(label, lambda: np.add(a, b, out=out), reps=reps_for(n))
    add_prealloc_results[label] = hz

print()

# ── sum reduction ─────────────────────────────────────────────────────────────
print("sum — NumPy (np.sum(a))")
sum_sizes = [100_000, 1_000_000, 10_000_000]
sum_labels = ["100K", "1M", "10M"]
sum_results = {}

for n, label in zip(sum_sizes, sum_labels):
    a = np.arange(n, dtype=np.float64)
    hz = bench(label, lambda: np.sum(a), reps=reps_for(n))
    sum_results[label] = hz

print()

# ── matrix multiply ───────────────────────────────────────────────────────────
print("matmul — NumPy (np.matmul(A, B))")
mat_sizes = [64, 256, 512]
mat_labels = ["64x64", "256x256", "512x512"]
mat_results = {}

for n, label in zip(mat_sizes, mat_labels):
    A = np.arange(n * n, dtype=np.float64).reshape(n, n)
    B = np.arange(n * n, dtype=np.float64).reshape(n, n)
    hz = bench(label, lambda: np.matmul(A, B), reps=reps_for(n * n))
    mat_results[label] = hz

print()

# ── summary table ─────────────────────────────────────────────────────────────
print("=" * 60)
print("SUMMARY (copy these numbers into documentation.md)")
print("=" * 60)
print()
print("add (hz):")
for label in add_labels:
    print(f"  NumPy allocate  {label}: {add_results[label]:>12.1f}")
    print(f"  NumPy pre-alloc {label}: {add_prealloc_results[label]:>12.1f}")
print()
print("sum (hz):")
for label in sum_labels:
    print(f"  NumPy {label}: {sum_results[label]:>12.1f}")
print()
print("matmul (hz):")
for label in mat_labels:
    print(f"  NumPy {label}: {mat_results[label]:>12.1f}")
