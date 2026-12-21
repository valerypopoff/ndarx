import { addAbortListener } from 'node:events';
import { Worker } from 'node:worker_threads';
import { DEFAULT_TIMEOUT_MS, cloneRequest, inspectRequest, validateResponse } from './contract.mjs';

const abortError = () => Object.assign(new Error('batch aborted'), { name: 'AbortError' });
const timeoutError = () => Object.assign(new Error('batch timeout (including queue time)'), { name: 'TimeoutError' });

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
      const inspectStart = performance.now();
      const inspected = inspectRequest(request);
      const inspectMs = performance.now() - inspectStart;
      this.#assertOpen();
      if (signal && Reflect.get(AbortSignal.prototype, 'aborted', signal)) throw abortError();
      const copyStart = performance.now();
      const snapshot = cloneRequest(inspected);
      const copied = performance.now();
      const job = { id: ++this.#nextId, request: snapshot, payloadBytes: inspected.payloadBytes,
        inspectMs, copied, snapshotMs: copied - copyStart, resolve, reject, submitted, expires: submitted + timeoutMs };
      const cancel = (error) => {
        if (this.#active === job) this.#fail(error);
        else if (this.#pending === job) this.#settle(job, error);
      };
      // A different listener on a shared signal may stop ordinary propagation.
      if (signal) job.listener = addAbortListener(signal, () => cancel(abortError()));
      try {
        if (signal?.aborted) throw abortError();
        this.#assertOpen();
        const remaining = job.expires - performance.now();
        if (remaining <= 0) throw timeoutError();
        job.timer = setTimeout(() => cancel(timeoutError()), Math.ceil(remaining));
      } catch (error) {
        job.listener?.[Symbol.dispose]();
        throw error;
      }
      if (this.#active) this.#pending = job;
      else { this.#active = job; this.#dispatch(); }
    });
  }

  #settle(job, error, result) {
    if (!job) return;
    clearTimeout(job.timer);
    job.listener?.[Symbol.dispose]();
    if (this.#active === job) this.#active = undefined;
    if (this.#pending === job) this.#pending = undefined;
    if (result) job.resolve(result);
    else job.reject(error);
  }

  #dispatch() {
    const job = this.#active;
    try {
      if (!this.#worker) {
        const generation = ++this.#generation;
        this.#state = 'starting';
        const worker = this.#factory(generation);
        this.#worker = worker;
        const current = () => this.#worker === worker && this.#generation === generation
          && this.#state !== 'closed' && this.#state !== 'terminating';
        worker.on('online', () => { if (current() && this.#state === 'starting') this.#state = 'running'; });
        worker.on('message', message => { if (current()) this.#receive(message); });
        worker.on('error', error => { if (current()) this.#fail(error); });
        worker.on('exit', code => {
          if (current()) this.#fail(new Error(`batch worker exited unexpectedly (${code})`));
        });
      }
      if (this.#active !== job) return; // The factory closed or cancelled synchronously.
      if (performance.now() >= job.expires) throw timeoutError();
      job.dispatched = performance.now();
      this.#worker.postMessage({ id: job.id, generation: this.#generation, request: job.request },
        [job.request.values.buffer, job.request.weights.buffer]);
    } catch (error) {
      if (this.#active === job) this.#fail(error);
    }
  }

  #receive(message) {
    const received = performance.now();
    try {
      const job = this.#active;
      if (!job || !message || message.id !== job.id || message.generation !== this.#generation
          || ('error' in message) === ('result' in message)) throw new Error('worker protocol: unexpected response');
      // Timers may still be waiting behind a reply on a busy event loop.
      if (performance.now() >= job.expires) throw timeoutError();
      if ('error' in message) {
        if (message.error?.code !== 'INVALID_JOB' || typeof message.error.message !== 'string'
            || message.error.message.length > 1024) throw new Error('worker protocol: invalid failure');
        this.#settle(job, new Error(message.error.message));
      } else {
        const result = validateResponse(message.result, job.request, this.#expectedTier);
        const finished = performance.now();
        if (finished >= job.expires) throw timeoutError();
        result.stages.endToEndMs = finished - job.submitted;
        result.stages.inspectMs = job.inspectMs;
        result.stages.snapshotMs = job.snapshotMs;
        result.stages.dispatchWaitMs = job.dispatched - job.copied;
        result.stages.responseCheckMs = finished - received;
        // The built-in worker shares the process monotonic clock. A custom
        // worker may omit the timestamps, so never infer a zero transfer time.
        if (message.received >= job.dispatched && message.sent >= message.received && message.sent <= received) {
          result.stages.handoffMs = message.received - job.dispatched;
          result.stages.workerMs = message.sent - message.received;
          result.stages.replyMs = received - message.sent;
        }
        this.#settle(job, undefined, result);
      }
      this.#state = 'running';
      const next = this.#pending;
      if (!next) return;
      if (performance.now() >= next.expires) return this.#settle(next, timeoutError());
      this.#active = next;
      this.#pending = undefined;
      this.#dispatch();
    } catch (error) { this.#fail(error); }
  }

  #fail(error, closing = false) {
    this.#state = closing ? 'closed' : 'terminating';
    this.#settle(this.#active, error);
    this.#settle(this.#pending, error);
    const started = performance.now();
    // Look up the worker after the synchronous factory has returned, even
    // when it triggered close() or cancellation before returning its handle.
    this.#termination = Promise.resolve().then(() => {
      const worker = this.#worker;
      this.#worker = undefined;
      return worker?.terminate();
    }).catch((failure) => {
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
