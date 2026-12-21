// Deterministic synthetic inputs. Units are m/s², RGB bytes, °C and W.
export function signalFrame() {
  return Float64Array.from({ length: 255 }, (_, i) => {
    const phase = 2 * Math.PI * i / 1020;
    return 9.81 + 1.5 * Math.sin(60 * phase) + 0.3 * Math.cos(100 * phase)
      + 0.002 * ((i * 37) % 17 - 8);
  });
}

export function testCard() {
  const width = 160, height = 90;
  const bytes = new Uint8Array(13 + width * height * 3 + 7).fill(197);
  const pixels = bytes.subarray(13, -7);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = 3 * (y * width + x);
      pixels[i] = Math.round(255 * x / (width - 1));
      pixels[i + 1] = Math.round(255 * y / (height - 1));
      pixels[i + 2] = ((x >> 4) + (y >> 4)) % 2 ? 240 : 32;
    }
  }
  return { width, height, pixels };
}

export function powerReadings() {
  const temperatures = Float64Array.from({ length: 640 }, (_, i) =>
    22 + 8 * Math.sin(i * Math.PI / 48) + 0.1 * Math.floor(i / 96));
  const watts = temperatures.map((x, i) =>
    400 + 12.5 * x + ((i * 17) % 31 - 15) / 4 + (i === 250 ? 80 : 0));
  return [temperatures.subarray(0, 512), watts.subarray(0, 512),
    temperatures.subarray(512), watts.subarray(512)];
}
