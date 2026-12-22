// Bundle the application with ndarx external. Keep node_modules in the deployment.
import { array, matmul, showRuntime } from 'ndarx';

const features = array(Float32Array.of(1, 2, 3, 4, 5, 6), [2, 3]);
const runtime = showRuntime();
if (process.env.REQUIRE_NATIVE === '1' && runtime.backend.tier !== 'native') {
  throw Error('This application requires the native ndarx backend');
}

export async function handler(event: { query?: unknown } | null) {
  const q = event?.query;
  if (!Array.isArray(q) || q.length !== 3 ||
      ![q[0], q[1], q[2]].every(v => Number.isFinite(v) && Math.abs(v) <= 100)) {
    return { error: 'INVALID' };
  }
  return { scores: matmul(features, array(new Float32Array(q))).tolist(), runtime };
}
