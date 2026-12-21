"""Check the exact Node frame, both complex transforms and the measured band."""
import json
import sys

import numpy as np

data = json.load(sys.stdin)
x = np.array(data["x"])
r, i, yr, yi = np.asarray(data["arrays"])
z = np.fft.fft(x)
back = np.fft.ifft(r + 1j * i)
band = 2 * np.abs(z[1:len(data["amplitudes"]) + 1]) / x.size
assert data["hz"] == (np.argmax(band) + 1) * 4
for label, actual, expected, limit in [
    ("fft", r + 1j * i, z, 1e-10),
    # Node checks bit-for-bit equality of these bins with the rfft outputs.
    ("rfft", (r + 1j * i)[:x.size // 2 + 1], np.fft.rfft(x), 1e-10),
    ("ifft", yr + 1j * yi, back, 1e-12),
    ("round trip", yr + 1j * yi, x, 1e-12),
    ("amplitudes", data["amplitudes"], band, 1e-12),
]:
    error = np.max(np.abs(actual - expected))
    print(np.__version__, label, error)
    assert error < limit
