import assert from 'node:assert/strict';

function correlation(x, y) {
  const center = xs => {
    const avg = xs.reduce((a, b) => a + b, 0) / xs.length;
    return xs.map(n => n - avg);
  };
  const dot = (a, b) => a.reduce((sum, n, i) => sum + n * b[i], 0);
  const a = center(x), b = center(y);
  const scale = Math.sqrt(dot(a, a) * dot(b, b));
  return scale ? dot(a, b) / scale : null;
}

export function resources(slots) {
  assert(slots.length > 0);
  const wall = [], cpu = [], gc = [], cost = [];
  let gcCount = 0, calls = 0;
  for (const { count, elapsed, profile } of slots) {
    assert(elapsed >= 300 && Number.isFinite(elapsed) && Number.isSafeInteger(count) && count > 0);
    const { user, system, memory, after, gc: events } = profile;
    assert([user, system, memory.rss, after.rss].every(n => Number.isSafeInteger(n) && n >= 0));
    wall.push(elapsed);
    cpu.push((user + system) / 1000);
    let end = 0;
    gc.push(events.toSorted((a, b) => a.offset - b.offset).reduce((total, { ms, offset }) => {
      assert(ms >= 0 && Number.isFinite(ms) && offset >= 0 && offset < elapsed);
      const start = Math.max(offset, end);
      end = Math.max(end, Math.min(elapsed, offset + ms));
      return total + Math.max(0, end - start);
    }, 0));
    gcCount += events.length;
    cost.push(elapsed / count);
    calls += count;
  }
  const sum = xs => xs.reduce((a, b) => a + b, 0);
  const share = xs => xs.map((x, i) => x / wall[i]);
  return { cpuShare: sum(cpu) / sum(wall), cpuMsPerCall: sum(cpu) / calls,
    gcCount, gcShare: sum(gc) / sum(wall), costVsCpuShare: correlation(cost, share(cpu)),
    costVsGcShare: correlation(cost, share(gc)) };
}
