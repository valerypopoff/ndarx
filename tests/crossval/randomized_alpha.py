"""Deterministic, manifest-bounded randomized alpha fixtures.

This module is imported by generate_crossval.py. It deliberately emits the
same closed group/op/args/expected vocabulary consumed by the reviewed stable
alpha runner; the additional fields are provenance and comparison policy.
"""

from __future__ import annotations

import json
import math
import re
from pathlib import Path
from typing import Any

import numpy as np


FixtureSpec = tuple[str, str, str, dict[str, Any], dict[str, Any]]


def _encoded_number(value: Any) -> float | str:
    number = float(value)
    if math.isnan(number):
        return "NaN"
    if math.isinf(number):
        return "Inf" if number > 0 else "-Inf"
    if number == 0 and math.copysign(1.0, number) < 0:
        return "-0"
    return number


def _values(value: Any) -> list[float | str]:
    array = np.asarray(value)
    return [_encoded_number(item) for item in array.flatten(order="C")]


def _array_result(value: Any) -> dict[str, Any]:
    array = np.asarray(value)
    return {
        "shape": list(array.shape),
        "dtype": str(array.dtype),
        "values": _values(array),
    }


def _scalar_result(value: Any) -> dict[str, Any]:
    return {"scalar": True, "value": _encoded_number(value)}


def _nested_result(value: Any) -> dict[str, Any]:
    array = np.asarray(value)
    nested = array.tolist()
    if array.ndim == 0:
        nested = _encoded_number(array.item())
    return {"nested": nested}


def _finite_array(
    rng: np.random.Generator,
    shape: list[int],
    *,
    low: int = -8,
    high: int = 9,
    fractional: bool = True,
) -> np.ndarray:
    size = math.prod(shape) if shape else 1
    values = rng.integers(low, high, size=size).astype(np.float64)
    if fractional and size:
        values += rng.choice(np.array([0.0, 0.25, 0.5, 0.75]), size=size)
    return values.reshape(shape)


def _slug(value: str) -> str:
    separated = re.sub(r"([a-z0-9])([A-Z])", r"\1-\2", value)
    return re.sub(r"[^a-z0-9]+", "-", separated.lower()).strip("-")


def _comparison(api: str, expected: dict[str, Any]) -> dict[str, Any]:
    dtype = expected.get("dtype", "float64")
    if api in {"argmin", "argmax"} or "nested" in expected:
        rtol, atol = 0.0, 0.0
    elif dtype == "float32":
        rtol, atol = 1e-5, 1e-6
    elif dtype in {"float64", "float16"} or expected.get("scalar"):
        rtol, atol = 1e-7, 1e-14
    else:
        rtol, atol = 0.0, 0.0
    return {
        "rtol": rtol,
        "atol": atol,
        "signedZeroExact": True,
        "nanEqual": True,
    }


def _creation(api: str, rng: np.random.Generator, count: int) -> list[FixtureSpec]:
    specs: list[FixtureSpec] = []
    if api == "array":
        cases = [
            ("shape", []),
            ("finite", [1]),
            ("finite", [4]),
            ("shape", [2, 3]),
            ("shape", [2, 2, 3]),
            ("empty", [0]),
        ]
        for scenario, shape in cases:
            source = _finite_array(rng, shape)
            specs.append((scenario, "creation", "array", {
                "data": _values(source), "shape": shape,
            }, _array_result(source)))
    elif api in {"zeros", "ones"}:
        shapes = [[], [0], [3], [2, 3], [2, 2, 2], [1, 4]]
        if api == "ones":
            shapes[4] = [2, 2]
        dtypes = ["float64", "float64", "bool", "int32", "float32", "float64"]
        for index, (shape, dtype) in enumerate(zip(shapes, dtypes, strict=True)):
            constructor = np.zeros if api == "zeros" else np.ones
            result = constructor(shape, dtype=dtype)
            scenario = "empty" if index == 1 else "dtype" if index in {2, 3, 4} else "shape"
            specs.append((scenario, "creation", api, {
                "shape": shape, "dtype": dtype,
            }, _array_result(result)))
    elif api == "full":
        cases = [
            ("shape", [], 3.5, "float64"),
            ("empty", [0], 2.0, "float64"),
            ("dtype", [4], 1, "bool"),
            ("dtype", [2, 3], -4, "int32"),
            ("dtype", [2, 2], 1.25, "float32"),
            ("finite", [1, 3], -2.75, "float64"),
        ]
        for scenario, shape, fill, dtype in cases:
            specs.append((scenario, "creation", "full", {
                "shape": shape, "fill": fill, "dtype": dtype,
            }, _array_result(np.full(shape, fill, dtype=dtype))))
    elif api == "arange":
        cases = [
            ("range", 0, 7, 1, None),
            ("finite", -4, 5, 2, None),
            ("range", 0, 2.5, 0.5, None),
            ("range", 6, -3, -2, None),
            ("dtype", 0, 9, 2, "int32"),
            ("dtype", 1, 10, 3, "uint32"),
        ]
        for scenario, start, stop, step, dtype in cases:
            args: dict[str, Any] = {"start": start, "stop": stop, "step": step}
            if dtype is not None:
                args["dtype"] = dtype
            result = np.arange(start, stop, step, dtype=dtype or np.float64)
            specs.append((scenario, "creation", "arange", args, _array_result(result)))
    elif api == "linspace":
        for index in range(count):
            start = float(rng.integers(-8, 2)) + 0.25
            stop = start + float(rng.integers(1, 10))
            num = [1, 2, 3, 5, 7, 9][index]
            scenario = "range" if index < 2 else "shape" if index < 5 else "finite"
            specs.append((scenario, "creation", "linspace", {
                "start": start, "stop": stop, "num": num,
            }, _array_result(np.linspace(start, stop, num))))
    if len(specs) != count:
        raise ValueError(f"{api}: generated {len(specs)} construction cases, expected {count}")
    return specs


def _shape_layout(api: str, rng: np.random.Generator, count: int) -> list[FixtureSpec]:
    specs: list[FixtureSpec] = []
    if api == "NdArray.copy":
        shapes = [(1, 1), (2, 2), (2, 3), (3, 2), (1, 4), (4, 1), (3, 3), (2, 4), (4, 2)]
        for index, shape in enumerate(shapes):
            source = _finite_array(rng, list(shape))
            specs.append(("transpose" if index % 2 == 0 else "finite", "alpha_workflow", "copyTransposed", {
                "nested": source.tolist(),
            }, _array_result(source.T.copy())))
    elif api == "NdArray.reshape":
        shapes = [
            ([1], []), ([], [1]), ([6], [2, 3]), ([2, 3], [3, 2]),
            ([2, 2, 3], [3, 4]), ([0], [0, 2]), ([4], [4]),
            ([3, 4], [2, 6]), ([3, 4], [2, 2, 3]),
        ]
        for index, (shape, target) in enumerate(shapes):
            source = _finite_array(rng, shape)
            scenario = "identity" if shape == target else "shape"
            specs.append((scenario, "reshape", "reshape", {
                "data": _values(source), "shape": shape, "new_shape": target,
            }, _array_result(source.reshape(target))))
    elif api == "NdArray.transpose":
        shapes = [[], [1], [4], [2, 3], [3, 2], [2, 2, 3], [1, 3, 2], [2, 1, 4], [2, 2]]
        for index, shape in enumerate(shapes):
            source = _finite_array(rng, shape)
            double = index in {2, 7}
            op = "transpose_double" if double else "transpose"
            expected = source.T.T if double else source.T
            specs.append(("identity" if double else "transpose", "transpose", op, {
                "data": _values(source), "shape": shape,
            }, _array_result(expected)))
    elif api == "NdArray.flatten":
        shapes = [[], [1], [5], [2, 3], [3, 2], [2, 2, 2], [1, 4], [2, 4], [4, 2]]
        for index, shape in enumerate(shapes):
            source = _finite_array(rng, shape)
            transposed = len(shape) >= 2 and index % 2 == 1
            op = "flatten_transposed" if transposed else "flatten"
            expected = source.T.flatten() if transposed else source.flatten()
            specs.append(("transpose" if transposed else "identity", "flatten", op, {
                "data": _values(source), "shape": shape,
            }, _array_result(expected)))
    if len(specs) != count:
        raise ValueError(f"{api}: generated {len(specs)} shape/layout cases, expected {count}")
    return specs


def _indexing(api: str, rng: np.random.Generator, count: int) -> list[FixtureSpec]:
    specs: list[FixtureSpec] = []
    if api == "NdArray.getItem":
        cases = [
            ([7], "2", "scalar", lambda source: source[2]),
            ([7], "-1", "negative-index", lambda source: source[-1]),
            ([7], "1:6:2", "slice", lambda source: source[1:6:2]),
            ([7], "::-1", "reverse", lambda source: source[::-1]),
            ([3, 4], "1", "scalar", lambda source: source[1]),
            ([3, 4], "1, 2", "scalar", lambda source: source[1, 2]),
            ([3, 4], ":, 1:3", "slice", lambda source: source[:, 1:3]),
            ([3, 4], "..., -1", "negative-index", lambda source: source[..., -1]),
            ([2, 3, 4], "0, :, 1:4:2", "slice", lambda source: source[0, :, 1:4:2]),
            ([2, 3, 4], "..., 0", "scalar", lambda source: source[..., 0]),
        ]
        for shape, index, scenario, selector in cases:
            source = _finite_array(rng, shape)
            specs.append((scenario, "indexing", "getItem", {
                "data": _values(source), "shape": shape, "index": index,
            }, _array_result(selector(source))))
    elif api == "take":
        cases = [
            ([6], [5, 1, 3], 0, "slice"), ([6], [-1, 0], 0, "negative-index"),
            ([6], [2, 2, 2], 0, "duplicate-index"),
            ([3, 4], [2, 0], 0, "slice"), ([3, 4], [3, 1], 1, "slice"),
            ([3, 4], [-1], 1, "negative-index"),
            ([2, 3, 4], [1, 0], 0, "slice"), ([2, 3, 4], [2, 0], 1, "slice"),
            ([2, 3, 4], [3, 1, 1], 2, "duplicate-index"),
            ([1, 4], [0, 0], 0, "duplicate-index"),
        ]
        for shape, indices, axis, scenario in cases:
            source = _finite_array(rng, shape)
            specs.append((scenario, "take", "take", {
                "data": _values(source), "shape": shape, "indices": indices, "axis": axis,
            }, _array_result(np.take(source, indices, axis=axis))))
    elif api == "NdArray.booleanMask":
        shapes = [[1], [5], [6], [2, 3], [3, 2], [2, 4], [4, 2], [3, 3], [1, 5], [5, 1]]
        for index, shape in enumerate(shapes):
            source = _finite_array(rng, shape)
            size = source.size
            if index == 0:
                mask = np.ones(size, dtype=bool)
            elif index == 1:
                mask = np.zeros(size, dtype=bool)
            else:
                mask = rng.integers(0, 2, size=size).astype(bool)
            mask = mask.reshape(shape)
            specs.append(("mask", "boolean_mask", "booleanMask", {
                "data": _values(source), "shape": shape,
                "mask": [int(value) for value in mask.flatten()], "mask_shape": shape,
            }, _array_result(source[mask])))
    if len(specs) != count:
        raise ValueError(f"{api}: generated {len(specs)} indexing cases, expected {count}")
    return specs


def _binary_inputs(
    api: str,
    rng: np.random.Generator,
    draw: int,
) -> tuple[str, np.ndarray, np.ndarray]:
    if draw == 2:
        left = _finite_array(rng, [3])
        right = _finite_array(rng, [2, 3])
        scenario = "broadcast"
    elif draw == 3:
        left = _finite_array(rng, [3, 1])
        right = _finite_array(rng, [1, 4])
        scenario = "broadcast"
    elif draw == 4:
        left = _finite_array(rng, [])
        right = _finite_array(rng, [2, 3])
        scenario = "scalar"
    elif draw == 6:
        left = _finite_array(rng, [2, 1, 3])
        right = _finite_array(rng, [1, 4, 1])
        scenario = "broadcast"
    else:
        shape = [4] if draw % 2 == 0 else [2, 3]
        left = _finite_array(rng, shape)
        right = _finite_array(rng, shape)
        scenario = "finite"
    if api == "divide":
        right = np.where(np.abs(right) < 0.125, 1.25, right)
    elif api == "power":
        left = np.abs(left) + 0.5
        right = rng.integers(0, 4, size=right.size).astype(np.float64).reshape(right.shape)
    return scenario, left, right


def _elementwise(api: str, rng: np.random.Generator, count: int) -> list[FixtureSpec]:
    binary = {"add", "subtract", "multiply", "divide", "power"}
    unary = {"negative", "abs", "sqrt", "exp", "log"}
    comparisons = {"equal", "notEqual", "less", "lessEqual", "greater", "greaterEqual"}
    specs: list[FixtureSpec] = []
    if api in binary:
        np_fn = getattr(np, api)
        for draw in range(count):
            scenario, left, right = _binary_inputs(api, rng, draw)
            specs.append((scenario, "binary_ufuncs", api, {
                "a": _values(left), "a_shape": list(left.shape),
                "b": _values(right), "b_shape": list(right.shape),
            }, _array_result(np_fn(left, right))))
    elif api in unary:
        shapes = [[], [1], [5], [2, 3], [3], [1, 4], [2, 2]]
        np_fn = {"abs": np.abs}.get(api, getattr(np, api))
        for draw, shape in enumerate(shapes):
            source = _finite_array(rng, shape, low=-4, high=5)
            scenario = "scalar" if not shape else "finite"
            if api == "sqrt":
                source = np.abs(source)
                if draw == count - 1:
                    source = source.copy()
                    source.flat[0] = -1.0
                    scenario = "special"
            elif api == "log":
                source = np.abs(source) + 0.25
                if draw == count - 1:
                    source = source.copy()
                    source.flat[0] = 0.0
                    scenario = "special"
            elif api == "exp":
                source = np.clip(source, -3.0, 3.0)
            elif draw == count - 1:
                source = source.copy()
                source.flat[0] = -0.0
                scenario = "special"
            with np.errstate(all="ignore"):
                expected = np_fn(source)
            specs.append((scenario, "unary_ufuncs", api, {
                "a": _values(source), "a_shape": list(source.shape),
            }, _array_result(expected)))
    elif api == "where":
        for ms, xs, ys in [([], [], []), ([6], [6], []), ([3, 1], [1, 4], []),
                           ([2, 1, 3], [3], [2, 1, 1]), ([0, 2], [2], []),
                           ([1], [4], [4]), ([7], [], [7])]:
            mask = rng.integers(0, 2, size=ms)
            x = _finite_array(rng, xs)
            y = _finite_array(rng, ys)
            if ms == [7]:
                y[:4] = [-np.inf, -0.0, np.inf, np.nan]
            specs.append(("special" if ms == [7] else "finite", "where", api, {
                "cond": _values(mask), "cond_shape": ms, "x": _values(x), "x_shape": xs,
                "y": _values(y), "y_shape": ys,
            }, _array_result(np.where(mask.astype(bool), x, y))))
    elif api == "clip":
        for shape, lo, hi in [
            ([], -1.5, 1.5), ([5], None, -0.0), ([2, 3], 0.0, None),
            ([2, 1, 3], 1.0, -1.0), ([1], 0.5, 0.5), ([0, 2], -1.0, 2.0),
            ([7], -2.0, 2.0),
        ]:
            source = _finite_array(rng, shape, low=-4, high=5)
            scenario = "scalar" if not shape else "finite"
            if shape == [7]:
                source[:4] = [-np.inf, -0.0, np.inf, np.nan]
                scenario = "special"
            specs.append((scenario, "clip", api, {
                "data": _values(source), "shape": shape, "min": lo, "max": hi,
            }, _array_result(np.clip(source, lo, hi))))
    elif api in comparisons:
        np_name = {
            "notEqual": "not_equal", "lessEqual": "less_equal",
            "greaterEqual": "greater_equal",
        }.get(api, api)
        np_fn = getattr(np, np_name)
        for draw in range(count):
            if draw == 2:
                left = _finite_array(rng, [3])
                right = _finite_array(rng, [2, 3])
                scenario = "broadcast"
            elif draw == 3:
                left = _finite_array(rng, [3, 1])
                right = _finite_array(rng, [1, 4])
                scenario = "broadcast"
            elif draw == 4:
                left = _finite_array(rng, [])
                right = _finite_array(rng, [2, 3])
                scenario = "scalar"
            else:
                shape = [5] if draw % 2 == 0 else [2, 3]
                left = _finite_array(rng, shape)
                right = _finite_array(rng, shape)
                scenario = "finite"
            if draw == count - 1 and api in {"equal", "notEqual", "less"}:
                left = left.copy()
                left.flat[0] = np.nan
                scenario = "special"
            specs.append((scenario, "comparison_ufuncs", api, {
                "a": _values(left), "a_shape": list(left.shape),
                "b": _values(right), "b_shape": list(right.shape),
            }, _array_result(np_fn(left, right))))
    if len(specs) != count:
        raise ValueError(f"{api}: generated {len(specs)} elementwise cases, expected {count}")
    return specs


def _reduction_view(source: np.ndarray, draw: int) -> tuple[np.ndarray, list[dict[str, Any]]]:
    if draw % 5 == 1:
        return source.T, [{"kind": "transpose"}]
    if draw % 5 == 2:
        return source[::-1, :], [{"kind": "slice", "index": "::-1,:"}]
    if draw % 5 == 3:
        return source[1:, :], [{"kind": "slice", "index": "1:,:"}]
    if draw % 5 == 4:
        return np.broadcast_to(source[:1, :], source.shape), [
            {"kind": "slice", "index": ":1,:"},
            {"kind": "broadcast", "shape": list(source.shape)},
        ]
    return source, []


def _reduction(api: str, rng: np.random.Generator, count: int) -> list[FixtureSpec]:
    specs: list[FixtureSpec] = []
    if api in {"median", "percentile", "nanmedian", "nanpercentile"}:
        for draw in range(count):
            source = _finite_array(rng, [2 + draw % 3, 5])
            opts = {} if draw < 2 else {"axis": draw % 2, "keepdims": draw >= 4}
            if api.startswith("nan"):
                source.flat[::3] = np.nan
            if api.endswith("percentile"):
                opts["q"] = 27.5 if draw % 2 == 0 else [99, 0, 25, 50, 100]
            value = getattr(np, api)(source, **opts)
            args = {"a": _values(source), "a_shape": list(source.shape), **opts}
            expected = _scalar_result(value) if np.isscalar(value) else _array_result(value)
            specs.append(("all" if draw < 2 else "axis", api, api, args, expected))
        return specs
    if api in {"variance", "std"}:
        np_fn = np.var if api == "variance" else np.std
        for draw in range(count):
            source = _finite_array(rng, [2 + draw % 2, 3])
            view, layout = _reduction_view(source, draw)
            ddof = draw % 2
            args: dict[str, Any] = {
                "a": _values(source), "a_shape": list(source.shape),
                **({"a_layout": layout} if layout else {}), "ddof": ddof,
            }
            if draw % 3 == 0:
                op = f"{api}All"
                expected = _scalar_result(np_fn(view, ddof=ddof))
                scenario = "all"
            else:
                axis = draw % 2
                keepdims = draw % 2 == 0
                op = f"{api}Axis"
                expected = _array_result(np_fn(view, axis=axis, ddof=ddof, keepdims=keepdims))
                args.update(axis=axis, keepdims=keepdims)
                scenario = "axis"
            specs.append((scenario, "alpha_workflow", op, args, expected))
        return specs

    all_op = f"{api}All"
    axis_op = f"{api}Axis"
    np_fn = getattr(np, api)
    nan_api = api.startswith("nan")
    for draw in range(count):
        if api in {"argmin", "argmax"}:
            source = _finite_array(rng, [2, 3], fractional=False)
            source += np.arange(source.size).reshape(source.shape) * 0.01
            view, layout = _reduction_view(source, draw)
            specs.append(("all", "reductions", all_op, {
                "a": _values(source), "a_shape": list(source.shape),
                **({"a_layout": layout} if layout else {}),
            }, _scalar_result(np_fn(view))))
            continue
        if api == "prod" and draw == count - 1:
            source = np.array([], dtype=np.float64)
            specs.append(("empty", "empty_arrays", all_op, {
                "a": [], "a_shape": [0],
            }, _scalar_result(np.prod(source))))
            continue
        source = _finite_array(rng, [2, 3], low=-3, high=5)
        if nan_api:
            source = source.copy()
            source.flat[draw % source.size] = np.nan
        view, layout = _reduction_view(source, draw)
        if draw in {0, 3}:
            with np.errstate(all="ignore"):
                expected = _scalar_result(np_fn(view))
            scenario = "nan" if nan_api else "all"
            specs.append((scenario, "nan_reductions" if nan_api else "reductions", all_op, {
                "a": _values(source), "a_shape": list(source.shape),
                **({"a_layout": layout} if layout else {}),
            }, expected))
        else:
            axis = draw % 2
            keepdims = draw == 2
            kwargs = {"axis": axis}
            if keepdims:
                kwargs["keepdims"] = True
            with np.errstate(all="ignore"):
                expected = _array_result(np_fn(view, **kwargs))
            scenario = "nan" if nan_api else "keepdims" if keepdims else "axis"
            args = {
                "a": _values(source), "a_shape": list(source.shape), "axis": axis,
                **({"a_layout": layout} if layout else {}),
            }
            if keepdims:
                args["keepdims"] = True
            specs.append((scenario, "nan_reductions" if nan_api else "reductions", axis_op, args, expected))
    if len(specs) != count:
        raise ValueError(f"{api}: generated {len(specs)} reduction cases, expected {count}")
    return specs


def _joining(api: str, rng: np.random.Generator, count: int) -> list[FixtureSpec]:
    specs: list[FixtureSpec] = []
    shapes = [((1, 2), (2, 2)), ((2, 3), (1, 3)), ((2, 2), (2, 2)), ((3, 1), (1, 1))]
    for draw, (left_shape, right_shape) in enumerate(shapes):
        if api in {"stack", "hstack"}:
            right_shape = left_shape
        if api == "vstack":
            right_shape = (1 + draw % 2, left_shape[1])
        left = _finite_array(rng, list(left_shape))
        right = _finite_array(rng, list(right_shape))
        args = {"left": left.tolist(), "right": right.tolist()}
        if api == "concatenate":
            op, expected, scenario = "concatenateAxis0", np.concatenate([left, right], axis=0), "axis-0"
        elif api == "stack":
            axis = draw % 2
            op = "stackAxis0" if axis == 0 else "stackAxis1"
            expected, scenario = np.stack([left, right], axis=axis), f"axis-{axis}"
        elif api == "vstack":
            op, expected, scenario = "vstack", np.vstack([left, right]), "shape"
        else:
            op, expected, scenario = "hstack", np.hstack([left, right]), "shape"
        specs.append((scenario, "alpha_workflow", op, args, _array_result(expected)))
    if len(specs) != count:
        raise ValueError(f"{api}: generated {len(specs)} joining cases, expected {count}")
    return specs


def _linalg(api: str, rng: np.random.Generator, count: int) -> list[FixtureSpec]:
    if api in ("svd", "qr"):
        cases = []
        for rows, cols in [(1, 1), (1, 7), (5, 1), (2, 4), (3, 3), (4, 6), (9, 4), (31, 5)]:
            a = _finite_array(rng, [rows, cols])
            args = {"a": _values(a), "a_shape": [rows, cols]}
            result = (np.linalg.svd(a, full_matrices=False)[1] if api == "svd"
                      else np.abs(np.linalg.qr(a, mode="reduced")[1]))
            cases.append(("feature-matrix", api, api, args, _array_result(result)))
        return cases
    if api == "irfft":
        cases = []
        for n in [1, 2, 3, 4, 5, 7, 8, 16]:
            shape = [n // 2 + 1]
            real, imag = _finite_array(rng, shape), _finite_array(rng, shape)
            args = {"a": _values(real), "a_shape": shape, "imag": _values(imag), "n": n}
            z = np.fft.irfft(real + 1j * imag, n=n)
            cases.append(("complex-vector", api, api, args, _array_result(z)))
        return cases
    if api in ("fft", "ifft", "rfft"):
        cases = []
        for j, n in enumerate([1, 2, 3, 4, 5, 7, 8, 16]):
            a = _finite_array(rng, [n])
            args = {"a": _values(a), "a_shape": [n]}
            if api != "rfft" and j % 2:
                imag = _finite_array(rng, [n])
                args["imag"] = _values(imag)
                a = a + 1j * imag
            z = getattr(np.fft, api)(a)
            cases.append(("complex-vector" if "imag" in args else "real-vector", api, api,
                          args, _array_result(np.stack([z.real, z.imag]))))
        return cases
    if api in ("cov", "cholesky", "corrcoef"):
        cases = []
        for rows, cols in [(2, 1), (2, 3), (4, 2), (3, 4), (5, 3), (7, 5), (6, 6), (13, 2)]:
            a = _finite_array(rng, [rows, cols], low=-3, high=4)
            if api == "corrcoef":
                scenario = "feature-matrix"
                with np.errstate(invalid="ignore"):
                    result = np.atleast_2d(np.corrcoef(a, rowvar=False))
            elif api == "cov":
                scenario = "feature-matrix"
                result = np.atleast_2d(np.cov(a, rowvar=False, ddof=1))
            else:
                scenario = "positive-definite"
                a = a.T @ a + np.eye(cols)
                result = np.linalg.cholesky(a)
            args = {"a": _values(a), "a_shape": list(a.shape)}
            cases.append((scenario, api, api, args, _array_result(result)))
        return cases
    if api == "solve":
        configs = [
            ([1, 1], [1], "matrix-vector"), ([2, 2], [2], "matrix-vector"),
            ([3, 3], [3], "matrix-vector"), ([6, 6], [6], "matrix-vector"),
            ([1, 1], [1, 3], "matrix-matrix"), ([2, 2], [2, 1], "matrix-matrix"),
            ([3, 3], [3, 2], "matrix-matrix"), ([5, 5], [5, 3], "matrix-matrix"),
        ]
    elif api == "lstsq":
        configs = [
            ([6, 2], [6], "matrix-vector"), ([2, 4], [2], "matrix-vector"),
            ([4, 3], [4], "matrix-vector"), ([3, 3], [3], "matrix-vector"),
            ([5, 2], [5, 2], "matrix-matrix"), ([2, 3], [2, 2], "matrix-matrix"),
            ([3, 1], [3, 3], "matrix-matrix"), ([4, 3], [4, 2], "matrix-matrix"),
        ]
    elif api == "dot":
        configs = [
            ([], [3], "scalar-vector"), ([3], [3], "vector-vector"),
            ([4], [4], "vector-vector"), ([2, 3], [3], "matrix-vector"),
            ([3, 2], [2], "matrix-vector"), ([2], [2, 3], "vector-matrix"),
            ([2, 3], [3, 2], "matrix-matrix"), ([3, 2], [2, 4], "matrix-matrix"),
        ]
    else:
        configs = [
            ([3], [3], "vector-vector"), ([2, 3], [3], "matrix-vector"),
            ([3, 2], [2], "matrix-vector"), ([2], [2, 3], "vector-matrix"),
            ([2, 3], [3, 2], "matrix-matrix"), ([3, 2], [2, 4], "matrix-matrix"),
            ([1, 2, 3], [1, 3, 4], "batched"), ([3, 1, 2], [3, 2, 3], "batched"),
        ]
    specs: list[FixtureSpec] = []
    np_fn = np.dot if api == "dot" else np.matmul
    if api == "solve":
        np_fn = np.linalg.solve
    matrix_draw = 0
    for left_shape, right_shape, scenario in configs:
        left = _finite_array(rng, left_shape, low=-3, high=4)
        right = _finite_array(rng, right_shape, low=-3, high=4)
        if api == "solve":
            left += np.eye(left_shape[0]) * (4 * left_shape[0])
        args = {
            "a": _values(left), "a_shape": left_shape,
            "b": _values(right), "b_shape": right_shape,
        }
        if api == "matmul" and scenario == "matrix-matrix":
            # Keep the seed/draw/shape budget, but prove actual operand views.
            if matrix_draw == 0:
                base = left.T.copy()
                args.update({"a": _values(base), "a_shape": list(base.shape), "a_layout": "transpose"})
                left = base.T
            else:
                base = right.T.copy()
                args.update({"b": _values(base), "b_shape": list(base.shape), "b_layout": "transpose"})
                right = base.T
            matrix_draw += 1
        result = np.linalg.lstsq(left, right, rcond=None)[0] if api == "lstsq" else np_fn(left, right)
        specs.append((scenario, api, api, args, _array_result(result)))
    if len(specs) != count:
        raise ValueError(f"{api}: generated {len(specs)} linear-algebra cases, expected {count}")
    return specs


def _conversion(api: str, rng: np.random.Generator, count: int) -> list[FixtureSpec]:
    specs: list[FixtureSpec] = []
    if api == "NdArray.astype":
        pairs = [
            ("bool", "int32", [0, 1, 1, 0], [4]),
            ("int32", "float64", [-3, 0, 4, 8], [2, 2]),
            ("uint32", "float32", [0, 1, 2, 3], [4]),
            ("float64", "int32", [1.0, -2.0, 3.0], [3]),
            ("int32", "float64", [5], []),
            ("bool", "int32", [1, 0, 1, 0, 0, 1], [2, 3]),
        ]
        for source_dtype, target_dtype, data, shape in pairs:
            source = np.array(data, dtype=source_dtype).reshape(shape)
            specs.append(("dtype", "astype", "astype", {
                "data": data, "shape": shape, "from_dtype": source_dtype, "dtype": target_dtype,
            }, _array_result(source.astype(target_dtype))))
    else:
        shapes = [[], [1], [5], [2, 3], [2, 2, 2], [0]]
        for draw, shape in enumerate(shapes):
            source = _finite_array(rng, shape)
            scenario = "nested" if len(shape) >= 2 else "shape"
            specs.append((scenario, "tolist", "tolist", {
                "data": _values(source), "shape": shape,
            }, _nested_result(source)))
    if len(specs) != count:
        raise ValueError(f"{api}: generated {len(specs)} conversion cases, expected {count}")
    return specs


def _generate_for_api(
    family_id: str,
    api: str,
    rng: np.random.Generator,
    count: int,
) -> list[FixtureSpec]:
    if family_id == "construction":
        return _creation(api, rng, count)
    if family_id == "shape-layout":
        return _shape_layout(api, rng, count)
    if family_id == "indexing":
        return _indexing(api, rng, count)
    if family_id == "elementwise":
        return _elementwise(api, rng, count)
    if family_id == "reductions":
        return _reduction(api, rng, count)
    if family_id == "joining":
        return _joining(api, rng, count)
    if family_id == "linear-algebra":
        return _linalg(api, rng, count)
    if family_id == "conversion":
        return _conversion(api, rng, count)
    raise ValueError(f"No randomized generator for family {family_id!r}")


def generate_randomized_alpha(manifest_path: Path) -> dict[str, Any]:
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    reference = manifest["randomizedReference"]
    cases: list[dict[str, Any]] = []

    for family in reference["families"]:
        family_id = family["id"]
        for api_index, api in enumerate(family["operations"]):
            seed_sequence = np.random.SeedSequence([family["seed"], api_index])
            rng = np.random.Generator(np.random.PCG64(seed_sequence))
            specs = _generate_for_api(family_id, api, rng, family["casesPerApi"])
            for draw, (scenario, group, op, args, expected) in enumerate(specs):
                if scenario not in family["scenarios"]:
                    raise ValueError(
                        f"{api}: scenario {scenario!r} is absent from family {family_id!r}"
                    )
                cases.append({
                    "id": f"rnd-v1-{_slug(api)}-{_slug(scenario)}-{draw:02d}",
                    "api": api,
                    "family": family_id,
                    "scenario": scenario,
                    "seed_id": f"{reference['seedSet']}:{family_id}:{api_index}",
                    "draw": draw,
                    "group": group,
                    "op": op,
                    "args": args,
                    "expected": expected,
                    "comparison": _comparison(api, expected),
                })

    family_order = {family["id"]: index for index, family in enumerate(reference["families"])}
    api_order = {
        (family["id"], api): index
        for family in reference["families"]
        for index, api in enumerate(family["operations"])
    }
    cases.sort(key=lambda case: (
        family_order[case["family"]],
        api_order[(case["family"], case["api"])],
        case["scenario"],
        case["draw"],
    ))
    if len(cases) != reference["totalCases"]:
        raise ValueError(
            f"Generated {len(cases)} randomized cases, expected {reference['totalCases']}"
        )

    return {
        "schema_version": reference["schemaVersion"],
        "numpy_version": reference["numpyVersion"],
        "generator": reference["generator"],
        "rng": reference["rng"],
        "seed_set": reference["seedSet"],
        "total_cases": len(cases),
        "cases": cases,
    }
