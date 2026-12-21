"""Compare the reconstructed samples, independent of singular vector signs."""
import json
from pathlib import Path
import sys

import numpy as np

result = json.load(sys.stdin)
data = np.loadtxt(Path(__file__).with_name("telemetry.csv"), delimiter=",", skiprows=1)
mean = data.mean(axis=0)
u, s, vh = np.linalg.svd(data - mean, full_matrices=False)
energy = np.cumsum(s ** 2) / (s @ s)
rank = np.searchsorted(energy, 0.99) + 1
assert result["rank"] == rank
assert abs(result["explained"] - energy[rank - 1]) < 1e-12
expected = (u[:, :rank] * s[:rank]) @ vh[:rank] + mean
error = np.abs(np.reshape(result["restored"], data.shape) - expected).max()
assert error < 1e-4
print(np.__version__, rank, energy[rank - 1], error, np.sqrt(np.mean((data - expected) ** 2)))
