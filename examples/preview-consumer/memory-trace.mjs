import assert from 'node:assert/strict';

// Application-only instrumentation. Install before ndarx loads in a fresh
// process/worker. Instrumented reports are never acceptance or timing evidence.
export function createMemoryTrace(onSample = () => {}) {
  const Registry = globalThis.FinalizationRegistry;
  const Instance = WebAssembly.Instance;
  const memories = [];
  const seenMemories = new WeakSet();
  const samples = [];
  let installed = false;
  let wasmRegistries = 0;
  let wasmCreated = 0;
  let wasmFinalized = 0;
  let wasmUnregistered = 0;

  class TracedRegistry extends Registry {
    constructor(callback) {
      // Count only the generated NdArray registry, not unrelated Node objects.
      const isArray = Function.prototype.toString.call(callback).includes('__wbg_ndarray_free');
      super((held) => {
        callback(held);
        if (isArray) wasmFinalized++;
      });
      this.isArrayRegistry = isArray;
      if (isArray) wasmRegistries++;
    }
    register(...args) {
      super.register(...args);
      if (this.isArrayRegistry) wasmCreated++;
    }
    unregister(token) {
      const removed = super.unregister(token);
      if (removed && this.isArrayRegistry) wasmUnregistered++;
      return removed;
    }
  }
  const TracedInstance = new Proxy(Instance, {
    construct(target, args, newTarget) {
      const instance = Reflect.construct(target, args, newTarget);
      for (const value of Object.values(instance.exports)) {
        if (value instanceof WebAssembly.Memory && !seenMemories.has(value)) {
          assert.ok(memories.length < 8, 'diagnostic Wasm memory inventory exceeded its bound');
          seenMemories.add(value);
          memories.push(new WeakRef(value));
        }
      }
      return instance;
    },
  });
  return {
    install() {
      assert.equal(installed, false, 'memory trace is already installed');
      assert.equal(globalThis.FinalizationRegistry, Registry, 'registry changed before tracing');
      assert.equal(WebAssembly.Instance, Instance, 'Wasm constructor changed before tracing');
      globalThis.FinalizationRegistry = TracedRegistry;
      WebAssembly.Instance = TracedInstance;
      installed = true;
    },
    restore() {
      if (!installed) return;
      globalThis.FinalizationRegistry = Registry;
      WebAssembly.Instance = Instance;
      installed = false;
    },
    capture(phase, iteration = 0) {
      assert.ok(typeof phase === 'string' && phase.length <= 64, 'invalid diagnostic phase');
      assert.ok(Number.isSafeInteger(iteration) && iteration >= 0 && iteration <= 10, 'invalid diagnostic iteration');
      assert.ok(samples.length < 128, 'diagnostic trace exceeded its sample bound');
      const sample = {
        phase, iteration, ...process.memoryUsage(),
        wasmRegistries, wasmCreated, wasmFinalized, wasmUnregistered,
        wasmOutstanding: wasmCreated - wasmFinalized - wasmUnregistered,
        wasmMemoryBytes: memories.reduce((total, reference) => total + (reference.deref()?.buffer.byteLength ?? 0), 0),
      };
      samples.push(sample);
      onSample({ ...sample });
      return sample;
    },
    report() {
      return { kind: 'instrumented-memory-v1', samples: samples.map((sample) => ({ ...sample })) };
    },
  };
}
