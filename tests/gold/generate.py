"""
Gold test fixture generator for ndarx.

Runs NumPy 2.2.6 operations and serializes results to .npy + metadata JSON.
These fixtures are committed to the repo so JS tests don't need Python.

Usage:
    python tests/gold/generate.py

Requirements:
    numpy == 2.2.6 (install requirements-fixtures.txt)
"""

import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

import numpy as np

FIXTURES_DIR = Path(__file__).parent / "fixtures"
REQUIRED_NUMPY_VERSION = "2.2.6"


def ensure_numpy_version():
    """Require the exact reviewed oracle version."""
    if np.__version__ != REQUIRED_NUMPY_VERSION:
        print(
            f"ERROR: NumPy {REQUIRED_NUMPY_VERSION} required, got {np.__version__}",
            file=sys.stderr,
        )
        sys.exit(1)
    print(f"Using NumPy {np.__version__}")


def save_fixture(name: str, result: np.ndarray, metadata: dict | None = None):
    """Save a test fixture as .npy + .json metadata."""
    fixture_dir = FIXTURES_DIR / name
    fixture_dir.mkdir(parents=True, exist_ok=True)

    # Save array data in .npy format (preserves exact bytes, dtype, shape, order)
    np.save(fixture_dir / "result.npy", result)

    # Save metadata as JSON sidecar
    meta = {
        "name": name,
        "dtype": str(result.dtype),
        "shape": list(result.shape),
        "is_fortran": bool(result.flags["F_CONTIGUOUS"]),
        "size": int(result.size),
    }
    if metadata:
        meta.update(metadata)

    with open(fixture_dir / "meta.json", "w") as f:
        json.dump(meta, f, indent=2)


def generate_creation_fixtures():
    """Array creation function fixtures."""
    # zeros
    save_fixture("zeros_1d", np.zeros(5))
    save_fixture("zeros_2d", np.zeros((3, 4)))
    save_fixture("zeros_0d", np.zeros(()))
    save_fixture("zeros_f32", np.zeros((3, 4), dtype=np.float32))
    save_fixture("zeros_i32", np.zeros(5, dtype=np.int32))
    save_fixture("zeros_bool", np.zeros(3, dtype=np.bool_))
    save_fixture("zeros_3d", np.zeros((2, 3, 4)))

    # ones
    save_fixture("ones_1d", np.ones(5))
    save_fixture("ones_2d", np.ones((3, 4)))
    save_fixture("ones_int32", np.ones((3, 4), dtype=np.int32))
    save_fixture("ones_f32", np.ones(3, dtype=np.float32))
    save_fixture("ones_bool", np.ones(3, dtype=np.bool_))
    save_fixture("ones_0d", np.ones(()))

    # full
    save_fixture("full_2d", np.full((3, 4), 7.0))
    save_fixture("full_1d", np.full(5, 2.5))
    save_fixture("full_i32", np.full((2, 3), 42, dtype=np.int32))
    save_fixture("full_0d", np.full((), 99.5))
    save_fixture("full_neg", np.full(3, -3.14))

    # arange
    save_fixture("arange_basic", np.arange(10, dtype=np.float64))
    save_fixture("arange_start_stop", np.arange(2, 7, dtype=np.float64))
    save_fixture("arange_step", np.arange(0, 10, 0.5))
    save_fixture("arange_step2", np.arange(0, 10, 2, dtype=np.float64))
    save_fixture("arange_neg_step", np.arange(5, 0, -1, dtype=np.float64))
    save_fixture("arange_i32", np.arange(0, 5, 1, dtype=np.int32))

    # linspace
    save_fixture("linspace_100", np.linspace(0, 1, 100))
    save_fixture("linspace_5", np.linspace(0, 1, 5))
    save_fixture("linspace_1", np.linspace(5, 10, 1))
    save_fixture("linspace_neg", np.linspace(1, -1, 3))

    # array creation
    save_fixture("array_1d", np.array([1.0, 2.0, 3.0]))
    save_fixture("array_2d", np.array([[1, 2, 3], [4, 5, 6]], dtype=np.float64))
    save_fixture("array_i32", np.array([10, 20, 30], dtype=np.int32))


def generate_dtype_promotion_fixtures():
    """NEP 50 type promotion fixtures."""
    # Array + array promotion
    a_i32 = np.array([1, 2, 3], dtype=np.int32)
    a_f64 = np.array([1.0, 2.0, 3.0], dtype=np.float64)
    a_f32 = np.array([1.0, 2.0, 3.0], dtype=np.float32)
    a_u8 = np.array([1, 2, 3], dtype=np.uint8)

    save_fixture("promote_i32_f64", a_i32 + a_f64,
                 {"input_dtypes": ["int32", "float64"]})
    save_fixture("promote_i32_u8", a_i32 + a_u8,
                 {"input_dtypes": ["int32", "uint8"]})
    save_fixture("promote_f32_f64", a_f32 + a_f64,
                 {"input_dtypes": ["float32", "float64"]})

    # NEP 50: scalar + array (no value inspection)
    save_fixture("nep50_i32_plus_int", a_i32 + 1,
                 {"note": "int scalar + int32 array -> int32 (NEP 50)"})
    save_fixture("nep50_i32_plus_float", a_i32 + 1.0,
                 {"note": "float scalar + int32 array -> float64 (NEP 50)"})


def generate_broadcast_fixtures():
    """Broadcasting fixtures."""
    a = np.ones((3, 1))
    b = np.ones((1, 4))
    save_fixture("broadcast_3x1_1x4", a + b,
                 {"input_shapes": [[3, 1], [1, 4]]})

    a = np.ones((2, 3, 4))
    b = np.ones((4,))
    save_fixture("broadcast_3d_1d", a + b,
                 {"input_shapes": [[2, 3, 4], [4]]})


def generate_reshape_fixtures():
    """Reshape and transpose fixtures."""
    a = np.arange(12, dtype=np.float64).reshape(3, 4)
    save_fixture("reshape_3x4", a)
    save_fixture("reshape_to_12", a.reshape(12))
    save_fixture("reshape_to_2x6", a.reshape(2, 6))
    save_fixture("reshape_to_2x2x3", a.reshape(2, 2, 3))
    save_fixture("reshape_infer", a.reshape(6, -1))

    # Transpose
    save_fixture("transpose_3x4", a.T)
    save_fixture("transpose_3d", np.arange(24, dtype=np.float64).reshape(2, 3, 4).T)

    # Transpose of 1D is identity
    save_fixture("transpose_1d", np.arange(5, dtype=np.float64).T)


def recover_interrupted_fixture_swap(target_dir: Path) -> None:
    """Recover an old corpus left aside by an interrupted directory swap."""
    parent = target_dir.parent
    backups = sorted(
        (
            path for path in parent.glob(".fixtures-backup-*")
            if path.is_dir() and not path.is_symlink()
        ),
        key=lambda path: path.stat().st_mtime_ns,
    )
    if not backups:
        return

    target_is_empty = (
        target_dir.is_dir()
        and not target_dir.is_symlink()
        and not any(target_dir.iterdir())
    )
    if not target_dir.exists() or target_is_empty:
        latest = backups.pop()
        if target_dir.exists():
            target_dir.rmdir()
        os.replace(latest, target_dir)
        print(f"Recovered interrupted fixture swap from {latest.name}")

    # Any remaining backup is stale after a successful replacement. Remove only
    # directories created by this generator, never arbitrary sibling paths.
    for backup in backups:
        shutil.rmtree(backup)


def main():
    global FIXTURES_DIR
    ensure_numpy_version()

    target_dir = (Path(__file__).resolve().parent / "fixtures").resolve()
    if target_dir.name != "fixtures" or target_dir.parent != Path(__file__).resolve().parent:
        raise RuntimeError(f"Refusing to replace unexpected fixture path: {target_dir}")
    if target_dir.is_symlink() or (target_dir.exists() and not target_dir.is_dir()):
        raise RuntimeError(f"Refusing to replace non-directory fixture path: {target_dir}")
    recover_interrupted_fixture_swap(target_dir)
    staging_dir = Path(
        tempfile.mkdtemp(prefix=".fixtures-generate-", dir=target_dir.parent)
    ).resolve()
    FIXTURES_DIR = staging_dir

    try:
        print("Generating creation fixtures...")
        generate_creation_fixtures()

        print("Generating dtype promotion fixtures...")
        generate_dtype_promotion_fixtures()

        print("Generating broadcast fixtures...")
        generate_broadcast_fixtures()

        print("Generating reshape fixtures...")
        generate_reshape_fixtures()

        backup_dir = Path(
            tempfile.mkdtemp(prefix=".fixtures-backup-", dir=target_dir.parent)
        ).resolve()
        backup_dir.rmdir()
        had_existing = target_dir.exists()
        if had_existing:
            os.replace(target_dir, backup_dir)
        try:
            os.replace(staging_dir, target_dir)
        except BaseException:
            if had_existing and backup_dir.exists() and not target_dir.exists():
                os.replace(backup_dir, target_dir)
            raise
        if backup_dir.exists():
            shutil.rmtree(backup_dir)
        print(f"Done. Fixtures written to {target_dir}")
    finally:
        if staging_dir.exists():
            shutil.rmtree(staging_dir)
        FIXTURES_DIR = target_dir


if __name__ == "__main__":
    main()
