import { PerformanceObserver } from 'node:perf_hooks';
import { setImmediate as turn } from 'node:timers/promises';
import { cpus } from 'node:os';

export function monitor() {
  const events = [];
  const observer = new PerformanceObserver(list => events.push(...list.getEntries()));
  observer.observe({ entryTypes: ['gc'] });
  const memory = process.memoryUsage();
  const host = cpus();
  const cpu = process.cpuUsage();
  return async (begin, elapsed) => {
    const { user, system } = process.cpuUsage(cpu);
    const after = process.memoryUsage();
    const idleMs = cpus().map((core, i) => core.times.idle - host[i].times.idle);
    await turn();
    events.push(...observer.takeRecords());
    observer.disconnect();
    const gc = events.filter(e => e.startTime >= begin && e.startTime < begin + elapsed)
      .map(e => ({ ms: e.duration, offset: e.startTime - begin, kind: e.detail.kind }));
    return { user, system, memory, after, idleMs, gc };
  };
}
