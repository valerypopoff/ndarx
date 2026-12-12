import { Worker } from 'node:worker_threads';
import { DEFAULT_TIMEOUT_MS, MAX_BYTES, cloneRequest, inspectRequest, validateResponse } from './contract.mjs';

const abortError = () => Object.assign(new Error('batch aborted'), { name: 'AbortError' });

// A reusable application controller, not part of the ndarx API. One active and
// one pending job; a failed generation is never replayed automatically.
export class BatchClient {
  #worker;
  #active;
  #pending;
  #admitting = false;
  #generation = 0;
  #nextId = 0;
  #state = 'idle';
  #termination = Promise.resolve();
  #factory;
  #terminationMs = 0;
  #terminationError;

  #expectedTier;

  constructor({ expectedTier, workerFactory = (generation) => new Worker(new URL('./worker.mjs', import.meta.url), {
    workerData: { generation, expectedTier }, execArgv: [],
  }) } = {}) {
    if (typeof workerFactory !== 'function') throw new TypeError('workerFactory must be a function');
    if (expectedTier !== undefined && !['native', 'wasm'].includes(expectedTier)) throw new TypeError('expectedTier must be native or wasm');
    this.#expectedTier = expectedTier;
    this.#factory = workerFactory;
  }

  get status() {
    return Object.freeze({ state: this.#state, generation: this.#generation,
      active: this.#active ? 1 : 0, pending: this.#pending ? 1 : 0,
      pendingBytes: this.#pending?.payloadBytes ?? 0, terminationMs: this.#terminationMs,
      terminationError: this.#terminationError });
  }

  #assertOpen() {
    if (this.#state === 'closed' || this.#state === 'terminating') throw new Error(`batch client is ${this.#state}`);
  }

  submit(request, options = {}) {
    // Options and request getters can call back into this client. Reserve
    // admission through slot publication, including synchronous failures.
    if (this.#admitting) return Promise.reject(new RangeError('batch admission already in progress'));
    this.#admitting = true;
    try {
      return this.#admit(request, options);
    } finally {
      this.#admitting = false;
    }
  }

  #admit(request, options) {
    return new Promise((resolve, reject) => {
      const submitted = performance.now();
      this.#assertOpen();
      if (this.#pending) throw new RangeError('batch queue is full');
      const { signal, timeoutMs = DEFAULT_TIMEOUT_MS } = options;
      if (signal !== undefined && !(signal instanceof AbortSignal)) throw new TypeError('signal must be an AbortSignal');
      if (signal?.aborted) throw abortError();
      if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300_000) throw new RangeError('timeoutMs must be 1..300000');
      const inspected = inspectRequest(request);
      this.#assertOpen();
      if (signal?.aborted) throw abortError();
      if (inspected.payloadBytes > MAX_BYTES) throw new RangeError('pending payload exceeds 64 MiB');
      const job = { id: ++this.#nextId, request: cloneRequest(inspected), payloadBytes: inspected.payloadBytes,
        resolve, reject, signal, submitted, settled: false };
      const remaining = timeoutMs - (performance.now() - submitted);
      if (remaining <= 0) throw Object.assign(new Error('batch timeout during input preparation'), { name: 'TimeoutError' });
      const cancel = (error) => {
        if (job.settled) return;
        if (this.#active === job) this.#fail(error);
        else if (this.#pending === job) this.#settle(job, error);
      };
      job.abort = () => cancel(abortError());
      this.#assertOpen();
      if (signal?.aborted) throw abortError();
      signal?.addEventListener('abort', job.abort, { once: true });
      try {
        this.#assertOpen();
        if (signal?.aborted) throw abortError();
      } catch (error) {
        signal?.removeEventListener('abort', job.abort);
        throw error;
      }
      job.timer = setTimeout(() => cancel(Object.assign(new Error('batch timeout (including queue time)'), { name: 'TimeoutError' })), remaining);
      if (this.#active) this.#pending = job;
      else { this.#active = job; this.#dispatch(); }
      if (signal?.aborted) job.abort();
    });
  }

  #settle(job, error, result) {
    if (!job || job.settled) return;
    job.settled = true;
    clearTimeout(job.timer);
    job.signal?.removeEventListener('abort', job.abort);
    if (this.#active === job) this.#active = undefined;
    if (this.#pending === job) this.#pending = undefined;
    job.request = undefined;
    job.signal = undefined;
    job.abort = undefined;
    job.payloadBytes = 0;
    const { resolve, reject } = job;
    job.resolve = job.reject = undefined;
    if (error) reject(error); else resolve(result);
  }

  #dispatch() {
    if (!this.#active || this.#state === 'terminating' || this.#state === 'closed') return;
    try {
      if (!this.#worker) {
        const generation = ++this.#generation;
        this.#state = 'starting';
        const worker = this.#factory(generation);
        this.#worker = worker;
        worker.on('online', () => { if (this.#worker === worker && this.#state === 'starting') this.#state = 'running'; });
        worker.on('message', (message) => {
          if (generation !== this.#generation || this.#worker !== worker) return;
          this.#receive(message);
        });
        worker.on('error', (error) => { if (this.#worker === worker) this.#fail(error); });
        worker.on('exit', (code) => {
          if (this.#worker === worker) this.#fail(new Error(`batch worker exited unexpectedly (${code})`));
        });
      }
      const job = this.#active;
      this.#worker.postMessage({ id: job.id, generation: this.#generation, request: job.request },
        [job.request.values.buffer, job.request.weights.buffer]);
    } catch (error) { this.#fail(error); }
  }

  #receive(message) {
    try {
      const job = this.#active;
      if (!job || !message || message.id !== job.id || message.generation !== this.#generation
          || ('error' in message) === ('result' in message)) throw new Error('worker protocol: unexpected response');
      if ('error' in message) {
        if (message.error?.code !== 'INVALID_JOB' || typeof message.error.message !== 'string'
            || message.error.message.length > 1024) throw new Error('worker protocol: invalid failure');
        this.#settle(job, new Error(message.error.message));
      } else {
        const result = validateResponse(message.result, job.request, this.#expectedTier);
        result.stages.endToEndMs = performance.now() - job.submitted;
        this.#settle(job, undefined, result);
      }
      this.#state = 'running';
      if (this.#pending) { this.#active = this.#pending; this.#pending = undefined; this.#dispatch(); }
    } catch (error) { this.#fail(error); }
  }

  #fail(error, closing = false) {
    const worker = this.#worker;
    this.#worker = undefined;
    this.#state = closing ? 'closed' : 'terminating';
    this.#settle(this.#active, error);
    this.#settle(this.#pending, error);
    const started = performance.now();
    this.#termination = Promise.resolve().then(() => worker?.terminate()).catch((failure) => {
      // Failure to confirm termination is not permission to run two generations.
      this.#terminationError = String(failure?.message ?? failure);
      this.#state = 'closed';
    }).then(() => {
      this.#terminationMs = performance.now() - started;
      if (this.#state !== 'closed') this.#state = 'idle';
    });
    return this.#termination;
  }

  close() {
    if (this.#state === 'closed') return this.#termination;
    if (this.#state === 'terminating') { this.#state = 'closed'; return this.#termination; }
    return this.#fail(new Error('batch client closed'), true);
  }

  // Await termination without polling or starting a replacement prematurely.
  waitForTermination() { return this.#termination; }
}
