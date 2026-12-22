"""Cross-validation fixture generator for ndarx.

Runs a comprehensive suite of NumPy operations and serializes results to JSON.
The JS cross-validation test loads this JSON and compares ndarx output.

Usage:
    python tests/crossval/generate_crossval.py

Requirements:
    numpy == 2.2.6 (install requirements-fixtures.txt)
"""

import json
import math
import os
import sys
import tempfile
import warnings
from pathlib import Path

import numpy as np

from randomized_alpha import generate_randomized_alpha

OUTPUT_FILE = Path(__file__).parent / "fixtures.json"
RANDOMIZED_OUTPUT_FILE = Path(__file__).parent / "randomized-alpha-fixtures.json"
FLOAT32_REFERENCE_FILE = Path(__file__).parent / "float32-kernel-reference.json"
MANIFEST_FILE = Path(__file__).parents[2] / "docs" / "tier1-compatibility.json"
REQUIRED_NUMPY_VERSION = "2.2.6"

# Suppress expected warnings (divide by zero, NaN in reductions, etc.)
warnings.filterwarnings("ignore", category=RuntimeWarning)


def ensure_numpy_version():
    if np.__version__ != REQUIRED_NUMPY_VERSION:
        print(
            f"ERROR: NumPy {REQUIRED_NUMPY_VERSION} required, got {np.__version__}",
            file=sys.stderr,
        )
        sys.exit(1)
    print(f"Using NumPy {np.__version__}")


def to_list(arr):
    """Convert ndarray to flat list with JSON-safe values (C order)."""
    flat = arr.flatten(order="C")
    values = []
    for v in flat:
        fv = float(v)
        if math.isnan(fv):
            values.append("NaN")
        elif math.isinf(fv) and fv > 0:
            values.append("Inf")
        elif math.isinf(fv) and fv < 0:
            values.append("-Inf")
        else:
            values.append(fv)
    return values


def scalar_val(v):
    """Convert a scalar to JSON-safe value."""
    fv = float(v)
    if math.isnan(fv):
        return "NaN"
    elif math.isinf(fv) and fv > 0:
        return "Inf"
    elif math.isinf(fv) and fv < 0:
        return "-Inf"
    return fv


def arr_result(arr):
    """Build a fixture result dict from an ndarray."""
    return {
        "shape": list(arr.shape),
        "dtype": str(arr.dtype),
        "values": to_list(arr),
    }


def scalar_result(val):
    """Build a fixture result dict from a scalar."""
    return {"scalar": True, "value": scalar_val(val)}


def write_json_atomic(path, value):
    """Serialize one complete fixture document and replace its target atomically."""
    temporary_path = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            newline="\n",
            dir=path.parent,
            prefix=f".{path.name}.",
            suffix=".tmp",
            delete=False,
        ) as temporary:
            temporary_path = Path(temporary.name)
            json.dump(value, temporary, indent=2, allow_nan=False)
            temporary.flush()
            os.fsync(temporary.fileno())
        temporary_path.replace(path)
        temporary_path = None
    finally:
        if temporary_path is not None:
            temporary_path.unlink(missing_ok=True)


# ============================================================================
# Test case generators
# ============================================================================

def gen_constants():
    """NumPy-style constants."""
    return [
        {"id": "constant_pi", "op": "constant", "args": {"name": "pi"}, "expected": scalar_result(np.pi)},
        {"id": "constant_e", "op": "constant", "args": {"name": "e"}, "expected": scalar_result(np.e)},
        {"id": "constant_euler_gamma", "op": "constant", "args": {"name": "euler_gamma"}, "expected": scalar_result(np.euler_gamma)},
        {"id": "constant_inf", "op": "constant", "args": {"name": "inf"}, "expected": scalar_result(np.inf)},
        {"id": "constant_nan", "op": "constant", "args": {"name": "nan"}, "expected": scalar_result(np.nan)},
    ]


def gen_creation():
    """Array creation functions."""
    cases = []

    # zeros
    cases.append({"id": "zeros_1d", "op": "zeros", "args": {"shape": [5]}, "expected": arr_result(np.zeros(5))})
    cases.append({"id": "zeros_2d", "op": "zeros", "args": {"shape": [3, 4]}, "expected": arr_result(np.zeros((3, 4)))})
    cases.append({"id": "zeros_0d", "op": "zeros", "args": {"shape": []}, "expected": arr_result(np.zeros(()))})
    cases.append({"id": "zeros_3d", "op": "zeros", "args": {"shape": [2, 3, 4]}, "expected": arr_result(np.zeros((2, 3, 4)))})
    cases.append({"id": "zeros_i32", "op": "zeros", "args": {"shape": [5], "dtype": "int32"}, "expected": arr_result(np.zeros(5, dtype=np.int32))})
    cases.append({"id": "zeros_bool", "op": "zeros", "args": {"shape": [3], "dtype": "bool"}, "expected": arr_result(np.zeros(3, dtype=np.bool_))})
    cases.append({"id": "zeros_f32", "op": "zeros", "args": {"shape": [4], "dtype": "float32"}, "expected": arr_result(np.zeros(4, dtype=np.float32))})
    cases.append({"id": "zeros_1x1", "op": "zeros", "args": {"shape": [1, 1]}, "expected": arr_result(np.zeros((1, 1)))})
    cases.append({"id": "zeros_4d", "op": "zeros", "args": {"shape": [2, 2, 2, 2]}, "expected": arr_result(np.zeros((2, 2, 2, 2)))})

    # ones
    cases.append({"id": "ones_1d", "op": "ones", "args": {"shape": [5]}, "expected": arr_result(np.ones(5))})
    cases.append({"id": "ones_2d", "op": "ones", "args": {"shape": [3, 4]}, "expected": arr_result(np.ones((3, 4)))})
    cases.append({"id": "ones_0d", "op": "ones", "args": {"shape": []}, "expected": arr_result(np.ones(()))})
    cases.append({"id": "ones_i32", "op": "ones", "args": {"shape": [3], "dtype": "int32"}, "expected": arr_result(np.ones(3, dtype=np.int32))})
    cases.append({"id": "ones_f32", "op": "ones", "args": {"shape": [2, 2], "dtype": "float32"}, "expected": arr_result(np.ones((2, 2), dtype=np.float32))})

    # full
    cases.append({"id": "full_2d_7", "op": "full", "args": {"shape": [3, 4], "fill": 7.0}, "expected": arr_result(np.full((3, 4), 7.0))})
    cases.append({"id": "full_0d", "op": "full", "args": {"shape": [], "fill": 99.5}, "expected": arr_result(np.full((), 99.5))})
    cases.append({"id": "full_neg", "op": "full", "args": {"shape": [4], "fill": -3.14}, "expected": arr_result(np.full(4, -3.14))})
    cases.append({"id": "full_i32", "op": "full", "args": {"shape": [2, 3], "fill": 42, "dtype": "int32"}, "expected": arr_result(np.full((2, 3), 42, dtype=np.int32))})
    cases.append({"id": "full_zero", "op": "full", "args": {"shape": [3], "fill": 0.0}, "expected": arr_result(np.full(3, 0.0))})
    cases.append({"id": "full_large", "op": "full", "args": {"shape": [2, 5], "fill": 1e15}, "expected": arr_result(np.full((2, 5), 1e15))})

    # arange
    cases.append({"id": "arange_10", "op": "arange", "args": {"stop": 10}, "expected": arr_result(np.arange(10, dtype=np.float64))})
    cases.append({"id": "arange_2_7", "op": "arange", "args": {"start": 2, "stop": 7}, "expected": arr_result(np.arange(2, 7, dtype=np.float64))})
    cases.append({"id": "arange_step_2", "op": "arange", "args": {"start": 0, "stop": 10, "step": 2}, "expected": arr_result(np.arange(0, 10, 2, dtype=np.float64))})
    cases.append({"id": "arange_step_0.5", "op": "arange", "args": {"start": 0, "stop": 3, "step": 0.5}, "expected": arr_result(np.arange(0, 3, 0.5))})
    cases.append({"id": "arange_neg_step", "op": "arange", "args": {"start": 5, "stop": 0, "step": -1}, "expected": arr_result(np.arange(5, 0, -1, dtype=np.float64))})
    cases.append({"id": "arange_i32", "op": "arange", "args": {"start": 0, "stop": 5, "step": 1, "dtype": "int32"}, "expected": arr_result(np.arange(0, 5, 1, dtype=np.int32))})
    cases.append({"id": "arange_u32", "op": "arange", "args": {"start": 0, "stop": 3, "step": 1, "dtype": "uint32"}, "expected": arr_result(np.arange(0, 3, 1, dtype=np.uint32))})
    cases.append({"id": "arange_single", "op": "arange", "args": {"stop": 1}, "expected": arr_result(np.arange(1, dtype=np.float64))})
    cases.append({"id": "arange_step_0.3", "op": "arange", "args": {"start": 0, "stop": 1, "step": 0.3}, "expected": arr_result(np.arange(0, 1, 0.3))})
    cases.append({"id": "arange_neg_range", "op": "arange", "args": {"start": -5, "stop": -1}, "expected": arr_result(np.arange(-5, -1, dtype=np.float64))})

    # linspace
    cases.append({"id": "linspace_5", "op": "linspace", "args": {"start": 0, "stop": 1, "num": 5}, "expected": arr_result(np.linspace(0, 1, 5))})
    cases.append({"id": "linspace_100", "op": "linspace", "args": {"start": 0, "stop": 1, "num": 100}, "expected": arr_result(np.linspace(0, 1, 100))})
    cases.append({"id": "linspace_1", "op": "linspace", "args": {"start": 5, "stop": 10, "num": 1}, "expected": arr_result(np.linspace(5, 10, 1))})
    cases.append({"id": "linspace_neg", "op": "linspace", "args": {"start": 1, "stop": -1, "num": 3}, "expected": arr_result(np.linspace(1, -1, 3))})
    cases.append({"id": "linspace_2", "op": "linspace", "args": {"start": -10, "stop": 10, "num": 2}, "expected": arr_result(np.linspace(-10, 10, 2))})
    cases.append({"id": "linspace_50_default", "op": "linspace", "args": {"start": 0, "stop": 1, "num": 50}, "expected": arr_result(np.linspace(0, 1, 50))})
    cases.append({"id": "linspace_same", "op": "linspace", "args": {"start": 5, "stop": 5, "num": 3}, "expected": arr_result(np.linspace(5, 5, 3))})

    # array
    cases.append({"id": "array_1d", "op": "array", "args": {"data": [1.0, 2.0, 3.0], "shape": [3]}, "expected": arr_result(np.array([1.0, 2.0, 3.0]))})
    cases.append({"id": "array_2d", "op": "array", "args": {"data": [1, 2, 3, 4, 5, 6], "shape": [2, 3]}, "expected": arr_result(np.array([[1, 2, 3], [4, 5, 6]], dtype=np.float64))})
    cases.append({"id": "array_flat_3d", "op": "array", "args": {"data": list(range(24)), "shape": [2, 3, 4]}, "expected": arr_result(np.arange(24, dtype=np.float64).reshape(2, 3, 4))})
    cases.append({"id": "array_0d", "op": "array", "args": {"data": [42], "shape": []}, "expected": arr_result(np.array(42, dtype=np.float64))})
    cases.append({"id": "array_single", "op": "array", "args": {"data": [7.5], "shape": [1]}, "expected": arr_result(np.array([7.5]))})
    cases.append({"id": "array_neg", "op": "array", "args": {"data": [-1, -2, -3], "shape": [3]}, "expected": arr_result(np.array([-1.0, -2.0, -3.0]))})

    return cases


def gen_reshape():
    """Reshape operations."""
    cases = []
    data12 = list(range(12))
    a = np.arange(12, dtype=np.float64)

    cases.append({"id": "reshape_3x4", "op": "reshape", "args": {"data": data12, "shape": [12], "new_shape": [3, 4]}, "expected": arr_result(a.reshape(3, 4))})
    cases.append({"id": "reshape_2x6", "op": "reshape", "args": {"data": data12, "shape": [12], "new_shape": [2, 6]}, "expected": arr_result(a.reshape(2, 6))})
    cases.append({"id": "reshape_2x2x3", "op": "reshape", "args": {"data": data12, "shape": [12], "new_shape": [2, 2, 3]}, "expected": arr_result(a.reshape(2, 2, 3))})
    cases.append({"id": "reshape_infer", "op": "reshape", "args": {"data": data12, "shape": [12], "new_shape": [6, -1]}, "expected": arr_result(a.reshape(6, -1))})
    cases.append({"id": "reshape_flat", "op": "reshape", "args": {"data": data12, "shape": [3, 4], "new_shape": [12]}, "expected": arr_result(a.reshape(3, 4).reshape(12))})
    # 0-d ↔ 1-d
    cases.append({"id": "reshape_0d_to_1d", "op": "reshape", "args": {"data": [42], "shape": [], "new_shape": [1]}, "expected": arr_result(np.array(42.0).reshape(1))})
    cases.append({"id": "reshape_1d_to_0d", "op": "reshape", "args": {"data": [42], "shape": [1], "new_shape": []}, "expected": arr_result(np.array([42.0]).reshape(()))})
    # 4D reshape
    for label, shape, target in [
        ("rank3_input",[2,2,3],[3,4]),
        ("rank3_infer",[12],[2,-1,3]),
        ("rank3_empty",[0,3],[0,1,3]),
    ]:
        source = np.arange(int(np.prod(shape)),dtype=np.float64).reshape(shape)
        cases.append({"id":f"reshape_{label}","op":"reshape",
            "args":{"data":to_list(source),"shape":shape,"new_shape":target},
            "expected":arr_result(source.reshape(target))})
    cases.append({"id": "reshape_4d", "op": "reshape", "args": {"data": list(range(24)), "shape": [24], "new_shape": [2, 3, 2, 2]}, "expected": arr_result(np.arange(24, dtype=np.float64).reshape(2, 3, 2, 2))})

    return cases


def gen_transpose():
    """Transpose operations."""
    cases = []

    a = np.arange(12, dtype=np.float64).reshape(3, 4)
    cases.append({"id": "transpose_2d", "op": "transpose", "args": {"data": list(range(12)), "shape": [3, 4]}, "expected": arr_result(a.T)})

    a3 = np.arange(24, dtype=np.float64).reshape(2, 3, 4)
    cases.append({"id": "transpose_3d", "op": "transpose", "args": {"data": list(range(24)), "shape": [2, 3, 4]}, "expected": arr_result(a3.T)})

    a1 = np.arange(5, dtype=np.float64)
    cases.append({"id": "transpose_1d", "op": "transpose", "args": {"data": list(range(5)), "shape": [5]}, "expected": arr_result(a1.T)})

    # 0-d transpose is identity
    cases.append({"id": "transpose_0d", "op": "transpose", "args": {"data": [42], "shape": []}, "expected": arr_result(np.array(42.0).T)})

    # Double transpose = identity (verify values)
    cases.append({"id": "transpose_double", "op": "transpose_double", "args": {"data": list(range(12)), "shape": [3, 4]}, "expected": arr_result(a.T.T)})

    return cases


def gen_flatten():
    """Flatten operations."""
    cases = []

    a = np.arange(12, dtype=np.float64).reshape(3, 4)
    cases.append({"id": "flatten_2d", "op": "flatten", "args": {"data": list(range(12)), "shape": [3, 4]}, "expected": arr_result(a.flatten())})

    # Flatten transposed
    cases.append({"id": "flatten_2d_transposed", "op": "flatten_transposed", "args": {"data": list(range(12)), "shape": [3, 4]}, "expected": arr_result(a.T.flatten())})

    a3 = np.arange(24, dtype=np.float64).reshape(2, 3, 4)
    cases.append({"id": "flatten_3d", "op": "flatten", "args": {"data": list(range(24)), "shape": [2, 3, 4]}, "expected": arr_result(a3.flatten())})

    # Flatten 0-d
    cases.append({"id": "flatten_0d", "op": "flatten", "args": {"data": [42], "shape": []}, "expected": arr_result(np.array(42.0).flatten())})

    # Flatten 1-d (identity)
    cases.append({"id": "flatten_1d", "op": "flatten", "args": {"data": [1, 2, 3], "shape": [3]}, "expected": arr_result(np.array([1.0, 2.0, 3.0]).flatten())})

    return cases


def gen_bounded_broadcast(operations):
    """Exact new rank-0..3 cells, without widening comparison layout roles."""
    cases = []
    matrix = np.arange(2, 8, dtype=np.float64).reshape(2, 3)
    vector = np.arange(1, 4, dtype=np.float64)
    column = np.arange(1, 4, dtype=np.float64).reshape(3, 1)
    row = np.arange(1, 5, dtype=np.float64).reshape(1, 4)
    inputs = [
        ("trailing_left", vector, matrix), ("trailing_right", matrix, vector),
        ("outer", column, row), ("outer_reverse", row, column),
        ("rank3", np.arange(1,7,dtype=np.float64).reshape(2,1,3), np.arange(1,5,dtype=np.float64).reshape(1,4,1)),
        ("scalar_left", np.array(2.,dtype=np.float64), matrix),
        ("scalar_right", matrix, np.array(2.,dtype=np.float64)),
        ("empty_leading", np.empty((0,3),dtype=np.float64), vector.reshape(1,3)),
        ("empty_inner", np.empty((2,0,3),dtype=np.float64), vector),
        ("special", np.array([[np.nan,-0.,np.inf,-np.inf]]), np.array([[0.],[2.]])),
    ]
    aliases = {"notEqual":"not_equal", "lessEqual":"less_equal", "greaterEqual":"greater_equal"}
    for operation in operations:
        function = getattr(np, aliases.get(operation, operation))
        for label, left, right in inputs:
            with np.errstate(all="ignore"):
                expected = function(left,right)
            cases.append({"id":f"p2_broadcast_{operation}_{label}", "op":operation,
                "args":{"a":to_list(left),"a_shape":list(left.shape),"b":to_list(right),"b_shape":list(right.shape)},
                "expected":arr_result(expected)})
        if operation in {"add","subtract","multiply","divide","power"}:
            for label, base, transforms, view in [
                ("transpose", matrix.T.copy(), "transpose", matrix.T.copy().T),
                ("reverse", matrix, [{"kind":"slice","index":"::-1,:"}], matrix[::-1,:]),
                ("zero_stride", vector, [{"kind":"broadcast","shape":[2,3]}], np.broadcast_to(vector,(2,3))),
            ]:
                cases.append({"id":f"p2_broadcast_{operation}_{label}", "op":operation,
                    "args":{"a":to_list(base),"a_shape":list(base.shape),"a_layout":transforms,
                            "b":to_list(vector),"b_shape":[3]},"expected":arr_result(function(view,vector))})
    return cases


def gen_binary_ufuncs():
    """Binary ufunc operations: add, subtract, multiply, divide, power."""
    cases = gen_bounded_broadcast(["add","subtract","multiply","divide","power"])

    a = np.array([1.0, 2.0, 3.0, 4.0, 5.0, 6.0])
    b = np.array([6.0, 5.0, 4.0, 3.0, 2.0, 1.0])

    # Basic binary ops
    cases.append({"id": "add_1d", "op": "add", "args": {"a": list(a), "a_shape": [6], "b": list(b), "b_shape": [6]}, "expected": arr_result(np.add(a, b))})
    cases.append({"id": "sub_1d", "op": "subtract", "args": {"a": list(a), "a_shape": [6], "b": list(b), "b_shape": [6]}, "expected": arr_result(np.subtract(a, b))})
    cases.append({"id": "mul_1d", "op": "multiply", "args": {"a": list(a), "a_shape": [6], "b": list(b), "b_shape": [6]}, "expected": arr_result(np.multiply(a, b))})
    cases.append({"id": "div_1d", "op": "divide", "args": {"a": list(a), "a_shape": [6], "b": list(b), "b_shape": [6]}, "expected": arr_result(np.divide(a, b))})
    cases.append({"id": "pow_1d", "op": "power", "args": {"a": list(a), "a_shape": [6], "b": [2, 2, 2, 2, 2, 2], "b_shape": [6]}, "expected": arr_result(np.power(a, np.array([2, 2, 2, 2, 2, 2], dtype=np.float64)))})

    # 2D operations
    a2 = np.array([[1, 2, 3], [4, 5, 6]], dtype=np.float64)
    b2 = np.array([[7, 8, 9], [10, 11, 12]], dtype=np.float64)
    cases.append({"id": "add_2d", "op": "add", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "b": [7,8,9,10,11,12], "b_shape": [2, 3]}, "expected": arr_result(np.add(a2, b2))})
    cases.append({"id": "mul_2d", "op": "multiply", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "b": [7,8,9,10,11,12], "b_shape": [2, 3]}, "expected": arr_result(np.multiply(a2, b2))})
    cases.append({"id": "sub_2d", "op": "subtract", "args": {"a": [7,8,9,10,11,12], "a_shape": [2, 3], "b": [1,2,3,4,5,6], "b_shape": [2, 3]}, "expected": arr_result(np.subtract(b2, a2))})
    cases.append({"id": "div_2d", "op": "divide", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "b": [7,8,9,10,11,12], "b_shape": [2, 3]}, "expected": arr_result(np.divide(a2, b2))})

    # Broadcasting: (2,3) + (3,) → (2,3)
    c = np.array([10, 20, 30], dtype=np.float64)
    cases.append({"id": "add_broadcast_2d_1d", "op": "add", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "b": [10,20,30], "b_shape": [3]}, "expected": arr_result(np.add(a2, c))})
    cases.append({"id": "sub_broadcast_2d_1d", "op": "subtract", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "b": [10,20,30], "b_shape": [3]}, "expected": arr_result(np.subtract(a2, c))})
    cases.append({"id": "mul_broadcast_2d_1d", "op": "multiply", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "b": [10,20,30], "b_shape": [3]}, "expected": arr_result(np.multiply(a2, c))})
    cases.append({"id": "div_broadcast_2d_1d", "op": "divide", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "b": [10,20,30], "b_shape": [3]}, "expected": arr_result(np.divide(a2, c))})

    # Broadcasting: (3,1) + (1,4)
    x = np.array([[1], [2], [3]], dtype=np.float64)
    y = np.array([[10, 20, 30, 40]], dtype=np.float64)
    cases.append({"id": "add_broadcast_3x1_1x4", "op": "add", "args": {"a": [1,2,3], "a_shape": [3, 1], "b": [10,20,30,40], "b_shape": [1, 4]}, "expected": arr_result(np.add(x, y))})

    # 0-d binary ops
    s1 = np.array(3.0)
    s2 = np.array(4.0)
    cases.append({"id": "add_0d", "op": "add", "args": {"a": [3], "a_shape": [], "b": [4], "b_shape": []}, "expected": arr_result(s1 + s2)})
    cases.append({"id": "mul_0d", "op": "multiply", "args": {"a": [3], "a_shape": [], "b": [4], "b_shape": []}, "expected": arr_result(s1 * s2)})

    # Division edge cases
    cases.append({"id": "div_by_zero", "op": "divide", "args": {"a": [1, 0, -1], "a_shape": [3], "b": [0, 0, 0], "b_shape": [3]}, "expected": arr_result(np.divide(np.array([1.0, 0.0, -1.0]), np.array([0.0, 0.0, 0.0])))})

    # Power edge cases
    p = np.array([0.0, 1.0, 2.0, -1.0, 0.5])
    cases.append({"id": "pow_zero_exp", "op": "power", "args": {"a": [1,2,3,4,5], "a_shape": [5], "b": [0,0,0,0,0], "b_shape": [5]}, "expected": arr_result(np.power(np.array([1,2,3,4,5], dtype=np.float64), np.zeros(5)))})
    cases.append({"id": "pow_one_exp", "op": "power", "args": {"a": [1,2,3,4,5], "a_shape": [5], "b": [1,1,1,1,1], "b_shape": [5]}, "expected": arr_result(np.power(np.array([1,2,3,4,5], dtype=np.float64), np.ones(5)))})
    cases.append({"id": "pow_neg_base", "op": "power", "args": {"a": [-2, -2, -2], "a_shape": [3], "b": [2, 3, 0], "b_shape": [3]}, "expected": arr_result(np.power(np.array([-2.0, -2.0, -2.0]), np.array([2.0, 3.0, 0.0])))})

    # NaN propagation
    cases.append({"id": "add_nan", "op": "add", "args": {"a": [1, "NaN", 3], "a_shape": [3], "b": [4, 5, "NaN"], "b_shape": [3]}, "expected": arr_result(np.add(np.array([1, np.nan, 3]), np.array([4, 5, np.nan])))})
    cases.append({"id": "mul_nan", "op": "multiply", "args": {"a": [1, "NaN", 3], "a_shape": [3], "b": [4, 5, "NaN"], "b_shape": [3]}, "expected": arr_result(np.multiply(np.array([1, np.nan, 3]), np.array([4, 5, np.nan])))})
    cases.append({"id": "sub_nan", "op": "subtract", "args": {"a": ["NaN", 2, 3], "a_shape": [3], "b": [1, "NaN", 3], "b_shape": [3]}, "expected": arr_result(np.subtract(np.array([np.nan, 2, 3]), np.array([1, np.nan, 3])))})
    cases.append({"id": "div_nan", "op": "divide", "args": {"a": ["NaN", 6], "a_shape": [2], "b": [2, "NaN"], "b_shape": [2]}, "expected": arr_result(np.divide(np.array([np.nan, 6]), np.array([2, np.nan])))})

    # Single-element arrays
    cases.append({"id": "add_single", "op": "add", "args": {"a": [5], "a_shape": [1], "b": [3], "b_shape": [1]}, "expected": arr_result(np.add(np.array([5.0]), np.array([3.0])))})

    scalar_source = np.array([1.0, 2.0, 3.0], dtype=np.float64)
    for name, fn in [
        ("add", np.add),
        ("subtract", np.subtract),
        ("multiply", np.multiply),
        ("divide", np.divide),
        ("power", np.power),
    ]:
        cases.append({
            "id": f"{name}_scalar_right",
            "op": name,
            "args": {"a": scalar_source.tolist(), "a_shape": [3], "scalar": 2.0, "scalar_position": "right"},
            "expected": arr_result(fn(scalar_source, 2.0)),
        })
        cases.append({
            "id": f"{name}_scalar_left",
            "op": name,
            "args": {"a": scalar_source.tolist(), "a_shape": [3], "scalar": 2.0, "scalar_position": "left"},
            "expected": arr_result(fn(2.0, scalar_source)),
        })

    strided_source = np.array([[1.0, 2.0], [3.0, 4.0]], dtype=np.float64)
    for name, fn in [
        ("add", np.add),
        ("subtract", np.subtract),
        ("multiply", np.multiply),
        ("divide", np.divide),
        ("power", np.power),
    ]:
        cases.append({
            "id": f"{name}_transpose",
            "op": name,
            "args": {
                "a": strided_source.flatten().tolist(), "a_shape": [2, 2], "a_layout": "transpose",
                "b": strided_source.flatten().tolist(), "b_shape": [2, 2], "b_layout": "transpose",
            },
            "expected": arr_result(fn(strided_source.T, strided_source.T)),
        })

    return cases


def gen_scalar_ufuncs():
    """Scalar ufunc operations: addScalar, etc."""
    cases = []

    a = np.array([1, 2, 3, 4, 5], dtype=np.float64)

    cases.append({"id": "addScalar_int", "op": "addScalar", "args": {"a": [1,2,3,4,5], "a_shape": [5], "scalar": 10}, "expected": arr_result(a + 10)})
    cases.append({"id": "subScalar_int", "op": "subtractScalar", "args": {"a": [1,2,3,4,5], "a_shape": [5], "scalar": 1}, "expected": arr_result(a - 1)})
    cases.append({"id": "mulScalar_float", "op": "multiplyScalar", "args": {"a": [1,2,3,4,5], "a_shape": [5], "scalar": 2.5}, "expected": arr_result(a * 2.5)})
    cases.append({"id": "divScalar_float", "op": "divideScalar", "args": {"a": [1,2,3,4,5], "a_shape": [5], "scalar": 2.0}, "expected": arr_result(a / 2.0)})
    cases.append({"id": "powScalar_int", "op": "powerScalar", "args": {"a": [1,2,3,4,5], "a_shape": [5], "scalar": 2}, "expected": arr_result(a ** 2)})
    cases.append({"id": "powScalar_0.5", "op": "powerScalar", "args": {"a": [1,4,9,16,25], "a_shape": [5], "scalar": 0.5}, "expected": arr_result(np.array([1,4,9,16,25], dtype=np.float64) ** 0.5)})
    cases.append({"id": "powScalar_0", "op": "powerScalar", "args": {"a": [1,2,3,4,5], "a_shape": [5], "scalar": 0}, "expected": arr_result(a ** 0)})
    cases.append({"id": "divScalar_zero", "op": "divideScalar", "args": {"a": [1, -1, 0], "a_shape": [3], "scalar": 0.0}, "expected": arr_result(np.array([1.0, -1.0, 0.0]) / 0.0)})
    cases.append({"id": "subScalar_neg", "op": "subtractScalar", "args": {"a": [1,2,3], "a_shape": [3], "scalar": -5}, "expected": arr_result(np.array([1.0, 2.0, 3.0]) - (-5))})
    cases.append({"id": "mulScalar_zero", "op": "multiplyScalar", "args": {"a": [1,2,3], "a_shape": [3], "scalar": 0}, "expected": arr_result(np.array([1.0, 2.0, 3.0]) * 0)})

    # 2D scalar ops
    a2 = np.array([[1, 2, 3], [4, 5, 6]], dtype=np.float64)
    cases.append({"id": "addScalar_2d", "op": "addScalar", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "scalar": 100}, "expected": arr_result(a2 + 100)})
    cases.append({"id": "mulScalar_2d", "op": "multiplyScalar", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "scalar": -1}, "expected": arr_result(a2 * -1)})

    # 0-d scalar ops
    s = np.array(5.0)
    cases.append({"id": "addScalar_0d", "op": "addScalar", "args": {"a": [5], "a_shape": [], "scalar": 3}, "expected": arr_result(s + 3)})
    cases.append({"id": "mulScalar_0d", "op": "multiplyScalar", "args": {"a": [5], "a_shape": [], "scalar": 2}, "expected": arr_result(s * 2)})

    return cases


def gen_unary_ufuncs():
    """Unary ufunc operations: negative, abs, sqrt, exp, log."""
    cases = []

    a = np.array([1.0, -2.0, 3.0, -4.0, 5.0])
    cases.append({"id": "negative_1d", "op": "negative", "args": {"a": [1,-2,3,-4,5], "a_shape": [5]}, "expected": arr_result(np.negative(a))})
    cases.append({"id": "abs_1d", "op": "abs", "args": {"a": [1,-2,3,-4,5], "a_shape": [5]}, "expected": arr_result(np.abs(a))})

    b = np.array([1.0, 4.0, 9.0, 16.0, 25.0])
    cases.append({"id": "sqrt_1d", "op": "sqrt", "args": {"a": [1,4,9,16,25], "a_shape": [5]}, "expected": arr_result(np.sqrt(b))})

    c = np.array([0.0, 1.0, 2.0, -1.0])
    cases.append({"id": "exp_1d", "op": "exp", "args": {"a": [0,1,2,-1], "a_shape": [4]}, "expected": arr_result(np.exp(c))})
    cases.append({"id": "log_1d", "op": "log", "args": {"a": [1, 2.718281828459045, 10, 100], "a_shape": [4]}, "expected": arr_result(np.log(np.array([1, np.e, 10, 100])))})

    # Special values
    cases.append({"id": "sqrt_neg", "op": "sqrt", "args": {"a": [-1], "a_shape": [1]}, "expected": arr_result(np.sqrt(np.array([-1.0])))})
    cases.append({"id": "log_zero", "op": "log", "args": {"a": [0], "a_shape": [1]}, "expected": arr_result(np.log(np.array([0.0])))})
    cases.append({"id": "log_neg", "op": "log", "args": {"a": [-1], "a_shape": [1]}, "expected": arr_result(np.log(np.array([-1.0])))})
    cases.append({"id": "exp_large", "op": "exp", "args": {"a": [100, 710], "a_shape": [2]}, "expected": arr_result(np.exp(np.array([100.0, 710.0])))})

    # sqrt(0) = 0 exactly
    cases.append({"id": "sqrt_zero", "op": "sqrt", "args": {"a": [0], "a_shape": [1]}, "expected": arr_result(np.sqrt(np.array([0.0])))})
    # log(1) = 0 exactly
    cases.append({"id": "log_one", "op": "log", "args": {"a": [1], "a_shape": [1]}, "expected": arr_result(np.log(np.array([1.0])))})
    # exp(0) = 1 exactly
    cases.append({"id": "exp_zero", "op": "exp", "args": {"a": [0], "a_shape": [1]}, "expected": arr_result(np.exp(np.array([0.0])))})
    # negative(0) = 0 (sign bit)
    cases.append({"id": "negative_zero", "op": "negative", "args": {"a": [0], "a_shape": [1]}, "expected": arr_result(np.negative(np.array([0.0])))})
    # abs(0) = 0
    cases.append({"id": "abs_zero", "op": "abs", "args": {"a": [0], "a_shape": [1]}, "expected": arr_result(np.abs(np.array([0.0])))})

    # NaN through unary ops
    cases.append({"id": "negative_nan", "op": "negative", "args": {"a": ["NaN", 1, "-Inf"], "a_shape": [3]}, "expected": arr_result(np.negative(np.array([np.nan, 1, -np.inf])))})
    cases.append({"id": "abs_nan", "op": "abs", "args": {"a": ["NaN", -1, "-Inf"], "a_shape": [3]}, "expected": arr_result(np.abs(np.array([np.nan, -1, -np.inf])))})
    cases.append({"id": "sqrt_nan", "op": "sqrt", "args": {"a": ["NaN"], "a_shape": [1]}, "expected": arr_result(np.sqrt(np.array([np.nan])))})
    cases.append({"id": "exp_nan", "op": "exp", "args": {"a": ["NaN"], "a_shape": [1]}, "expected": arr_result(np.exp(np.array([np.nan])))})
    cases.append({"id": "log_nan", "op": "log", "args": {"a": ["NaN"], "a_shape": [1]}, "expected": arr_result(np.log(np.array([np.nan])))})

    # 2D unary
    m = np.array([[1, -2, 3], [-4, 5, -6]], dtype=np.float64)
    cases.append({"id": "abs_2d", "op": "abs", "args": {"a": [1,-2,3,-4,5,-6], "a_shape": [2, 3]}, "expected": arr_result(np.abs(m))})
    cases.append({"id": "negative_2d", "op": "negative", "args": {"a": [1,-2,3,-4,5,-6], "a_shape": [2, 3]}, "expected": arr_result(np.negative(m))})

    # 0-d unary
    cases.append({"id": "negative_0d", "op": "negative", "args": {"a": [5], "a_shape": []}, "expected": arr_result(np.negative(np.array(5.0)))})
    cases.append({"id": "sqrt_0d", "op": "sqrt", "args": {"a": [9], "a_shape": []}, "expected": arr_result(np.sqrt(np.array(9.0)))})
    cases.append({"id": "exp_0d", "op": "exp", "args": {"a": [1], "a_shape": []}, "expected": arr_result(np.exp(np.array(1.0)))})

    strided_source = np.array([[1.0, 4.0], [9.0, 16.0]], dtype=np.float64)
    for name, fn in [
        ("negative", np.negative),
        ("abs", np.abs),
        ("sqrt", np.sqrt),
        ("exp", np.exp),
        ("log", np.log),
    ]:
        cases.append({
            "id": f"{name}_transpose",
            "op": name,
            "args": {"a": strided_source.flatten().tolist(), "a_shape": [2, 2], "a_layout": "transpose"},
            "expected": arr_result(fn(strided_source.T)),
        })

    return cases


def gen_comparison_ufuncs():
    """Comparison ufuncs: equal, notEqual, less, etc."""
    cases = gen_bounded_broadcast(["equal","notEqual","less","lessEqual","greater","greaterEqual"])

    a = np.array([1.0, 2.0, 3.0, 4.0, 5.0])
    b = np.array([1.0, 0.0, 3.0, 5.0, 4.0])

    cases.append({"id": "equal_1d", "op": "equal", "args": {"a": list(a), "a_shape": [5], "b": list(b), "b_shape": [5]}, "expected": arr_result(np.equal(a, b).astype(np.float64))})
    cases.append({"id": "notEqual_1d", "op": "notEqual", "args": {"a": list(a), "a_shape": [5], "b": list(b), "b_shape": [5]}, "expected": arr_result(np.not_equal(a, b).astype(np.float64))})
    cases.append({"id": "less_1d", "op": "less", "args": {"a": list(a), "a_shape": [5], "b": list(b), "b_shape": [5]}, "expected": arr_result(np.less(a, b).astype(np.float64))})
    cases.append({"id": "lessEqual_1d", "op": "lessEqual", "args": {"a": list(a), "a_shape": [5], "b": list(b), "b_shape": [5]}, "expected": arr_result(np.less_equal(a, b).astype(np.float64))})
    cases.append({"id": "greater_1d", "op": "greater", "args": {"a": list(a), "a_shape": [5], "b": list(b), "b_shape": [5]}, "expected": arr_result(np.greater(a, b).astype(np.float64))})
    cases.append({"id": "greaterEqual_1d", "op": "greaterEqual", "args": {"a": list(a), "a_shape": [5], "b": list(b), "b_shape": [5]}, "expected": arr_result(np.greater_equal(a, b).astype(np.float64))})

    # NaN comparisons (IEEE 754: NaN != NaN)
    nan_a = np.array([np.nan, 1, np.nan])
    nan_b = np.array([np.nan, np.nan, 1])
    cases.append({"id": "equal_nan", "op": "equal", "args": {"a": ["NaN", 1, "NaN"], "a_shape": [3], "b": ["NaN", "NaN", 1], "b_shape": [3]}, "expected": arr_result(np.equal(nan_a, nan_b).astype(np.float64))})
    cases.append({"id": "less_nan", "op": "less", "args": {"a": ["NaN", 1, "NaN"], "a_shape": [3], "b": ["NaN", "NaN", 1], "b_shape": [3]}, "expected": arr_result(np.less(nan_a, nan_b).astype(np.float64))})
    cases.append({"id": "notEqual_nan", "op": "notEqual", "args": {"a": ["NaN", 1, "NaN"], "a_shape": [3], "b": ["NaN", "NaN", 1], "b_shape": [3]}, "expected": arr_result(np.not_equal(nan_a, nan_b).astype(np.float64))})

    # Broadcasting comparison: (2,3) vs (3,)
    a2 = np.array([[1, 5, 3], [4, 2, 6]], dtype=np.float64)
    b1 = np.array([3, 3, 3], dtype=np.float64)
    cases.append({"id": "greater_broadcast", "op": "greater", "args": {"a": [1,5,3,4,2,6], "a_shape": [2, 3], "b": [3,3,3], "b_shape": [3]}, "expected": arr_result(np.greater(a2, b1).astype(np.float64))})
    cases.append({"id": "lessEqual_broadcast", "op": "lessEqual", "args": {"a": [1,5,3,4,2,6], "a_shape": [2, 3], "b": [3,3,3], "b_shape": [3]}, "expected": arr_result(np.less_equal(a2, b1).astype(np.float64))})

    # Inf comparisons
    inf_a = np.array([np.inf, -np.inf, 0, np.inf])
    inf_b = np.array([np.inf, np.inf, -np.inf, 0])
    cases.append({"id": "equal_inf", "op": "equal", "args": {"a": ["Inf", "-Inf", 0, "Inf"], "a_shape": [4], "b": ["Inf", "Inf", "-Inf", 0], "b_shape": [4]}, "expected": arr_result(np.equal(inf_a, inf_b).astype(np.float64))})
    cases.append({"id": "less_inf", "op": "less", "args": {"a": ["Inf", "-Inf", 0, "Inf"], "a_shape": [4], "b": ["Inf", "Inf", "-Inf", 0], "b_shape": [4]}, "expected": arr_result(np.less(inf_a, inf_b).astype(np.float64))})

    # 0-d comparison
    cases.append({"id": "equal_0d", "op": "equal", "args": {"a": [5], "a_shape": [], "b": [5], "b_shape": []}, "expected": arr_result(np.equal(np.array(5.0), np.array(5.0)).astype(np.float64))})
    cases.append({"id": "less_0d", "op": "less", "args": {"a": [3], "a_shape": [], "b": [5], "b_shape": []}, "expected": arr_result(np.less(np.array(3.0), np.array(5.0)).astype(np.float64))})

    return cases


def composition_inputs():
    base = np.arange(1, 7, dtype=np.float64).reshape(2, 3)
    padded = np.vstack([np.array([[99.,99.,99.]]), base])
    vector = np.array([1.,2.,3.])
    return [
        ("transpose", base, "transpose", base.T),
        ("offset", padded, [{"kind":"slice","index":"1:,:"}], padded[1:,:]),
        ("reverse", base, [{"kind":"slice","index":"::-1,:"}], base[::-1,:]),
        ("zero_stride", vector, [{"kind":"broadcast","shape":[2,3]}], np.broadcast_to(vector,(2,3))),
    ]


def gen_composition_reductions():
    cases = []
    for name in ["sum","mean","min","max","prod","argmin","argmax","nansum","nanmean","nanmin","nanmax"]:
        function = getattr(np,name)
        for label, base, layout, view in composition_inputs():
            args = {"a":to_list(base),"a_shape":list(base.shape),"a_layout":layout}
            cases.append({"id":f"p2_reduce_{name}_{label}_all","op":f"{name}All","args":args,
                "expected":scalar_result(function(view))})
            if name not in {"argmin","argmax"}:
                cases.append({"id":f"p2_reduce_{name}_{label}_axis","op":f"{name}Axis",
                    "args":{**args,"axis":-1,"keepdims":True},
                    "expected":arr_result(function(view,axis=-1,keepdims=True))})
    return cases


def gen_reductions():
    """Reduction operations: sum, mean, min, max, prod, argmin, argmax."""
    cases = gen_composition_reductions()

    a = np.array([1.0, 2.0, 3.0, 4.0, 5.0])

    # Full reductions
    cases.append({"id": "sum_all", "op": "sumAll", "args": {"a": list(a), "a_shape": [5]}, "expected": scalar_result(np.sum(a))})
    cases.append({"id": "mean_all", "op": "meanAll", "args": {"a": list(a), "a_shape": [5]}, "expected": scalar_result(np.mean(a))})
    cases.append({"id": "min_all", "op": "minAll", "args": {"a": list(a), "a_shape": [5]}, "expected": scalar_result(np.min(a))})
    cases.append({"id": "max_all", "op": "maxAll", "args": {"a": list(a), "a_shape": [5]}, "expected": scalar_result(np.max(a))})
    cases.append({"id": "prod_all", "op": "prodAll", "args": {"a": list(a), "a_shape": [5]}, "expected": scalar_result(np.prod(a))})
    cases.append({"id": "argmin_all", "op": "argminAll", "args": {"a": list(a), "a_shape": [5]}, "expected": scalar_result(float(np.argmin(a)))})
    cases.append({"id": "argmax_all", "op": "argmaxAll", "args": {"a": list(a), "a_shape": [5]}, "expected": scalar_result(float(np.argmax(a)))})

    # 2D axis reductions
    m = np.array([[1.0, 2.0, 3.0], [4.0, 5.0, 6.0]])
    cases.append({"id": "sum_axis0", "op": "sumAxis", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "axis": 0}, "expected": arr_result(np.sum(m, axis=0))})
    cases.append({"id": "sum_axis1", "op": "sumAxis", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "axis": 1}, "expected": arr_result(np.sum(m, axis=1))})
    cases.append({"id": "mean_axis0", "op": "meanAxis", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "axis": 0}, "expected": arr_result(np.mean(m, axis=0))})
    cases.append({"id": "mean_axis1", "op": "meanAxis", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "axis": 1}, "expected": arr_result(np.mean(m, axis=1))})
    cases.append({"id": "min_axis0", "op": "minAxis", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "axis": 0}, "expected": arr_result(np.min(m, axis=0))})
    cases.append({"id": "max_axis1", "op": "maxAxis", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "axis": 1}, "expected": arr_result(np.max(m, axis=1))})
    cases.append({"id": "argmin_axis1", "op": "argminAxis", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "axis": 1}, "expected": arr_result(np.argmin(m, axis=1))})
    cases.append({"id": "argmax_axis0", "op": "argmaxAxis", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "axis": 0}, "expected": arr_result(np.argmax(m, axis=0))})
    cases.append({"id": "prod_axis1", "op": "prodAxis", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "axis": 1}, "expected": arr_result(np.prod(m, axis=1))})

    # Keepdims
    cases.append({"id": "sum_axis0_keepdims", "op": "sumAxis", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "axis": 0, "keepdims": True}, "expected": arr_result(np.sum(m, axis=0, keepdims=True))})
    cases.append({"id": "mean_axis1_keepdims", "op": "meanAxis", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "axis": 1, "keepdims": True}, "expected": arr_result(np.mean(m, axis=1, keepdims=True))})

    # NaN propagation in reductions
    nan_arr = np.array([1.0, np.nan, 3.0, 4.0])
    cases.append({"id": "sum_all_nan", "op": "sumAll", "args": {"a": [1, "NaN", 3, 4], "a_shape": [4]}, "expected": scalar_result(np.sum(nan_arr))})
    cases.append({"id": "min_all_nan", "op": "minAll", "args": {"a": [1, "NaN", 3, 4], "a_shape": [4]}, "expected": scalar_result(np.min(nan_arr))})
    cases.append({"id": "max_all_nan", "op": "maxAll", "args": {"a": [1, "NaN", 3, 4], "a_shape": [4]}, "expected": scalar_result(np.max(nan_arr))})
    cases.append({"id": "mean_all_nan", "op": "meanAll", "args": {"a": [1, "NaN", 3, 4], "a_shape": [4]}, "expected": scalar_result(np.mean(nan_arr))})
    cases.append({"id": "prod_all_nan", "op": "prodAll", "args": {"a": [1, "NaN", 3, 4], "a_shape": [4]}, "expected": scalar_result(np.prod(nan_arr))})

    # argmin/argmax with NaN (returns index of first NaN)
    nan_arr2 = np.array([3.0, 1.0, np.nan, 2.0])
    cases.append({"id": "argmin_nan", "op": "argminAll", "args": {"a": [3, 1, "NaN", 2], "a_shape": [4]}, "expected": scalar_result(float(np.argmin(nan_arr2)))})
    cases.append({"id": "argmax_nan", "op": "argmaxAll", "args": {"a": [3, 1, "NaN", 2], "a_shape": [4]}, "expected": scalar_result(float(np.argmax(nan_arr2)))})

    # 0-d reductions
    s = np.array(42.0)
    cases.append({"id": "sum_0d", "op": "sumAll", "args": {"a": [42], "a_shape": []}, "expected": scalar_result(np.sum(s))})
    cases.append({"id": "mean_0d", "op": "meanAll", "args": {"a": [42], "a_shape": []}, "expected": scalar_result(np.mean(s))})
    cases.append({"id": "argmin_0d", "op": "argminAll", "args": {"a": [42], "a_shape": []}, "expected": scalar_result(float(np.argmin(s)))})
    cases.append({"id": "argmax_0d", "op": "argmaxAll", "args": {"a": [42], "a_shape": []}, "expected": scalar_result(float(np.argmax(s)))})
    cases.append({"id": "prod_0d", "op": "prodAll", "args": {"a": [42], "a_shape": []}, "expected": scalar_result(np.prod(s))})
    cases.append({"id": "min_0d", "op": "minAll", "args": {"a": [42], "a_shape": []}, "expected": scalar_result(np.min(s))})
    cases.append({"id": "max_0d", "op": "maxAll", "args": {"a": [42], "a_shape": []}, "expected": scalar_result(np.max(s))})

    # Single-element array reductions
    single = np.array([7.0])
    cases.append({"id": "sum_single", "op": "sumAll", "args": {"a": [7], "a_shape": [1]}, "expected": scalar_result(np.sum(single))})
    cases.append({"id": "mean_single", "op": "meanAll", "args": {"a": [7], "a_shape": [1]}, "expected": scalar_result(np.mean(single))})
    cases.append({"id": "argmin_single", "op": "argminAll", "args": {"a": [7], "a_shape": [1]}, "expected": scalar_result(float(np.argmin(single)))})

    # Negative values reduction
    neg = np.array([-5, -3, -1, -4, -2], dtype=np.float64)
    cases.append({"id": "min_neg", "op": "minAll", "args": {"a": [-5, -3, -1, -4, -2], "a_shape": [5]}, "expected": scalar_result(np.min(neg))})
    cases.append({"id": "max_neg", "op": "maxAll", "args": {"a": [-5, -3, -1, -4, -2], "a_shape": [5]}, "expected": scalar_result(np.max(neg))})
    cases.append({"id": "argmin_neg", "op": "argminAll", "args": {"a": [-5, -3, -1, -4, -2], "a_shape": [5]}, "expected": scalar_result(float(np.argmin(neg)))})
    cases.append({"id": "argmax_neg", "op": "argmaxAll", "args": {"a": [-5, -3, -1, -4, -2], "a_shape": [5]}, "expected": scalar_result(float(np.argmax(neg)))})

    # 3D reductions
    t = np.arange(24, dtype=np.float64).reshape(2, 3, 4)
    cases.append({"id": "sum_3d_axis0", "op": "sumAxis", "args": {"a": list(range(24)), "a_shape": [2, 3, 4], "axis": 0}, "expected": arr_result(np.sum(t, axis=0))})
    cases.append({"id": "sum_3d_axis2", "op": "sumAxis", "args": {"a": list(range(24)), "a_shape": [2, 3, 4], "axis": 2}, "expected": arr_result(np.sum(t, axis=2))})
    cases.append({"id": "max_3d_axis1", "op": "maxAxis", "args": {"a": list(range(24)), "a_shape": [2, 3, 4], "axis": 1}, "expected": arr_result(np.max(t, axis=1))})

    # Negative axis
    cases.append({"id": "sum_neg_axis", "op": "sumAxis", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "axis": -1}, "expected": arr_result(np.sum(m, axis=-1))})

    # Reduction with all same values
    same = np.array([5.0, 5.0, 5.0])
    cases.append({"id": "min_same", "op": "minAll", "args": {"a": [5, 5, 5], "a_shape": [3]}, "expected": scalar_result(np.min(same))})
    cases.append({"id": "argmin_same", "op": "argminAll", "args": {"a": [5, 5, 5], "a_shape": [3]}, "expected": scalar_result(float(np.argmin(same)))})

    return cases


def gen_nan_reductions():
    """NaN-aware reduction operations."""
    cases = []

    a = np.array([1.0, np.nan, 3.0, np.nan, 5.0])
    cases.append({"id": "nansum_all", "op": "nansumAll", "args": {"a": [1, "NaN", 3, "NaN", 5], "a_shape": [5]}, "expected": scalar_result(np.nansum(a))})
    cases.append({"id": "nanmean_all", "op": "nanmeanAll", "args": {"a": [1, "NaN", 3, "NaN", 5], "a_shape": [5]}, "expected": scalar_result(np.nanmean(a))})
    cases.append({"id": "nanmin_all", "op": "nanminAll", "args": {"a": [1, "NaN", 3, "NaN", 5], "a_shape": [5]}, "expected": scalar_result(np.nanmin(a))})
    cases.append({"id": "nanmax_all", "op": "nanmaxAll", "args": {"a": [1, "NaN", 3, "NaN", 5], "a_shape": [5]}, "expected": scalar_result(np.nanmax(a))})

    # All-NaN
    allnan = np.array([np.nan, np.nan, np.nan])
    cases.append({"id": "nansum_allnan", "op": "nansumAll", "args": {"a": ["NaN", "NaN", "NaN"], "a_shape": [3]}, "expected": scalar_result(np.nansum(allnan))})
    cases.append({"id": "nanmean_allnan", "op": "nanmeanAll", "args": {"a": ["NaN", "NaN", "NaN"], "a_shape": [3]}, "expected": scalar_result(np.nanmean(allnan))})

    # No NaN
    nonan = np.array([1.0, 2.0, 3.0])
    cases.append({"id": "nansum_nonan", "op": "nansumAll", "args": {"a": [1, 2, 3], "a_shape": [3]}, "expected": scalar_result(np.nansum(nonan))})
    cases.append({"id": "nanmean_nonan", "op": "nanmeanAll", "args": {"a": [1, 2, 3], "a_shape": [3]}, "expected": scalar_result(np.nanmean(nonan))})
    cases.append({"id": "nanmin_nonan", "op": "nanminAll", "args": {"a": [1, 2, 3], "a_shape": [3]}, "expected": scalar_result(np.nanmin(nonan))})
    cases.append({"id": "nanmax_nonan", "op": "nanmaxAll", "args": {"a": [1, 2, 3], "a_shape": [3]}, "expected": scalar_result(np.nanmax(nonan))})

    # 2D axis nan reductions
    m = np.array([[1, np.nan, 3], [4, 5, np.nan]])
    cases.append({"id": "nansum_axis1", "op": "nansumAxis", "args": {"a": [1, "NaN", 3, 4, 5, "NaN"], "a_shape": [2, 3], "axis": 1}, "expected": arr_result(np.nansum(m, axis=1))})
    cases.append({"id": "nanmean_axis0", "op": "nanmeanAxis", "args": {"a": [1, "NaN", 3, 4, 5, "NaN"], "a_shape": [2, 3], "axis": 0}, "expected": arr_result(np.nanmean(m, axis=0))})
    cases.append({"id": "nanmin_axis1", "op": "nanminAxis", "args": {"a": [1, "NaN", 3, 4, 5, "NaN"], "a_shape": [2, 3], "axis": 1}, "expected": arr_result(np.nanmin(m, axis=1))})
    cases.append({"id": "nanmax_axis0", "op": "nanmaxAxis", "args": {"a": [1, "NaN", 3, 4, 5, "NaN"], "a_shape": [2, 3], "axis": 0}, "expected": arr_result(np.nanmax(m, axis=0))})
    cases.append({"id": "nansum_axis0", "op": "nansumAxis", "args": {"a": [1, "NaN", 3, 4, 5, "NaN"], "a_shape": [2, 3], "axis": 0}, "expected": arr_result(np.nansum(m, axis=0))})
    cases.append({"id": "nanmax_axis1", "op": "nanmaxAxis", "args": {"a": [1, "NaN", 3, 4, 5, "NaN"], "a_shape": [2, 3], "axis": 1}, "expected": arr_result(np.nanmax(m, axis=1))})

    # 0-d nan reductions
    cases.append({"id": "nansum_0d", "op": "nansumAll", "args": {"a": ["NaN"], "a_shape": []}, "expected": scalar_result(np.nansum(np.array(np.nan)))})
    cases.append({"id": "nanmean_0d_val", "op": "nanmeanAll", "args": {"a": [5], "a_shape": []}, "expected": scalar_result(np.nanmean(np.array(5.0)))})

    return cases


def gen_dot():
    """Dot product operations."""
    cases = []

    # 1D x 1D → scalar
    a = np.array([1, 2, 3], dtype=np.float64)
    b = np.array([4, 5, 6], dtype=np.float64)
    cases.append({"id": "dot_1d_1d", "op": "dot", "args": {"a": [1,2,3], "a_shape": [3], "b": [4,5,6], "b_shape": [3]}, "expected": arr_result(np.dot(a, b))})

    # 2D x 1D → 1D
    A = np.array([[1, 2, 3], [4, 5, 6]], dtype=np.float64)
    cases.append({"id": "dot_2d_1d", "op": "dot", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "b": [1,2,3], "b_shape": [3]}, "expected": arr_result(np.dot(A, a))})

    # 1D x 2D → 1D
    cases.append({"id": "dot_1d_2d", "op": "dot", "args": {"a": [1,2], "a_shape": [2], "b": [1,2,3,4,5,6], "b_shape": [2, 3]}, "expected": arr_result(np.dot(np.array([1,2], dtype=np.float64), A))})

    # 2D x 2D → 2D
    B = np.array([[1, 2], [3, 4], [5, 6]], dtype=np.float64)
    cases.append({"id": "dot_2d_2d", "op": "dot", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "b": [1,2,3,4,5,6], "b_shape": [3, 2]}, "expected": arr_result(np.dot(A, B))})

    # Square matmul
    C = np.array([[1, 2], [3, 4]], dtype=np.float64)
    D = np.array([[5, 6], [7, 8]], dtype=np.float64)
    cases.append({"id": "dot_square", "op": "dot", "args": {"a": [1,2,3,4], "a_shape": [2, 2], "b": [5,6,7,8], "b_shape": [2, 2]}, "expected": arr_result(np.dot(C, D))})

    # Identity matmul
    I = np.eye(3)
    X = np.array([[1,2,3],[4,5,6],[7,8,9]], dtype=np.float64)
    cases.append({"id": "dot_identity", "op": "dot", "args": {"a": list(I.flatten()), "a_shape": [3, 3], "b": list(X.flatten()), "b_shape": [3, 3]}, "expected": arr_result(np.dot(I, X))})

    # 0-d dot (scalar multiply)
    cases.append({"id": "dot_0d", "op": "dot", "args": {"a": [3], "a_shape": [], "b": [1,2,3], "b_shape": [3]}, "expected": arr_result(np.dot(np.float64(3), np.array([1,2,3], dtype=np.float64)))})

    return cases


def gen_order_stats(op):
    cases = []
    a = np.array([[1, -2, 8, 3], [5, 5, 0, 9], [3, 8, -1, -2]], dtype=np.float64)
    for name, data, axis, keep, q in [
        ("all", a, None, False, 97.5),
        ("rows", a, -1, True, [100, 50, 0, 50]),
        ("columns", a, 0, False, 25),
        ("cube", a.reshape(2, 3, 2), 1, False, [0, 10, 30, 95, 100]),
    ]:
        opts = {} if axis is None else {"axis": axis, "keepdims": keep}
        if op.startswith("nan"):
            data = data.copy()
            data.flat[::4] = np.nan
            if name == "columns":
                q = [50]
        if op.endswith("percentile"):
            opts["q"] = q
        value = getattr(np, op)(data, **opts)
        cases.append({"id": op + "_" + name, "op": op, "args": {
            "a": to_list(data), "a_shape": list(data.shape), **opts},
            "expected": scalar_result(value) if np.isscalar(value) else arr_result(value)})
    return cases


def gen_qr():
    return matrix_cases("qr", lambda a: np.abs(np.linalg.qr(a, mode="reduced")[1]), [
        ("tall", [[1, 2], [4, 3], [0, 7], [-2, 1]]),
        ("wide", [[1, 2, 0, 1], [-1, 3, 4, 7]]),
        ("deficient", [[1, 2], [2, 4], [-1, -2]]),
        ("repeated", [[0, 3], [3, 0]]),
    ])


def gen_svd():
    return matrix_cases("svd", lambda a: np.linalg.svd(a, full_matrices=False)[1], [
        ("tall", [[1, 2], [4, 3], [0, 7], [-2, 1]]),
        ("wide", [[1, 2, 0, 1], [-1, 3, 4, 7]]),
        ("deficient", [[1, 2], [2, 4], [-1, -2]]),
        ("repeated", [[0, 3], [3, 0]]),
    ])


def gen_irfft():
    cases = []
    for name, n, real, imag in [
        ("single", 1, [7], [10]),
        ("even", 4, [1, -2, 3], [7, 4, 5]),
        ("odd", 5, [1, -2, 3], [7, 4, 5]),
    ]:
        z = np.array(real) + 1j * np.array(imag)
        cases.append({"id": "irfft_" + name, "op": "irfft",
                      "args": {"a": real, "a_shape": [len(real)], "imag": imag, "n": n},
                      "expected": arr_result(np.fft.irfft(z, n=n))})
    return cases


def gen_fourier(op):
    cases = []
    for name, real, imag in [
        ("impulse", [0, 1, 0, 0], None),
        ("dc", [3] * 8, None),
        ("odd", [1, -2, 3, 4, 0], None),
        ("complex", [1, 2, -3, 4, 5, 0], [-1, 3, 4, 0, 1, -2]),
    ]:
        if op == "rfft" and imag is not None:
            continue
        args = {"a": real, "a_shape": [len(real)]}
        a = np.array(real, dtype=np.float64)
        if imag is not None:
            args["imag"] = imag
            a = a + 1j * np.array(imag)
        z = getattr(np.fft, op)(a)
        if op == "rfft":
            # The supported Fourier contract canonicalizes exact zeros to +0.
            z.real[z.real == 0] = 0.0
            z.imag[z.imag == 0] = 0.0
        cases.append({"id": op + "_" + name, "op": op, "args": args,
                      "expected": arr_result(np.stack([z.real, z.imag]))})
    return cases


def gen_corrcoef():
    with np.errstate(invalid="ignore"):
        return matrix_cases("corrcoef", lambda a: np.atleast_2d(np.corrcoef(a, rowvar=False)), [
            ("columns", [[1, 3, -1], [4, 2, -4], [3, -2, -3], [0, 1, 0]]),
            ("constant", [[2, 4, 1], [2, 1, -1], [2, 1, 3]]),
            ("single", [[1], [4], [2]]),
            ("offset", [[1e12, 1], [1e12+1, 3], [1e12-1, 5]]),
        ])


def gen_cov():
    return matrix_cases("cov", lambda a: np.atleast_2d(np.cov(a, rowvar=False, ddof=1)), [
        ("columns", [[1, 3], [4, 2], [3, -2], [0, 1]]),
        ("constant", [[2, 4, 1], [2, 1, -1], [2, 1, 3]]),
        ("single", [[1], [4], [2]]),
        ("offset", [[1e12, 1], [1e12+1, 3], [1e12-1, 5]]),
    ])


def gen_cholesky():
    return matrix_cases("cholesky", np.linalg.cholesky, [
        ("single", [[9]]),
        ("dense", [[4, 2, -2], [2, 10, 5], [-2, 5, 9]]),
        ("scaled", [[1e20, 0.5], [0.5, 1e-20]]),
        ("near", [[1, 1], [1, 1.000001]]),
    ])


def matrix_cases(op, fn, inputs):
    cases = []
    for name, values in inputs:
        a = np.asarray(values, dtype=np.float64)
        cases.append({"id": op + "_" + name, "op": op, "args": {
            "a": to_list(a), "a_shape": list(a.shape)}, "expected": arr_result(fn(a))})
    return cases


def gen_solve():
    cases = []
    for name, matrix, targets in [
        ("pivot", [[0, 2], [3, 1]], [4, 5]),
        ("multi", [[4, -1, 0], [-1, 3, -1], [0, -1, 2]], [[1, 0], [0, 3], [1, -1]]),
        ("column", [[-3]], [[6]]),
        ("conditioned", [[1, 1], [1, 1.000001]], [1, 0.999999]),
        ("empty", np.empty((0, 0)), np.empty((0, 2))),
    ]:
        a = np.asarray(matrix, dtype=np.float64)
        b = np.asarray(targets, dtype=np.float64)
        cases.append({"id": "solve_" + name, "op": "solve", "args": {
            "a": to_list(a), "a_shape": list(a.shape), "b": to_list(b), "b_shape": list(b.shape)},
            "expected": arr_result(np.linalg.solve(a, b))})
    return cases


def gen_lstsq():
    cases = []
    for name, design, targets in [
        ("tall", [[1, 0], [1, 1], [1, 2], [1, 3]], [1, 4, 4, 8]),
        ("wide", [[1, 1, 0], [0, 1, 1]], [1, 3]),
        ("duplicate", [[1, 0, 1], [0, 1, 0], [1, 1, 1]], [2, 3, 5]),
        ("multi", [[1, 0], [0, 1], [1, 1]], [[1, 3], [2, 4], [3, 7]]),
        ("conditioned", [[1, 1], [1, 1.0000001], [1, 0.9999999]], [1, 0.9999999, 1.0000001]),
        ("zero", [[0, 0], [0, 0]], [3, 4]),
    ]:
        a = np.asarray(design, dtype=np.float64)
        b = np.asarray(targets, dtype=np.float64)
        x = np.linalg.lstsq(a, b, rcond=None)[0]
        cases.append({"id": "lstsq_" + name, "op": "lstsq", "args": {
            "a": to_list(a), "a_shape": list(a.shape), "b": to_list(b), "b_shape": list(b.shape)},
            "expected": arr_result(x)})
    return cases


def gen_matmul():
    """Matmul operations."""
    cases = []

    # 2D x 2D
    A = np.array([[1, 2], [3, 4]], dtype=np.float64)
    B = np.array([[5, 6], [7, 8]], dtype=np.float64)
    cases.append({"id": "matmul_2d", "op": "matmul", "args": {"a": [1,2,3,4], "a_shape": [2, 2], "b": [5,6,7,8], "b_shape": [2, 2]}, "expected": arr_result(np.matmul(A, B))})

    # Store base C-order values and explicitly construct actual views in Node.
    left = np.arange(1, 7, dtype=np.float64).reshape(3, 2)
    right = np.arange(2, 10, dtype=np.float64).reshape(2, 4)
    for label, a_t, b_t in [("tc", True, False), ("ct", False, True), ("tt", True, True)]:
        a_base = left.T.copy() if a_t else left
        b_base = right.T.copy() if b_t else right
        args = {"a": to_list(a_base), "a_shape": list(a_base.shape),
                "b": to_list(b_base), "b_shape": list(b_base.shape)}
        if a_t:
            args["a_layout"] = "transpose"
        if b_t:
            args["b_layout"] = "transpose"
        cases.append({"id": f"matmul_dense_{label}", "op": "matmul", "args": args,
                      "expected": arr_result(np.matmul(a_base.T if a_t else a_base, b_base.T if b_t else b_base))})
    offset_base = np.array([[99,99],[1,2],[3,4],[5,6]], dtype=np.float64)
    cases.append({"id": "matmul_offset_transpose", "op": "matmul", "args": {
        "a": to_list(offset_base), "a_shape": [4,2],
        "a_layout": [{"kind": "slice", "index": "1:,:"}, {"kind": "transpose"}],
        "b": to_list(left), "b_shape": [3,2]},
        "expected": arr_result(np.matmul(offset_base[1:,:].T, left))})

    # 1D x 1D (inner product)
    a = np.array([1, 2, 3], dtype=np.float64)
    b = np.array([4, 5, 6], dtype=np.float64)
    cases.append({"id": "matmul_1d_1d", "op": "matmul", "args": {"a": [1,2,3], "a_shape": [3], "b": [4,5,6], "b_shape": [3]}, "expected": arr_result(np.matmul(a, b))})

    # Equal-batch 3D (the supported root intentionally does not broadcast batches).
    X = np.arange(12, dtype=np.float64).reshape(2, 2, 3)
    Y = np.arange(12, dtype=np.float64).reshape(2, 3, 2)
    cases.append({"id": "matmul_3d_batched", "op": "matmul", "args": {"a": list(range(12)), "a_shape": [2, 2, 3], "b": list(range(12)), "b_shape": [2, 3, 2]}, "expected": arr_result(np.matmul(X, Y))})

    # The same family must not be tied to one fixture's batch or matrix dimensions.
    B1_left = np.arange(6, dtype=np.float64).reshape(1, 2, 3)
    B1_right = np.arange(12, dtype=np.float64).reshape(1, 3, 4)
    cases.append({"id": "matmul_3d_batch1_rectangular", "op": "matmul", "args": {"a": to_list(B1_left), "a_shape": [1, 2, 3], "b": to_list(B1_right), "b_shape": [1, 3, 4]}, "expected": arr_result(np.matmul(B1_left, B1_right))})

    B3_left = np.arange(6, dtype=np.float64).reshape(3, 1, 2)
    B3_right = np.arange(18, dtype=np.float64).reshape(3, 2, 3)
    cases.append({"id": "matmul_3d_batch3_rectangular", "op": "matmul", "args": {"a": to_list(B3_left), "a_shape": [3, 1, 2], "b": to_list(B3_right), "b_shape": [3, 2, 3]}, "expected": arr_result(np.matmul(B3_left, B3_right))})

    empty_batch_left = np.empty((0, 2, 3), dtype=np.float64)
    empty_batch_right = np.empty((0, 3, 4), dtype=np.float64)
    cases.append({"id": "matmul_3d_empty_batch", "op": "matmul", "args": {"a": to_list(empty_batch_left), "a_shape": [0, 2, 3], "b": to_list(empty_batch_right), "b_shape": [0, 3, 4]}, "expected": arr_result(np.matmul(empty_batch_left, empty_batch_right))})

    empty_contract_left = np.empty((2, 3, 0), dtype=np.float64)
    empty_contract_right = np.empty((2, 0, 4), dtype=np.float64)
    cases.append({"id": "matmul_3d_empty_contract", "op": "matmul", "args": {"a": to_list(empty_contract_left), "a_shape": [2, 3, 0], "b": to_list(empty_contract_right), "b_shape": [2, 0, 4]}, "expected": arr_result(np.matmul(empty_contract_left, empty_contract_right))})

    # 2D x 1D
    M = np.array([[1, 2, 3], [4, 5, 6]], dtype=np.float64)
    v = np.array([1, 2, 3], dtype=np.float64)
    cases.append({"id": "matmul_2d_1d", "op": "matmul", "args": {"a": [1,2,3,4,5,6], "a_shape": [2, 3], "b": [1,2,3], "b_shape": [3]}, "expected": arr_result(np.matmul(M, v))})

    # 1D x 2D
    cases.append({"id": "matmul_1d_2d", "op": "matmul", "args": {"a": [1,2], "a_shape": [2], "b": [1,2,3,4,5,6], "b_shape": [2, 3]}, "expected": arr_result(np.matmul(np.array([1,2], dtype=np.float64), M))})

    return cases


def gen_indexing():
    """Indexing operations: getItem, sliceAxis, indexAxis."""
    cases = []

    a = np.arange(12, dtype=np.float64).reshape(3, 4)

    # getItem string indexing
    cases.append({"id": "getitem_row", "op": "getItem", "args": {"data": list(range(12)), "shape": [3, 4], "index": "0"}, "expected": arr_result(a[0])})
    cases.append({"id": "getitem_row_neg", "op": "getItem", "args": {"data": list(range(12)), "shape": [3, 4], "index": "-1"}, "expected": arr_result(a[-1])})
    cases.append({"id": "getitem_slice", "op": "getItem", "args": {"data": list(range(12)), "shape": [3, 4], "index": "0:2"}, "expected": arr_result(a[0:2])})
    cases.append({"id": "getitem_step", "op": "getItem", "args": {"data": list(range(12)), "shape": [3, 4], "index": "::2"}, "expected": arr_result(a[::2])})
    cases.append({"id": "getitem_scalar", "op": "getItem", "args": {"data": list(range(12)), "shape": [3, 4], "index": "1, 2"}, "expected": arr_result(a[1, 2])})
    cases.append({"id": "getitem_col_slice", "op": "getItem", "args": {"data": list(range(12)), "shape": [3, 4], "index": ":, 1:3"}, "expected": arr_result(a[:, 1:3])})
    cases.append({"id": "getitem_nested", "op": "getItem", "args": {"data": list(range(12)), "shape": [3, 4],
                  "layout": [{"kind": "slice", "index": ":,1:4"}], "index": "2:0:-1,::-2"},
                  "expected": arr_result(a[:, 1:4][2:0:-1, ::-2])})
    cases.append({"id": "getitem_ellipsis", "op": "getItem", "args": {"data": list(range(12)), "shape": [3, 4], "index": "..., 0"}, "expected": arr_result(a[..., 0])})
    cases.append({"id": "getitem_neg_step", "op": "getItem", "args": {"data": list(range(12)), "shape": [3, 4], "index": "::-1"}, "expected": arr_result(a[::-1])})

    # 3D indexing
    b = np.arange(24, dtype=np.float64).reshape(2, 3, 4)
    cases.append({"id": "getitem_3d_slice", "op": "getItem", "args": {"data": list(range(24)), "shape": [2, 3, 4], "index": "0, :, 1:3"}, "expected": arr_result(b[0, :, 1:3])})
    cases.append({"id": "getitem_3d_ellipsis", "op": "getItem", "args": {"data": list(range(24)), "shape": [2, 3, 4], "index": "..., 0"}, "expected": arr_result(b[..., 0])})

    # newaxis
    c = np.arange(6, dtype=np.float64).reshape(2, 3)
    cases.append({"id": "getitem_newaxis", "op": "getItem", "args": {"data": list(range(6)), "shape": [2, 3], "index": "newaxis, :, :"}, "expected": arr_result(c[np.newaxis, :, :])})
    cases.append({"id": "getitem_newaxis_end", "op": "getItem", "args": {"data": list(range(6)), "shape": [2, 3], "index": ":, :, newaxis"}, "expected": arr_result(c[:, :, np.newaxis])})

    # sliceAxis
    d = np.arange(10, dtype=np.float64)
    cases.append({"id": "sliceAxis_basic", "op": "sliceAxis", "args": {"data": list(range(10)), "shape": [10], "axis": 0, "start": 2, "stop": 7}, "expected": arr_result(d[2:7])})
    cases.append({"id": "sliceAxis_step", "op": "sliceAxis", "args": {"data": list(range(10)), "shape": [10], "axis": 0, "start": 0, "stop": 10, "step": 3}, "expected": arr_result(d[0:10:3])})
    cases.append({"id": "sliceAxis_neg", "op": "sliceAxis", "args": {"data": list(range(10)), "shape": [10], "axis": 0, "start": -3}, "expected": arr_result(d[-3:])})
    cases.append({"id": "sliceAxis_reverse", "op": "sliceAxis", "args": {"data": list(range(10)), "shape": [10], "axis": 0, "step": -1}, "expected": arr_result(d[::-1])})

    # indexAxis
    cases.append({"id": "indexAxis_row", "op": "indexAxis", "args": {"data": list(range(12)), "shape": [3, 4], "axis": 0, "index": 1}, "expected": arr_result(a[1])})
    cases.append({"id": "indexAxis_col", "op": "indexAxis", "args": {"data": list(range(12)), "shape": [3, 4], "axis": 1, "index": 2}, "expected": arr_result(a[:, 2])})
    cases.append({"id": "indexAxis_neg", "op": "indexAxis", "args": {"data": list(range(12)), "shape": [3, 4], "axis": 0, "index": -1}, "expected": arr_result(a[-1])})

    return cases


def gen_take():
    """Take (fancy indexing) operations."""
    cases = []

    a = np.arange(12, dtype=np.float64).reshape(3, 4)
    cases.append({"id": "take_axis0", "op": "take", "args": {"data": list(range(12)), "shape": [3, 4], "indices": [2, 0], "axis": 0}, "expected": arr_result(np.take(a, [2, 0], axis=0))})
    cases.append({"id": "take_axis1", "op": "take", "args": {"data": list(range(12)), "shape": [3, 4], "indices": [3, 1, 0], "axis": 1}, "expected": arr_result(np.take(a, [3, 1, 0], axis=1))})
    cases.append({"id": "take_feature_window", "op": "take", "args": {"data": list(range(12)), "shape": [3, 4],
                  "layout": [{"kind": "slice", "index": "::-1,1::2"}], "indices": [-1, 0, 0], "axis": 1},
                  "expected": arr_result(np.take(a[::-1, 1::2], [-1, 0, 0], axis=1))})
    cases.append({"id": "take_dup", "op": "take", "args": {"data": list(range(12)), "shape": [3, 4], "indices": [0, 0, 0], "axis": 0}, "expected": arr_result(np.take(a, [0, 0, 0], axis=0))})
    cases.append({"id": "take_neg", "op": "take", "args": {"data": list(range(12)), "shape": [3, 4], "indices": [-1], "axis": 0}, "expected": arr_result(np.take(a, [-1], axis=0))})

    # 1D take
    b = np.arange(5, dtype=np.float64)
    cases.append({"id": "take_1d", "op": "take", "args": {"data": list(range(5)), "shape": [5], "indices": [4, 2, 0, 3], "axis": 0}, "expected": arr_result(np.take(b, [4, 2, 0, 3], axis=0))})

    return cases


def gen_boolean_mask():
    """Boolean mask operations."""
    cases = []

    a = np.array([10, 20, 30, 40, 50], dtype=np.float64)
    mask1 = np.array([True, False, True, False, True])
    cases.append({"id": "bmask_1d", "op": "booleanMask", "args": {"data": [10,20,30,40,50], "shape": [5], "mask": [1, 0, 1, 0, 1], "mask_shape": [5]}, "expected": arr_result(a[mask1])})

    b = np.arange(6, dtype=np.float64).reshape(2, 3)
    mask2 = np.array([[True, False, True], [False, True, False]])
    cases.append({"id": "bmask_2d", "op": "booleanMask", "args": {"data": list(range(6)), "shape": [2, 3], "mask": [1,0,1,0,1,0], "mask_shape": [2, 3]}, "expected": arr_result(b[mask2])})

    table = np.arange(20, dtype=np.float64).reshape(4, 5)
    keep = np.array([True, False, True, False])
    columns = [-1, 0, 0]
    cases.append({"id": "bmask_features", "op": "booleanMask", "args": {
        "data": list(range(20)), "shape": [4, 5], "mask": keep.astype(int).tolist(),
        "mask_shape": [4], "columns": columns, "layout": [{"kind": "slice", "index": ":,1::2"}]},
        "expected": arr_result(table[:, 1::2][keep][:, columns])})
    for name, bits, index, view in [
        ("rows", [1, 0, 1, 1], ":,1:4", table[:, 1:4]),
        ("reverse", [0, 1, 0, 1], "::-1,3:0:-2", table[::-1, 3:0:-2]),
        ("labels", [1, 0, 1, 1], ":,-1", table[:, -1]),
        ("empty_rows", [0, 0, 0, 0], ":,:", table),
    ]:
        cases.append({"id": "bmask_" + name, "op": "booleanMask", "args": {
            "data": list(range(20)), "shape": [4, 5], "mask": bits, "mask_shape": [4],
            "layout": [{"kind": "slice", "index": index}]},
            "expected": arr_result(view[np.array(bits, dtype=bool)])})

    # All true
    mask_all = np.ones(5, dtype=bool)
    cases.append({"id": "bmask_all_true", "op": "booleanMask", "args": {"data": [10,20,30,40,50], "shape": [5], "mask": [1,1,1,1,1], "mask_shape": [5]}, "expected": arr_result(a[mask_all])})

    # All false
    mask_none = np.zeros(5, dtype=bool)
    cases.append({"id": "bmask_all_false", "op": "booleanMask", "args": {"data": [10,20,30,40,50], "shape": [5], "mask": [0,0,0,0,0], "mask_shape": [5]}, "expected": arr_result(a[mask_none])})

    return cases


def gen_where():
    """Where (ternary conditional) operations."""
    cases = []

    cond = np.array([True, False, True, False, True])
    x = np.array([1, 2, 3, 4, 5], dtype=np.float64)
    y = np.array([10, 20, 30, 40, 50], dtype=np.float64)
    cases.append({"id": "where_1d", "op": "where", "args": {"cond": [1,0,1,0,1], "cond_shape": [5], "x": [1,2,3,4,5], "x_shape": [5], "y": [10,20,30,40,50], "y_shape": [5]}, "expected": arr_result(np.where(cond, x, y))})

    # Broadcasting where
    cond2 = np.array([[True, False, True], [False, True, False]])
    x2 = np.array([[1, 2, 3], [4, 5, 6]], dtype=np.float64)
    y2 = np.zeros((2, 3))
    cases.append({"id": "where_2d", "op": "where", "args": {"cond": [1,0,1,0,1,0], "cond_shape": [2, 3], "x": [1,2,3,4,5,6], "x_shape": [2, 3], "y": [0,0,0,0,0,0], "y_shape": [2, 3]}, "expected": arr_result(np.where(cond2, x2, y2))})

    # All-true and all-false
    cases.append({"id": "where_all_true", "op": "where", "args": {"cond": [1,1,1], "cond_shape": [3], "x": [1,2,3], "x_shape": [3], "y": [10,20,30], "y_shape": [3]}, "expected": arr_result(np.where(np.ones(3, dtype=bool), np.array([1,2,3], dtype=np.float64), np.array([10,20,30], dtype=np.float64)))})
    cases.append({"id": "where_all_false", "op": "where", "args": {"cond": [0,0,0], "cond_shape": [3], "x": [1,2,3], "x_shape": [3], "y": [10,20,30], "y_shape": [3]}, "expected": arr_result(np.where(np.zeros(3, dtype=bool), np.array([1,2,3], dtype=np.float64), np.array([10,20,30], dtype=np.float64)))})

    # Where with NaN values
    cases.append({"id": "where_nan", "op": "where", "args": {"cond": [1,0,1], "cond_shape": [3], "x": ["NaN",2,3], "x_shape": [3], "y": [10,"NaN",30], "y_shape": [3]}, "expected": arr_result(np.where(np.array([True, False, True]), np.array([np.nan, 2, 3]), np.array([10, np.nan, 30])))})

    return cases


def gen_clip():
    """Clip operations."""
    cases = []

    a = np.array([-3, -1, 0, 1, 3, 5, 10], dtype=np.float64)
    cases.append({"id": "clip_both", "op": "clip", "args": {"data": [-3,-1,0,1,3,5,10], "shape": [7], "min": 0, "max": 5}, "expected": arr_result(np.clip(a, 0, 5))})
    cases.append({"id": "clip_min_only", "op": "clip", "args": {"data": [-3,-1,0,1,3,5,10], "shape": [7], "min": 0}, "expected": arr_result(np.clip(a, 0, None))})
    cases.append({"id": "clip_max_only", "op": "clip", "args": {"data": [-3,-1,0,1,3,5,10], "shape": [7], "max": 5}, "expected": arr_result(np.clip(a, None, 5))})

    # 2D clip
    m = np.arange(12, dtype=np.float64).reshape(3, 4)
    cases.append({"id": "clip_2d", "op": "clip", "args": {"data": list(range(12)), "shape": [3, 4], "min": 2, "max": 9}, "expected": arr_result(np.clip(m, 2, 9))})

    # NaN in clip (NaN passes through)
    nan_arr = np.array([1.0, np.nan, 3.0, np.nan, 5.0])
    cases.append({"id": "clip_nan", "op": "clip", "args": {"data": [1, "NaN", 3, "NaN", 5], "shape": [5], "min": 2, "max": 4}, "expected": arr_result(np.clip(nan_arr, 2, 4))})

    # Clip where all in range (no-op)
    cases.append({"id": "clip_noop", "op": "clip", "args": {"data": [1, 2, 3], "shape": [3], "min": 0, "max": 10}, "expected": arr_result(np.clip(np.array([1.0, 2.0, 3.0]), 0, 10))})

    # Clip with negative bounds
    cases.append({"id": "clip_neg_bounds", "op": "clip", "args": {"data": [-5, -3, 0, 3, 5], "shape": [5], "min": -2, "max": 2}, "expected": arr_result(np.clip(np.array([-5.0, -3.0, 0.0, 3.0, 5.0]), -2, 2))})

    return cases


def gen_astype():
    """Comprehensive dtype casting: full 12×12 source×target matrix.

    Uses small values (0, 1, 2) that survive every conversion without
    overflow, precision loss, or sign ambiguity.  bool sources use (0,1,0).
    """
    cases = []

    dtypes = [
        "bool",
        "int8", "int16", "int32", "int64",
        "uint8", "uint16", "uint32", "uint64",
        "float16", "float32", "float64",
    ]

    for from_dt in dtypes:
        # Safe values: fit in every dtype including int8/uint8/float16/bool
        if from_dt == "bool":
            data = [0, 1, 0]
        else:
            data = [0, 1, 2]

        src = np.array(data, dtype=from_dt)

        for to_dt in dtypes:
            result = src.astype(to_dt)
            cases.append({
                "id": f"astype_{from_dt}_to_{to_dt}",
                "op": "astype",
                "args": {
                    "data": data,
                    "shape": [3],
                    "from_dtype": from_dt,
                    "dtype": to_dt,
                },
                "expected": arr_result(result),
            })

    # Also keep a 2-D case to verify shape is preserved
    d = np.array([[0, 1], [2, 0]], dtype=np.int32)
    cases.append({
        "id": "astype_2d_i32_to_f64",
        "op": "astype",
        "args": {"data": [0, 1, 2, 0], "shape": [2, 2], "from_dtype": "int32", "dtype": "float64"},
        "expected": arr_result(d.astype(np.float64)),
    })

    # Truncating cast: float64 fractional values → int32 (truncation toward zero)
    frac = np.array([1.9, 2.1, -0.9, -1.1], dtype=np.float64)
    cases.append({
        "id": "astype_f64_truncate_to_i32",
        "op": "astype",
        "args": {"data": [1.9, 2.1, -0.9, -1.1], "shape": [4], "dtype": "int32"},
        "expected": arr_result(frac.astype(np.int32)),
    })

    return cases


def gen_tolist():
    """tolist operations."""
    cases = []

    a = np.array([1.0, 2.0, 3.0])
    cases.append({"id": "tolist_1d", "op": "tolist", "args": {"data": [1, 2, 3], "shape": [3]}, "expected": {"nested": a.tolist()}})

    m = np.array([[1, 2, 3], [4, 5, 6]], dtype=np.float64)
    cases.append({"id": "tolist_2d", "op": "tolist", "args": {"data": [1,2,3,4,5,6], "shape": [2, 3]}, "expected": {"nested": m.tolist()}})

    s = np.float64(42)
    cases.append({"id": "tolist_0d", "op": "tolist", "args": {"data": [42], "shape": []}, "expected": {"nested": s.item()}})

    t = np.arange(24, dtype=np.float64).reshape(2, 3, 4)
    cases.append({"id": "tolist_3d", "op": "tolist", "args": {"data": list(range(24)), "shape": [2, 3, 4]}, "expected": {"nested": t.tolist()}})

    # Single element
    cases.append({"id": "tolist_single", "op": "tolist", "args": {"data": [99], "shape": [1]}, "expected": {"nested": [99.0]}})

    # Negative values
    cases.append({"id": "tolist_neg", "op": "tolist", "args": {"data": [-1, -2, -3], "shape": [3]}, "expected": {"nested": [-1.0, -2.0, -3.0]}})

    return cases


def gen_chained_operations():
    """Chained operations that combine multiple features."""
    cases = []

    # arange → reshape → transpose → flatten
    a = np.arange(12, dtype=np.float64).reshape(3, 4).T.flatten()
    cases.append({"id": "chain_arange_reshape_T_flatten", "op": "chain", "args": {"steps": ["arange(12)", "reshape([3,4])", "T", "flatten()"]}, "expected": arr_result(a)})

    # arange → reshape → slice → sum
    b = np.arange(12, dtype=np.float64).reshape(3, 4)[:2, 1:3]
    cases.append({"id": "chain_slice_sum", "op": "chain", "args": {"steps": ["arange(12)", "reshape([3,4])", "getItem('0:2, 1:3')", "sumAll()"]}, "expected": scalar_result(np.sum(b))})

    # create → add → multiply → mean
    x = np.array([1, 2, 3, 4, 5], dtype=np.float64)
    y = np.array([10, 20, 30, 40, 50], dtype=np.float64)
    r = np.mean(np.multiply(np.add(x, y), np.array([2, 2, 2, 2, 2], dtype=np.float64)))
    cases.append({"id": "chain_add_mul_mean", "op": "chain", "args": {"steps": ["array([1,2,3,4,5]) + array([10,20,30,40,50])", "* array([2,2,2,2,2])", "meanAll()"]}, "expected": scalar_result(r)})

    # linspace → sqrt → sum
    l = np.linspace(0, 100, 11)
    s = np.sum(np.sqrt(l))
    cases.append({"id": "chain_linspace_sqrt_sum", "op": "chain", "args": {"steps": ["linspace(0,100,11)", "sqrt()", "sumAll()"]}, "expected": scalar_result(s)})

    # 2D matmul chain
    A = np.array([[1, 2], [3, 4]], dtype=np.float64)
    B = np.array([[5, 6], [7, 8]], dtype=np.float64)
    C = np.matmul(A, B)
    D = np.matmul(C, A)
    cases.append({"id": "chain_matmul_double", "op": "chain", "args": {"steps": ["A=[[1,2],[3,4]]", "B=[[5,6],[7,8]]", "matmul(A,B)", "matmul(result,A)"]}, "expected": arr_result(D)})

    return cases


def gen_broadcasting_edge_cases():
    """Broadcasting edge cases."""
    cases = []

    # (3,1) + (1,4) → (3,4)
    a = np.array([[1], [2], [3]], dtype=np.float64)
    b = np.array([[10, 20, 30, 40]], dtype=np.float64)
    cases.append({"id": "broadcast_3x1_1x4", "op": "add", "args": {"a": [1,2,3], "a_shape": [3, 1], "b": [10,20,30,40], "b_shape": [1, 4]}, "expected": arr_result(a + b)})

    # (2,3,4) + (4,) → (2,3,4)
    c = np.arange(24, dtype=np.float64).reshape(2, 3, 4)
    d = np.array([1, 2, 3, 4], dtype=np.float64)
    cases.append({"id": "broadcast_3d_1d", "op": "add", "args": {"a": list(range(24)), "a_shape": [2, 3, 4], "b": [1,2,3,4], "b_shape": [4]}, "expected": arr_result(c + d)})

    # (2,1,3) + (1,4,1) → (2,4,3)
    e = np.ones((2, 1, 3))
    f = np.ones((1, 4, 1)) * 2
    cases.append({"id": "broadcast_3d_3d", "op": "add", "args": {"a": [1]*6, "a_shape": [2, 1, 3], "b": [2]*4, "b_shape": [1, 4, 1]}, "expected": arr_result(e + f)})

    # scalar (0-d) + 2D
    s = np.float64(100)
    g = np.arange(6, dtype=np.float64).reshape(2, 3)
    cases.append({"id": "broadcast_0d_2d", "op": "add", "args": {"a": [100], "a_shape": [], "b": list(range(6)), "b_shape": [2, 3]}, "expected": arr_result(s + g)})

    return cases


def gen_dtype_promotion():
    """Full 12×12 dtype promotion matrix for all non-complex types (NEP 50).

    Tests np.add(a_dtype, b_dtype) for all 144 combinations of:
      bool, int8, int16, int32, int64, uint8, uint16, uint32, uint64,
      float16, float32, float64.

    The expected *output dtype* is whatever NumPy 2.x produces — ndarx must match.
    """
    cases = []

    dtypes = [
        "bool",
        "int8", "int16", "int32", "int64",
        "uint8", "uint16", "uint32", "uint64",
        "float16", "float32", "float64",
    ]

    for dt_a in dtypes:
        for dt_b in dtypes:
            # Values safe for every dtype: fit in int8/uint8/float16/bool without
            # overflow or precision loss.  bool treats any nonzero as True so
            # use 0/1/0 for bool sources, 1/2/3 for numeric sources.
            if dt_a == "bool":
                data_a = [0, 1, 0]
            else:
                data_a = [1, 2, 3]
            if dt_b == "bool":
                data_b = [1, 0, 1]
            else:
                data_b = [4, 5, 6]

            a = np.array(data_a, dtype=dt_a)
            b = np.array(data_b, dtype=dt_b)
            result = np.add(a, b)
            cases.append({
                "id": f"promo_{dt_a}_x_{dt_b}",
                "op": "add",
                "args": {
                    "a": data_a,
                    "a_shape": [3],
                    "a_dtype": dt_a,
                    "b": data_b,
                    "b_shape": [3],
                    "b_dtype": dt_b,
                },
                "expected": arr_result(result),
            })

    return cases


def gen_weak_scalars():
    """NEP 50 weak scalar promotion: typed-array op scalar.

    In NumPy 2 / NEP 50, a Python *integer* operand is 'weak' and does not
    force dtype promotion beyond the array's dtype.  A Python *float* with a
    fractional part forces promotion to float64.

    ndarx maps this via isIntegerLike(): if f64_scalar == trunc(f64_scalar)
    the scalar is treated as a weak integer; otherwise as a weak float.
    """
    cases = []

    # Integer-like scalar (5) with integer array → stays same dtype
    for dt in ["int8", "int16", "int32", "int64", "uint8", "uint16"]:
        a = np.array([1, 2, 3], dtype=dt)
        result = a + np.array(5, dtype=dt)   # same-dtype add mirrors addScalar(arr, 5)
        np_result = a + 5                    # Python int → weak int in NumPy 2
        cases.append({
            "id": f"weak_int_{dt}_plus5",
            "op": "addScalar",
            "args": {"a": [1, 2, 3], "a_shape": [3], "a_dtype": dt, "scalar": 5},
            "expected": arr_result(np_result),
        })

    # Non-integer-like scalar (0.5) with integer array → promotes to float64
    for dt in ["int8", "int32", "uint8"]:
        a = np.array([1, 2, 3], dtype=dt)
        np_result = a + 0.5   # Python float → weak float → float64
        cases.append({
            "id": f"weak_float_{dt}_plus0.5",
            "op": "addScalar",
            "args": {"a": [1, 2, 3], "a_shape": [3], "a_dtype": dt, "scalar": 0.5},
            "expected": arr_result(np_result),
        })

    # Float array + integer-like scalar → stays float dtype
    for dt in ["float32", "float64"]:
        a = np.array([1.0, 2.0, 3.0], dtype=dt)
        np_result = a + 5    # Python int + float array → stays float
        cases.append({
            "id": f"weak_int_scalar_{dt}_plus5",
            "op": "addScalar",
            "args": {"a": [1.0, 2.0, 3.0], "a_shape": [3], "a_dtype": dt, "scalar": 5},
            "expected": arr_result(np_result),
        })

    return cases


def gen_ufunc_nan_inf():
    """Comprehensive NaN and Infinity handling for every ufunc category.

    Covers:
    - All 5 unary ufuncs with NaN, +Inf, -Inf inputs
    - All 6 comparison ufuncs with NaN (NaN comparisons have defined IEEE results)
    - Binary ufunc edge cases: Inf-Inf=NaN, 0*Inf=NaN
    - Reductions with NaN: sum/mean/min produce NaN; nansum/nanmean skip NaN
    - All-NaN array in nan-aware reductions
    """
    cases = []

    unary_ops = [
        ("negative", np.negative),
        ("abs", np.abs),
        ("sqrt", np.sqrt),
        ("exp", np.exp),
        ("log", np.log),
    ]

    # Each unary op with NaN, +Inf, -Inf
    for op, np_fn in unary_ops:
        for label, val_str, val in [
            ("nan", "NaN", np.nan),
            ("pos_inf", "Inf", np.inf),
            ("neg_inf", "-Inf", -np.inf),
        ]:
            cases.append({
                "id": f"{op}_{label}",
                "op": op,
                "args": {"a": [val_str], "a_shape": [1]},
                "expected": arr_result(np_fn(np.array([val]))),
            })

    # Comparison ufuncs: NaN comparisons (IEEE 754: all comparisons with NaN → False except !=)
    cmp_ops = {
        "equal":        np.equal,
        "notEqual":     np.not_equal,
        "less":         np.less,
        "lessEqual":    np.less_equal,
        "greater":      np.greater,
        "greaterEqual": np.greater_equal,
    }
    nan_arr = np.array([np.nan, 1.0, np.nan, np.nan])
    val_arr = np.array([1.0,   1.0, np.nan, 2.0])
    for op, np_fn in cmp_ops.items():
        result = np_fn(nan_arr, val_arr).astype(np.float64)
        cases.append({
            "id": f"cmp_{op}_with_nan",
            "op": op,
            "args": {
                "a": ["NaN", 1.0, "NaN", "NaN"],
                "a_shape": [4],
                "b": [1.0,   1.0, "NaN", 2.0],
                "b_shape": [4],
            },
            "expected": arr_result(result),
        })

    # Binary special cases
    special_binary = [
        ("inf_minus_inf", "subtract",
            np.array([np.inf]),  "Inf",
            np.array([np.inf]),  "Inf"),
        ("neg_inf_plus_inf", "add",
            np.array([-np.inf]), "-Inf",
            np.array([np.inf]),  "Inf"),
        ("zero_mul_inf", "multiply",
            np.array([0.0]),     0.0,
            np.array([np.inf]),  "Inf"),
        ("inf_div_inf", "divide",
            np.array([np.inf]),  "Inf",
            np.array([np.inf]),  "Inf"),
        ("nan_plus_one", "add",
            np.array([np.nan]),  "NaN",
            np.array([1.0]),     1.0),
        ("one_div_zero", "divide",
            np.array([1.0]),     1.0,
            np.array([0.0]),     0.0),
    ]
    for case_id, op, a_np, a_js, b_np, b_js in special_binary:
        result = {
            "add": np.add, "subtract": np.subtract,
            "multiply": np.multiply, "divide": np.divide,
        }[op](a_np, b_np)
        cases.append({
            "id": case_id,
            "op": op,
            "args": {
                "a": [a_js], "a_shape": [1],
                "b": [b_js], "b_shape": [1],
            },
            "expected": arr_result(result),
        })

    # NaN in standard reductions → NaN propagates
    nan_data_js = ["NaN", 1.0, 2.0, "NaN", 3.0]
    nan_data_np = np.array([np.nan, 1.0, 2.0, np.nan, 3.0])
    for op_id, op_name, np_fn in [
        ("sum_nan_propagates",  "sumAll",  np.sum),
        ("mean_nan_propagates", "meanAll", np.mean),
        ("min_nan_propagates",  "minAll",  np.min),
        ("max_nan_propagates",  "maxAll",  np.max),
    ]:
        cases.append({
            "id": op_id,
            "op": op_name,
            "args": {"a": nan_data_js, "a_shape": [5]},
            "expected": scalar_result(np_fn(nan_data_np)),
        })

    # nan-aware reductions with mixed NaN
    for op_id, op_name, np_fn in [
        ("nansum_mixed",  "nansumAll",  np.nansum),
        ("nanmean_mixed", "nanmeanAll", np.nanmean),
        ("nanmin_mixed",  "nanminAll",  np.nanmin),
        ("nanmax_mixed",  "nanmaxAll",  np.nanmax),
    ]:
        cases.append({
            "id": op_id,
            "op": op_name,
            "args": {"a": nan_data_js, "a_shape": [5]},
            "expected": scalar_result(np_fn(nan_data_np)),
        })

    # All-NaN array in nan-aware reductions
    all_nan_js = ["NaN", "NaN", "NaN"]
    all_nan_np = np.array([np.nan, np.nan, np.nan])
    cases.append({"id": "nansum_all_nan",  "op": "nansumAll",  "args": {"a": all_nan_js, "a_shape": [3]}, "expected": scalar_result(np.nansum(all_nan_np))})
    cases.append({"id": "nanmean_all_nan", "op": "nanmeanAll", "args": {"a": all_nan_js, "a_shape": [3]}, "expected": scalar_result(np.nanmean(all_nan_np))})

    # Inf in reductions
    inf_data_js = ["Inf", 1.0, "-Inf", 2.0]
    inf_data_np = np.array([np.inf, 1.0, -np.inf, 2.0])
    cases.append({"id": "sum_with_inf",  "op": "sumAll",  "args": {"a": inf_data_js, "a_shape": [4]}, "expected": scalar_result(np.sum(inf_data_np))})
    cases.append({"id": "min_with_inf",  "op": "minAll",  "args": {"a": inf_data_js, "a_shape": [4]}, "expected": scalar_result(np.min(inf_data_np))})
    cases.append({"id": "max_with_inf",  "op": "maxAll",  "args": {"a": inf_data_js, "a_shape": [4]}, "expected": scalar_result(np.max(inf_data_np))})

    return cases


def gen_all_dtypes_creation():
    """Creation functions (zeros, ones, full) across all 12 supported dtypes.

    Verifies that the correct dtype is returned and values are correct for
    every dtype ndarx supports (excluding complex which is read-only).
    """
    cases = []

    dtypes = [
        "bool",
        "int8", "int16", "int32", "int64",
        "uint8", "uint16", "uint32", "uint64",
        "float16", "float32", "float64",
    ]

    for dt in dtypes:
        fill = 1 if dt == "bool" else 1.0

        cases.append({
            "id": f"zeros_1d_{dt}",
            "op": "zeros",
            "args": {"shape": [4], "dtype": dt},
            "expected": arr_result(np.zeros(4, dtype=dt)),
        })
        cases.append({
            "id": f"ones_1d_{dt}",
            "op": "ones",
            "args": {"shape": [4], "dtype": dt},
            "expected": arr_result(np.ones(4, dtype=dt)),
        })
        cases.append({
            "id": f"full_1d_{dt}",
            "op": "full",
            "args": {"shape": [4], "fill": fill, "dtype": dt},
            "expected": arr_result(np.full(4, fill, dtype=dt)),
        })

    return cases


def gen_large_array():
    """Operations on larger arrays to test numerical stability."""
    cases = []

    # Large linspace sum
    a = np.linspace(0, 1000, 1001)
    cases.append({"id": "large_linspace_sum", "op": "sumAll", "args": {"a_linspace": {"start": 0, "stop": 1000, "num": 1001}}, "expected": scalar_result(np.sum(a))})

    # Large arange mean
    b = np.arange(1000, dtype=np.float64)
    cases.append({"id": "large_arange_mean", "op": "meanAll", "args": {"a_arange": {"stop": 1000}}, "expected": scalar_result(np.mean(b))})

    # Large dot product
    c = np.ones(100)
    cases.append({"id": "large_dot_ones", "op": "dot", "args": {"a": [1]*100, "a_shape": [100], "b": [1]*100, "b_shape": [100]}, "expected": arr_result(np.dot(c, c))})

    # Large matmul
    M = np.ones((10, 10))
    cases.append({"id": "large_matmul_ones", "op": "matmul", "args": {"a": [1]*100, "a_shape": [10, 10], "b": [1]*100, "b_shape": [10, 10]}, "expected": arr_result(np.matmul(M, M))})

    return cases


def gen_special_values():
    """Special float values: NaN, Inf, -Inf, very small, very large."""
    cases = []

    # Infinity arithmetic
    a = np.array([np.inf, -np.inf, np.inf, 0, 1], dtype=np.float64)
    b = np.array([1, 1, -np.inf, np.inf, np.inf], dtype=np.float64)
    cases.append({"id": "add_inf", "op": "add", "args": {"a": ["Inf", "-Inf", "Inf", 0, 1], "a_shape": [5], "b": [1, 1, "-Inf", "Inf", "Inf"], "b_shape": [5]}, "expected": arr_result(a + b)})
    cases.append({"id": "mul_inf", "op": "multiply", "args": {"a": ["Inf", "-Inf", "Inf", 0, 1], "a_shape": [5], "b": [1, 1, "-Inf", "Inf", "Inf"], "b_shape": [5]}, "expected": arr_result(a * b)})
    cases.append({"id": "div_inf", "op": "divide", "args": {"a": ["Inf", 1, 0, "Inf"], "a_shape": [4], "b": ["Inf", "Inf", "Inf", 1], "b_shape": [4]}, "expected": arr_result(np.divide(np.array([np.inf, 1, 0, np.inf]), np.array([np.inf, np.inf, np.inf, 1])))})

    # Exp/log edge cases
    cases.append({"id": "exp_special", "op": "exp", "args": {"a": [0, 1, "-Inf", "Inf"], "a_shape": [4]}, "expected": arr_result(np.exp(np.array([0, 1, -np.inf, np.inf])))})
    cases.append({"id": "sqrt_inf", "op": "sqrt", "args": {"a": ["Inf", 0], "a_shape": [2]}, "expected": arr_result(np.sqrt(np.array([np.inf, 0.0])))})

    # Very small/large values
    tiny = np.finfo(np.float64).tiny
    huge = np.finfo(np.float64).max
    cases.append({"id": "mul_tiny", "op": "multiply", "args": {"a": [tiny, tiny], "a_shape": [2], "b": [tiny, 1/tiny], "b_shape": [2]}, "expected": arr_result(np.array([tiny, tiny]) * np.array([tiny, 1/tiny]))})

    return cases


def gen_empty_arrays():
    """Operations on zero-size arrays."""
    cases = []

    e = np.zeros((0,), dtype=np.float64)
    cases.append({"id": "empty_sum", "op": "sumAll", "args": {"a": [], "a_shape": [0]}, "expected": scalar_result(np.sum(e))})
    cases.append({"id": "empty_prod", "op": "prodAll", "args": {"a": [], "a_shape": [0]}, "expected": scalar_result(np.prod(e))})

    # Empty add
    a = np.zeros((0, 3))
    b = np.zeros((0, 3))
    cases.append({"id": "empty_add", "op": "add", "args": {"a": [], "a_shape": [0, 3], "b": [], "b_shape": [0, 3]}, "expected": arr_result(a + b)})

    # Empty multiply
    cases.append({"id": "empty_mul", "op": "multiply", "args": {"a": [], "a_shape": [0], "b": [], "b_shape": [0]}, "expected": arr_result(np.multiply(e, e))})

    # Empty flatten
    cases.append({"id": "empty_flatten", "op": "flatten", "args": {"data": [], "shape": [0, 3]}, "expected": arr_result(a.flatten())})

    # Empty negative
    cases.append({"id": "empty_negative", "op": "negative", "args": {"a": [], "a_shape": [0]}, "expected": arr_result(np.negative(e))})

    return cases


def gen_reduction_keepdims_3d():
    """keepdims=True on 3-D arrays across all axes, including nan-aware variants.

    Verifies that keepdims preserves the correct shape ([2,3,4] reduced on
    axis 0 → [1,3,4], axis 1 → [2,1,4], axis 2 → [2,3,1]) and that
    nan-aware reductions respect keepdims the same way.
    """
    cases = []

    # Base 3-D array: arange(24) reshaped to [2, 3, 4]
    t = np.arange(24, dtype=np.float64).reshape(2, 3, 4)
    data = list(range(24))
    shape = [2, 3, 4]

    ops = [
        ("sumAxis", np.sum),
        ("meanAxis", np.mean),
        ("minAxis", np.min),
        ("maxAxis", np.max),
        ("prodAxis", np.prod),
    ]

    for axis in [0, 1, 2, -1]:
        for op_name, np_fn in ops:
            result = np_fn(t, axis=axis, keepdims=True)
            cases.append({
                "id": f"kd3d_{op_name}_ax{axis}",
                "op": op_name,
                "args": {"a": data, "a_shape": shape, "axis": axis, "keepdims": True},
                "expected": arr_result(result),
            })

    # NaN-aware reductions with keepdims on a 3-D array that contains NaN
    nan_data_np = t.copy()
    nan_data_np[0, 0, 0] = np.nan
    nan_data_np[1, 2, 3] = np.nan
    nan_vals = [float("nan") if np.isnan(v) else v for v in nan_data_np.flatten()]
    nan_json = ["NaN" if (isinstance(v, float) and math.isnan(v)) else v for v in nan_vals]

    nan_ops = [
        ("nansumAxis", np.nansum),
        ("nanmeanAxis", np.nanmean),
        ("nanminAxis", np.nanmin),
        ("nanmaxAxis", np.nanmax),
    ]

    for axis in [0, 1]:
        for op_name, np_fn in nan_ops:
            result = np_fn(nan_data_np, axis=axis, keepdims=True)
            cases.append({
                "id": f"kd3d_{op_name}_ax{axis}",
                "op": op_name,
                "args": {"a": nan_json, "a_shape": shape, "axis": axis, "keepdims": True},
                "expected": arr_result(result),
            })

    return cases


def gen_composition_stats():
    cases = []
    with warnings.catch_warnings(), np.errstate(all="ignore"):
        warnings.simplefilter("ignore", RuntimeWarning)
        for name, function in [("variance",np.var),("std",np.std)]:
            for label, base, layout, view in composition_inputs():
                for ddof in [0,1]:
                    args = {"a":to_list(base),"a_shape":list(base.shape),"a_layout":layout,"ddof":ddof}
                    cases.append({"id":f"p2_stats_{name}_{label}_all_d{ddof}","op":f"{name}All",
                        "args":args,"expected":scalar_result(function(view,ddof=ddof))})
                    for axis in [0,-1]:
                        cases.append({"id":f"p2_stats_{name}_{label}_axis{axis}_d{ddof}","op":f"{name}Axis",
                            "args":{**args,"axis":axis,"keepdims":True},
                            "expected":arr_result(function(view,axis=axis,keepdims=True,ddof=ddof))})
            for label, base, layout in [
                ("singleton",np.array([42.]),None),
                ("constant",np.full((2,3),3.),"transpose"),
                ("nonfinite",np.array([[np.nan,np.inf],[1.,-np.inf]]),"transpose"),
                ("high_offset",1e12+np.array([[0.1,0.2],[0.3,0.4],[0.5,0.6]]),"transpose"),
            ]:
                view = base.T if layout else base
                args = {"a":to_list(base),"a_shape":list(base.shape),"ddof":1}
                if layout:
                    args["a_layout"] = layout
                cases.append({"id":f"p2_stats_{name}_{label}","op":f"{name}All","args":args,
                    "expected":scalar_result(function(view,ddof=1))})
            single = np.array([[2.,3.,4.]])
            cases.append({"id":f"p2_stats_{name}_singleton_axis","op":f"{name}Axis",
                "args":{"a":to_list(single),"a_shape":[1,3],"axis":0,"ddof":1,"keepdims":True},
                "expected":arr_result(function(single,axis=0,ddof=1,keepdims=True))})
    return cases


def gen_alpha_workflow():
    """Exact operations used by the supported alpha examples and join contract."""
    cases = gen_composition_stats()

    samples = np.array([
        [120.0, 10.0, 0.20],
        [135.0, 12.0, 0.25],
        [150.0, 15.0, 0.30],
        [165.0, 17.0, 0.35],
    ], dtype=np.float64)
    nested_args = {
        "nested": samples.tolist(),
        "dtype": "float64",
    }
    cases.append({
        "id": "alpha_nested_array_2d",
        "op": "arrayNested",
        "args": nested_args,
        "expected": arr_result(samples),
    })
    cases.append({
        "id": "alpha_variance_all",
        "op": "varianceAll",
        "args": nested_args,
        "expected": scalar_result(np.var(samples)),
    })
    cases.append({
        "id": "alpha_std_all",
        "op": "stdAll",
        "args": nested_args,
        "expected": scalar_result(np.std(samples)),
    })
    for axis in [0, 1]:
        cases.append({
            "id": f"alpha_variance_axis{axis}",
            "op": "varianceAxis",
            "args": {"nested": samples.tolist(), "axis": axis},
            "expected": arr_result(np.var(samples, axis=axis)),
        })
        cases.append({
            "id": f"alpha_std_axis{axis}",
            "op": "stdAxis",
            "args": {"nested": samples.tolist(), "axis": axis},
            "expected": arr_result(np.std(samples, axis=axis)),
        })

    left = np.array([[1.0, 2.0], [3.0, 4.0]], dtype=np.float64)
    right = np.array([[5.0, 6.0], [7.0, 8.0]], dtype=np.float64)
    pair_args = {"left": left.tolist(), "right": right.tolist()}
    cases.extend([
        {
            "id": "alpha_copy_transposed",
            "op": "copyTransposed",
            "args": {"nested": left.tolist()},
            "expected": arr_result(left.T.copy()),
        },
        {
            "id": "alpha_concatenate_axis0",
            "op": "concatenateAxis0",
            "args": pair_args,
            "expected": arr_result(np.concatenate([left, right], axis=0)),
        },
        {
            "id": "alpha_stack_axis0",
            "op": "stackAxis0",
            "args": pair_args,
            "expected": arr_result(np.stack([left, right], axis=0)),
        },
        {
            "id": "alpha_stack_axis1",
            "op": "stackAxis1",
            "args": pair_args,
            "expected": arr_result(np.stack([left, right], axis=1)),
        },
        {
            "id": "alpha_vstack",
            "op": "vstack",
            "args": pair_args,
            "expected": arr_result(np.vstack([left, right])),
        },
        {
            "id": "alpha_hstack",
            "op": "hstack",
            "args": pair_args,
            "expected": arr_result(np.hstack([left, right])),
        },
    ])

    def join_input(array, layout=None):
        value = {"data": array.flatten().tolist(), "shape": list(array.shape)}
        if layout is not None:
            value["layout"] = layout
        return value

    first = np.array([1.0, 2.0], dtype=np.float64)
    second = np.array([3.0, 4.0], dtype=np.float64)
    third = np.array([5.0, 6.0], dtype=np.float64)
    cube = np.arange(4.0).reshape(1, 2, 2)
    scalar_one = np.array(1.0)
    scalar_two = np.array(2.0)
    transposed = left.T
    cases.extend([
        {
            "id": "alpha_concatenate_nary_negative_axis",
            "op": "concatenateJoin",
            "args": {"arrays": [join_input(first), join_input(second), join_input(third)], "axis": -1},
            "expected": arr_result(np.concatenate([first, second, third], axis=-1)),
        },
        {
            "id": "alpha_concatenate_rank3_negative_axis",
            "op": "concatenateJoin",
            "args": {"arrays": [join_input(cube), join_input(cube), join_input(cube)], "axis": -3},
            "expected": arr_result(np.concatenate([cube, cube, cube], axis=-3)),
        },
        {
            "id": "alpha_concatenate_transposed_nary",
            "op": "concatenateJoin",
            "args": {"arrays": [join_input(left, "transpose"), join_input(right, "transpose"), join_input(left, "transpose")], "axis": 1},
            "expected": arr_result(np.concatenate([transposed, right.T, transposed], axis=1)),
        },
        {
            "id": "alpha_stack_nary_negative_axis",
            "op": "stackJoin",
            "args": {"arrays": [join_input(first), join_input(second), join_input(third)], "axis": -1},
            "expected": arr_result(np.stack([first, second, third], axis=-1)),
        },
        {
            "id": "alpha_stack_transposed_nary",
            "op": "stackJoin",
            "args": {"arrays": [join_input(left, "transpose"), join_input(right, "transpose"), join_input(left, "transpose")], "axis": 1},
            "expected": arr_result(np.stack([transposed, right.T, transposed], axis=1)),
        },
        {
            "id": "alpha_vstack_nary_vectors",
            "op": "vstackJoin",
            "args": {"arrays": [join_input(first), join_input(second), join_input(third)]},
            "expected": arr_result(np.vstack([first, second, third])),
        },
        {
            "id": "alpha_vstack_scalars",
            "op": "vstackJoin",
            "args": {"arrays": [join_input(scalar_one), join_input(scalar_two)]},
            "expected": arr_result(np.vstack([scalar_one, scalar_two])),
        },
        {
            "id": "alpha_hstack_nary_vectors",
            "op": "hstackJoin",
            "args": {"arrays": [join_input(first), join_input(second), join_input(third)]},
            "expected": arr_result(np.hstack([first, second, third])),
        },
        {
            "id": "alpha_hstack_scalars",
            "op": "hstackJoin",
            "args": {"arrays": [join_input(scalar_one), join_input(scalar_two)]},
            "expected": arr_result(np.hstack([scalar_one, scalar_two])),
        },
        {
            "id": "alpha_hstack_transposed",
            "op": "hstackJoin",
            "args": {"arrays": [join_input(left, "transpose"), join_input(right, "transpose")]},
            "expected": arr_result(np.hstack([transposed, right.T])),
        },
    ])

    return cases


def gen_materialization():
    """Create real views on both sides of the oracle boundary."""
    cases = []
    for dtype in ("float32", "float64"):
        x = np.arange(12, dtype=dtype).reshape(3, 4)
        views = [
            ("transpose", "transpose", x.T),
            ("offset", [{"kind": "slice", "index": "1:,:"}], x[1:, :]),
            ("step", [{"kind": "slice", "index": ":,::2"}], x[:, ::2]),
            ("reverse", [{"kind": "slice", "index": "::2,::-1"}], x[::2, ::-1]),
            ("broadcast", [{"kind": "slice", "index": "1:2,:"}, {"kind": "broadcast", "shape": [3, 4]}],
             np.broadcast_to(x[1:2], (3, 4))),
            ("empty", [{"kind": "slice", "index": "1:1,::2"}], x[1:1, ::2]),
        ]
        for name, layout, view in views:
            for op, result in (("copy", view.copy()), ("flatten", view.flatten()),
                               ("ascontiguousarray", np.ascontiguousarray(view))):
                cases.append({"id": f"view_{op}_{dtype}_{name}", "op": "materialize",
                              "args": {"a": to_list(x), "a_shape": list(x.shape), "dtype": dtype,
                                       "layout": layout, "method": op},
                              "expected": arr_result(result)})
    return cases


def gen_float32_interchange():
    """Implemented owned ingress/view cells, selected through existing API records."""
    matrix = np.arange(1, 7, dtype=np.float32).reshape(2, 3)
    specs = [
        ("import_specials", "Import", np.array([0., -0., np.inf, -np.inf, np.nan, np.nextafter(np.float32(0), np.float32(1))], dtype=np.float32), {}, None),
        ("import_scalar", "Import", np.array(-0., dtype=np.float32), {}, None),
        ("import_empty", "Import", np.empty((0, 3), dtype=np.float32), {}, None),
        ("copy_transpose", "Copy", matrix, {}, matrix.T.copy()),
        ("transpose", "Transpose", matrix, {}, matrix.T),
        ("reshape_rank3", "Reshape", np.arange(24, dtype=np.float32), {"shape": [2, 3, -1]}, np.arange(24, dtype=np.float32).reshape(2, 3, 4)),
        ("flatten_transpose", "Flatten", matrix, {}, matrix.T.flatten()),
        ("slice_reverse", "GetItem", matrix, {"index": "::-1,::-1"}, matrix[::-1, ::-1]),
        ("slice_offset", "GetItem", matrix, {"index": "1:,:"}, matrix[1:, :]),
        ("broadcast", "Broadcast", matrix[0], {"shape": [2, 3]}, np.broadcast_to(matrix[0], (2, 3))),
        ("ascontiguous_transpose", "Ascontiguous", matrix, {}, np.ascontiguousarray(matrix.T)),
        ("tolist", "Tolist", matrix, {}, None),
    ]
    return [{"id": f"float32_{name}", "op": f"float32{op}",
             "args": {"a": to_list(source), "a_shape": list(source.shape), **extra},
             "expected": {"nested": source.tolist()} if op == "Tolist" else arr_result(source if expected is None else expected)}
            for name, op, source, extra, expected in specs]


def float32_binary(operation, left, right):
    """Keep tiny Float32 fixtures reproducible across CPU and BLAS dispatch."""
    observed = getattr(np, operation)(left, right)
    if operation == "power":
        # Round weak operands first. Evaluate one power with guard digits
        # before the final Float32 rounding, independent of vector powf.
        stable = np.float_power(np.float32(left), np.float32(right)).astype(np.float32)
        np.testing.assert_array_max_ulp(observed, stable, maxulp=1)
    elif operation == "matmul":
        # The fixture matrices are 2-D. Round each product and addition
        # separately in Float32, in increasing contraction-index order.
        stable = np.zeros((left.shape[0], right.shape[1]), dtype=np.float32)
        for k in range(left.shape[1]):
            stable += left[:, k:k + 1] * right[k, :]
    else:
        return observed

    # Exercise the actual NumPy operation on every host before serializing.
    np.testing.assert_allclose(observed, stable, rtol=1e-5, atol=1e-6, strict=True)
    zeros = (observed == 0) | (stable == 0)
    np.testing.assert_array_equal(observed[zeros].view(np.uint32), stable[zeros].view(np.uint32))
    return stable


def gen_float32_kernel_reference():
    """Future kernel semantics only: not selected as implemented runtime evidence."""
    cases = []
    samples = {
        "finite": [-3, 1, 2, 7], "cancellation": [16777216, 1, -16777216],
        "bad_scale": [1e8, 1.00001, 1.00002], "overflow": [np.finfo(np.float32).max] * 2,
        "subnormal": [np.nextafter(np.float32(0), np.float32(1)), 0., -0.],
        "nonfinite": [np.nan, np.inf, -np.inf, -0.],
    }
    def record(name, operation, source, expected, **args):
        cases.append({"id": f"p5_ref_{name}", "op": operation,
                      "args": {"a": to_list(source), "a_shape": list(source.shape), **args},
                      "expected": arr_result(np.asarray(expected)),
                      "comparison": {"rtol": 1e-5, "atol": 1e-6}})
    for name, values in samples.items():
        source = np.array(values, dtype=np.float32)
        for operation in ["sum", "mean", "min", "max", "prod", "nansum", "nanmean", "nanmin", "nanmax"]:
            record(f"{operation}_{name}", operation, source, getattr(np, operation)(source))
        for operation, function in [("variance", np.var), ("std", np.std)]:
            for ddof in [0, 1]:
                record(f"{operation}_{name}_ddof{ddof}", operation, source, function(source, ddof=ddof), ddof=ddof)
    source = np.array([[-3., 1., 8.], [7., 2., -4.]], dtype=np.float32)
    for operation in ["add", "subtract", "multiply", "divide", "power"]:
        right = np.array([1., 2., 3.], dtype=np.float32)
        record(f"{operation}_trailing", operation, source, float32_binary(operation, source, right), b=to_list(right), b_shape=[3])
        record(f"{operation}_weak_scalar", operation, source, float32_binary(operation, source, 1.1), scalar=1.1)
    for operation in ["negative", "absolute", "sqrt", "exp", "log"]:
        record(operation, "abs" if operation == "absolute" else operation, source, getattr(np, operation)(source))
        zero = np.array([-0., 0.], dtype=np.float32)
        record(f"{operation}_signed_zero", "abs" if operation == "absolute" else operation, zero, getattr(np, operation)(zero))
    for operation in ["add", "subtract", "multiply", "divide", "power"]:
        record(f"{operation}_weak_overflow", operation, source, float32_binary(operation, source, 1e40), scalar=1e40)
    for operation in ["multiply", "divide"]:
        record(f"{operation}_weak_underflow", operation, source, float32_binary(operation, source, 1e-50), scalar=1e-50)
    for operation, function in [("variance", np.var), ("std", np.std), ("mean", np.mean)]:
        record(f"{operation}_axis_keepdims", operation, source, function(source, axis=0, keepdims=True), axis=0, keepdims=True)
    record("matmul_transpose", "matmul", source, float32_binary("matmul", source.T, source), a_layout="transpose", b=to_list(source), b_shape=[2, 3])
    record("matmul_rectangular", "matmul", source, float32_binary("matmul", source, source.T), b=to_list(source.T.copy()), b_shape=[3, 2])
    return {"schema_version": 1, "numpy_version": np.__version__,
            "evidence_class": "planned Float32 kernel expectations, NOT runtime parity or supported cells",
            "total_cases": len(cases), "cases": cases}


def gen_float32_kernels():
    """Promote frozen expectations to actual supported-root execution cases."""
    cases = []
    scalar_operations = {"sum", "mean", "min", "max", "prod", "nansum", "nanmean", "nanmin", "nanmax", "variance", "std"}
    for reference in gen_float32_kernel_reference()["cases"]:
        expected = reference["expected"]
        if reference["op"] in scalar_operations and "axis" not in reference["args"]:
            expected = {"scalar": True, "value": expected["values"][0]}
        cases.append({"id": reference["id"].replace("p5_ref_", "float32_kernel_"),
                      "op": "float32Kernel", "args": {**reference["args"], "kernel": reference["op"]},
                      "expected": expected,
                      "comparison": {**reference["comparison"], "signedZeroExact": True, "nanEqual": True}})
        # Two identical finite maxima have a finite mean and no spread.
        # Preserve NumPy's overflowing answer and the raw reference corpus.
        if reference["op"] in {"mean", "nanmean", "variance", "std"} and "_overflow" in reference["id"]:
            a = reference["args"]["a"]
            assert a == [float(np.finfo(np.float32).max)] * 2 and expected["value"] == "Inf"
            cases[-1]["numpyExpected"] = expected
            cases[-1]["expected"] = {"scalar": True, "value": a[0] if reference["op"] in {"mean", "nanmean"} else 0.0}
    source = np.array([[1., 3., 7.], [2., 8., 4.], [4., 5., 10.], [8., 11., 12.]], dtype=np.float32)
    def extra(name, kernel, origin, expected, **args):
        cases.append({"id": f"float32_kernel_{name}", "op": "float32Kernel",
                      "args": {"a": to_list(origin), "a_shape": list(origin.shape), "kernel": kernel, **args},
                      "expected": arr_result(expected) if isinstance(expected, np.ndarray) else {"scalar": True, "value": to_list(np.asarray(expected))[0]},
                      "comparison": {"rtol": 1e-5, "atol": 1e-6, "signedZeroExact": True, "nanEqual": True}})
    for operation in ["add", "subtract", "multiply", "divide", "power"]:
        extra(f"{operation}_scalar_left", operation, source, float32_binary(operation, 1.1, source), scalar=1.1, scalar_left=True)
    for operation in ["sum", "mean", "min", "max", "prod", "nansum", "nanmean", "nanmin", "nanmax"]:
        for axis in [0, 1]:
            extra(f"{operation}_axis{axis}", operation, source, getattr(np, operation)(source, axis=axis, keepdims=True), axis=axis, keepdims=True)
        extra(f"{operation}_reverse", operation, source, getattr(np, operation)(source[::-1, ::-1]), index="::-1,::-1")
    for operation, function in [("variance", np.var), ("std", np.std)]:
        for ddof in [0, 1]:
            extra(f"{operation}_transpose_ddof{ddof}", operation, source, function(source.T, axis=1, ddof=ddof, keepdims=True), a_layout="transpose", axis=1, ddof=ddof, keepdims=True)
            extra(f"{operation}_reverse_ddof{ddof}", operation, source, function(source[::-1, ::-1], ddof=ddof), index="::-1,::-1", ddof=ddof)
    normalized = (source - source.mean(axis=0)) / source.std(axis=0)
    extra("pipeline", "pipeline", source, float32_binary("matmul", normalized.T, normalized))
    # Independent bounded f32 substream; the 336-case alpha corpus and its
    # existing per-API substreams are deliberately unchanged.
    rng = np.random.Generator(np.random.PCG64(71009))
    operations = ["add", "subtract", "multiply", "divide", "power", "negative", "abs", "sqrt", "exp", "log",
                  "sum", "mean", "min", "max", "prod", "nansum", "nanmean", "nanmin", "nanmax", "variance", "std", "matmul"]
    for operation in operations:
        for draw in range(4):
            origin = rng.uniform(-2, 3, size=(draw + 2, draw + 3)).astype(np.float32)
            if operation in {"power", "sqrt", "log"}: origin = np.abs(origin) + np.float32(.5)
            args = {"a_layout": "transpose"} if draw == 1 else {"index": "::-1,::-1"} if draw == 2 and operation != "matmul" else {}
            left = origin.T if draw == 1 else origin[::-1, ::-1] if "index" in args else origin
            function = np.var if operation == "variance" else np.abs if operation == "abs" else getattr(np, operation)
            if operation in {"add", "subtract", "multiply", "divide", "power", "matmul"}:
                if operation == "matmul":
                    right = rng.uniform(-2, 3, size=(left.shape[-1], 4)).astype(np.float32)
                else:
                    right = rng.uniform(.5, 2, size=(left.shape[-1],)).astype(np.float32)
                expected = float32_binary(operation, left, right)
                args.update(b=to_list(right), b_shape=list(right.shape))
            elif operation in scalar_operations:
                if draw == 0:
                    expected = function(left)
                else:
                    axis = draw % 2
                    options = {"axis": axis, "keepdims": True}
                    if operation in {"variance", "std"}: options["ddof"] = draw % 2
                    expected = function(left, **options)
                    args.update(**options)
            else:
                expected = function(left)
            extra(f"seed71009_{operation}_{draw}", operation, origin, expected, **args)
    for count in [7, 8, 9, 127, 128, 129, 1024]:
        origin = rng.uniform(-20, 20, size=count).astype(np.float32)
        for operation, function in [("sum", np.sum), ("variance", np.var)]:
            extra(f"{operation}_pairwise_{count}", operation, origin, function(origin))
    cancellation = np.array([[16777216., 1., -16777216.] * 43, [1., 2., 3.] * 43], dtype=np.float32)
    for operation, function in [("sum", np.sum), ("mean", np.mean), ("variance", np.var), ("std", np.std)]:
        extra(f"{operation}_transpose_fast_axis", operation, cancellation,
              function(cancellation.T, axis=0, keepdims=True), a_layout="transpose", axis=0, keepdims=True)
    return cases


def reduction_recipe(dtype, size, origin, step, columns=False):
    # Compute in binary64 before the typed-array conversion, as in JavaScript.
    x = (origin + (np.arange(size, dtype=np.float64) % 7) * step).astype(dtype)
    delta = x.astype(np.float64) - float(x[0])
    center = math.fsum(delta) / size
    case = dict(dtype=dtype, size=size, origin=origin, step=step,
                total=float(x.sum()), mean=float(x.mean()), variance=float(x.var()),
                std=float(x.std()), sample=float(x.var(ddof=1)),
                centeredMean=float(x.dtype.type(float(x[0]) + center)),
                centeredVariance=math.fsum((delta - center) ** 2) / size)
    if columns:
        slow = np.repeat(x[:, None], 8, axis=1)
        case.update(columnMean=float(slow.mean(axis=0)[0]),
                    columnVariance=float(slow.var(axis=0)[0]))
    return case


def gen_reduction_recipes():
    """Compact NumPy and centered references for typed-array size boundaries."""
    cases = [reduction_recipe("float64", 100000, 1e16, 0, True),
             reduction_recipe("float32", 10000, 1e8, 0, True),
             reduction_recipe("float32", 100000, 1e8, 0),
             reduction_recipe("float32", 100000, 1e6, .125, True)]
    cases.extend(reduction_recipe("float32", n, 1e6, .125) for n in (8191, 8192, 8193, 10103))
    cases.extend(reduction_recipe("float64", n, 1e12, 1, n == 100000)
                 for n in (65535, 65536, 65537, 99999, 100000, 100001, 1000000))
    cases.extend(reduction_recipe("float64", n, 1e9, .001) for n in (100000, 1000000))
    return {"numpy": np.__version__, "cases": cases}


def main():
    ensure_numpy_version()

    all_cases = []

    generators = [
        ("constants", gen_constants),
        ("creation", gen_creation),
        ("reshape", gen_reshape),
        ("transpose", gen_transpose),
        ("flatten", gen_flatten),
        ("binary_ufuncs", gen_binary_ufuncs),
        ("scalar_ufuncs", gen_scalar_ufuncs),
        ("unary_ufuncs", gen_unary_ufuncs),
        ("comparison_ufuncs", gen_comparison_ufuncs),
        ("reductions", gen_reductions),
        ("nan_reductions", gen_nan_reductions),
        ("dot", gen_dot),
        ("matmul", gen_matmul),
        ("lstsq", gen_lstsq),
        ("solve", gen_solve),
        ("median", lambda: gen_order_stats("median")),
        ("percentile", lambda: gen_order_stats("percentile")),
        ("nanmedian", lambda: gen_order_stats("nanmedian")),
        ("nanpercentile", lambda: gen_order_stats("nanpercentile")),
        ("corrcoef", gen_corrcoef),
        ("qr", gen_qr),
        ("svd", gen_svd),
        ("fft", lambda: gen_fourier("fft")),
        ("irfft", gen_irfft),
        ("rfft", lambda: gen_fourier("rfft")),
        ("ifft", lambda: gen_fourier("ifft")),
        ("cov", gen_cov),
        ("cholesky", gen_cholesky),
        ("indexing", gen_indexing),
        ("take", gen_take),
        ("boolean_mask", gen_boolean_mask),
        ("where", gen_where),
        ("clip", gen_clip),
        ("astype", gen_astype),
        ("tolist", gen_tolist),
        ("chained", gen_chained_operations),
        ("broadcasting", gen_broadcasting_edge_cases),
        ("dtype_promotion", gen_dtype_promotion),
        ("weak_scalars", gen_weak_scalars),
        ("ufunc_nan_inf", gen_ufunc_nan_inf),
        ("all_dtypes_creation", gen_all_dtypes_creation),
        ("large_array", gen_large_array),
        ("special_values", gen_special_values),
        ("empty_arrays", gen_empty_arrays),
        ("reduction_keepdims_3d", gen_reduction_keepdims_3d),
        ("alpha_workflow", gen_alpha_workflow),
        ("alpha_workflow", gen_materialization),
        ("alpha_workflow", gen_float32_interchange),
        ("alpha_workflow", gen_float32_kernels),
    ]

    for group_name, gen_fn in generators:
        cases = gen_fn()
        for c in cases:
            c["group"] = group_name
        all_cases.extend(cases)
        print(f"  {group_name}: {len(cases)} cases")

    output = {
        "numpy_version": np.__version__,
        "total_cases": len(all_cases),
        "cases": all_cases,
    }

    randomized_output = generate_randomized_alpha(MANIFEST_FILE)
    float32_reference = gen_float32_kernel_reference()
    recipes = gen_reduction_recipes()
    write_json_atomic(OUTPUT_FILE, output)
    write_json_atomic(RANDOMIZED_OUTPUT_FILE, randomized_output)
    write_json_atomic(FLOAT32_REFERENCE_FILE, float32_reference)
    write_json_atomic(OUTPUT_FILE.with_name("reduction-recipes.json"), recipes)

    print(f"\nTotal: {len(all_cases)} cross-validation cases")
    print(f"Written to {OUTPUT_FILE}")
    print(f"Randomized alpha: {randomized_output['total_cases']} cases")
    print(f"Written to {RANDOMIZED_OUTPUT_FILE}")
    print(f"Float32 planned kernel reference: {float32_reference['total_cases']} cases; {FLOAT32_REFERENCE_FILE}")
    print(f"Large reduction recipes: {len(recipes['cases'])} cases in reduction-recipes.json")


if __name__ == "__main__":
    main()
