"""NumPy side of the Node peer diagnostic, loaded once per Pyodide runtime."""
import numpy as np
from pyodide.ffi import to_js


def from_js(values):
    # One copy from JS into Wasm. NumPy views the resulting Python memoryview.
    return np.asarray(values.to_py())


def roundtrip(values):
    return to_js(from_js(values))


def prepare_operation(operation, size, left, right):
    # Capture NumPy inputs once. Each call exports an owned, flat JS result.
    a = from_js(left)
    if operation == "sum":
        return lambda: float(np.sum(a))
    b = from_js(right)
    if operation == "add":
        return lambda: to_js(np.add(a, b))
    if operation == "concatenate":
        arrays = (a.reshape(1, size), b.reshape(1, size))
        return lambda: to_js(np.concatenate(arrays, axis=0).ravel())
    if operation == "matmul":
        a = a.reshape(size, size)
        b = b.reshape(size, size)
        return lambda: to_js((a @ b).ravel())
    raise ValueError(f"Unsupported operation {operation}")


def preprocess(samples, weights, rows, mode):
    # One JS -> Python call per workflow, including both imports and exports.
    observations = from_js(samples).reshape(rows, -1)
    projection = from_js(weights).reshape(observations.shape[1], -1)
    standardized = (observations - observations.mean(axis=0)) / observations.std(axis=0)
    projected = standardized @ projection
    if mode == "full":
        return to_js(projected.ravel())
    if mode == "summary":
        return to_js([f(projected, axis=0) for f in (np.mean, np.std, np.min, np.max)])
    if mode == "first":
        return to_js([standardized.mean(axis=0), projected[0]])
    # Match the JS recipe by exporting the whole projection before slicing.
    return to_js([standardized.mean(axis=0), projected.ravel()])
