import { setImmediate } from 'node:timers';
import { intrinsicTypedArrayBuffer } from './allocation-guards.js';

type Snapshot = (source: object) => Float64Array;
type SizedSnapshot = (source: object, length: number) => Float64Array;
type SnapshotInto = (source: object, output: Float64Array) => void;
type DenseImport = (data: Float64Array, shape: number[]) => object;

export const largeSnapshotBytes = 32 * 1024 ** 2;

// Reserve once, before the first qualifying import. On multiple CPUs,
// reserving for smaller imports fragmented larger slots across yields.
// denseFloat64 releases this after importing its arguments. A read-only
// workload or a failed import must also return the space promptly.
export function withDenseHeadroom(
  source: DenseImport, headroom?: (reserve: boolean) => void, singleCpu = false,
): DenseImport {
  if (typeof headroom !== 'function') return source;
  const threshold = singleCpu ? 8 * 1024 ** 2 : largeSnapshotBytes;
  let first = true;
  return (data, shape) => {
    if (!first || data.byteLength < threshold) return source(data, shape);
    first = false;
    headroom(true);
    try {
      const result = source(data, shape);
      setImmediate(headroom, false).unref();
      return result;
    } catch (error) {
      headroom(false);
      throw error;
    }
  };
}

// Reserve one bounded backing. Growing it in steps gives V8 smaller
// external-memory increments before the single full-matrix copy.
function withPagedSnapshots(snapshot: Snapshot, into?: SnapshotInto): SizedSnapshot {
  const resize = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'resize')?.value;
  if (typeof resize !== 'function' || typeof into !== 'function') return snapshot;
  // ES2022 declarations predate resizable ArrayBuffers.
  const Backing = ArrayBuffer as new (size: number, options: { maxByteLength: number }) => ArrayBuffer;
  const grow = Function.prototype.call.bind(resize);
  const step = 4 * 1024 ** 2;
  return (source, length) => {
    const bytes = length * Float64Array.BYTES_PER_ELEMENT;
    const buffer = new Backing(0, { maxByteLength: bytes });
    for (let end = step; end < bytes; end += step) grow(buffer, end);
    grow(buffer, bytes);
    const data = new Float64Array(buffer, 0, length);
    into(source, data);
    return data;
  };
}

// denseSnapshot returns a fresh, private, full-buffer copy from Wasm.
// Every deferred branch holds the view. Its buffer can be detached only
// when the last branch has lost the view, never on a read or a yield.
export function withSnapshotCleanup(
  snapshot: Snapshot, minimum: number, budget: number, into?: SnapshotInto, singleCpu = false,
): SizedSnapshot {
  const transfer = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'transfer')?.value;
  if (typeof transfer !== 'function' || typeof FinalizationRegistry !== 'function') return snapshot;

  let pending = 0;
  const paged = withPagedSnapshots(snapshot, into);
  // On multiple CPUs switching allocation strategies back and forth
  // increased RSS. Stay on ordinary copies after the first size change.
  let previousBytes: number | 'mixed' | undefined;
  const resume = () => { previousBytes = undefined; };
  const group = {};
  const detach = Function.prototype.call.bind(transfer);
  const registry = new FinalizationRegistry<ArrayBufferLike>(buffer => {
    pending -= buffer.byteLength;
    detach(buffer, 0);
  });
  const register = registry.register.bind(registry);
  const unregister = registry.unregister.bind(registry);
  function cancel() {
    unregister(group);
    pending = 0;
  }
  return (source, length) => {
    // A second snapshot without a turn cannot benefit from finalizers.
    // Drop the strong holdings before allocating the next copy. Live views
    // still own their buffers and synchronous callers keep running normally.
    if (previousBytes !== undefined) {
      if (pending) cancel();
      const bytes = length * Float64Array.BYTES_PER_ELEMENT;
      const sameSize = bytes === previousBytes;
      const consecutive = singleCpu
        ? previousBytes !== 'mixed' && previousBytes >= minimum && bytes >= minimum
        : sameSize;
      const data = consecutive ? paged(source, length) : snapshot(source);
      previousBytes = singleCpu || sameSize ? bytes : 'mixed';
      return data;
    }
    const data = snapshot(source);
    const buffer = intrinsicTypedArrayBuffer(data);
    const bytes = buffer.byteLength;
    if (bytes < minimum || bytes > budget) return data;
    previousBytes = bytes;
    setImmediate(resume).unref();
    if (pending + bytes > budget) {
      cancel();
    } else {
      register(data, buffer, group);
      pending += bytes;
    }
    return data;
  };
}
