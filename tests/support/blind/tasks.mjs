import assert from 'node:assert/strict';

export const profile = {
  model: 'gpt-6.3-astra', reasoning: 'high', context: 'fresh, no forked conversation',
  tools: 'read assigned public packet only, text requests for offline npm and public trials',
  roles: ['native', 'wasm'], minutes: 30, submissions: 1, deadlineMs: 15000, peakBytes: 1024 ** 3,
  absolute: 1e-10, relative: 1e-10,
};

const common = `You have a fresh empty Windows x64 project. Use only this packet and the public ndarx root.
No conversation history, memory, project exploration, other tools, implementation inspection, links,
network, external modules, references or human help. Report any exposure immediately.
Your tool is a text relay. Respond in plain text with your proposed npm init and npm install
commands (one line each, no shell features) and then one line TRY or SUBMIT followed by
the complete raw solution.cjs source. Use the supplied relative archive paths.
Offline mode, no audit, no funding and verified archive hashes are supplied by the relay.
TRY runs the public example in your project and returns output for self-directed debugging.
After TRY, respond with TRY plus full replacement source, SUBMIT plus full replacement source,
or SUBMIT alone for your last file. No repeated install commands after successful setup.
30 minutes including debugging, one final submission. No markdown or explanation.
The runner calls module.exports(jobs) once with an array and awaits an array of answers
in input order, including repeated jobs. Do not mutate jobs. No printing, file access, process
access, network, subprocesses, dynamic code or code inspection. Only CommonJS require('ndarx')
and, for the worker task, require('node:worker_threads') are permitted. Use Float64 only.
Each answer must include a runtime property containing the unmodified showRuntime() report
called once per job on the computing thread BEFORE validation or computation.
Reject invalid jobs before numerical operations, returning {runtime,error:"INVALID"} and
continue. Do actual numerical work with ndarx. Use finite numbers and row-major flat arrays.
Dimensions are positive integers, arrays must have exact lengths with finite numeric entries.
Absolute plus relative tolerance 1e-10 each. Runtime objects are omitted below for brevity.`;

export const briefs = {
  native: `Install the native pair. On the main thread compute a two-coordinate affine
embedding and squared energy per row. Each job has rows (1..32), cols (1..12), x
(rows × cols), weights (cols × 2), and bias (2). For each valid job use fromFloat64Array
for both matrices and one ndarx matmul. Verify ownership on the real data every time.
After importing, change the first element of your private x typed input before matmul.
Export the raw product with toTypedArray, change its first element and export it again.
Check both independent copies for the original values and fail on aliasing. Use the
second export for the results. Add bias, then compute the sum of the squares of the
two shifted coordinates per row. Return {runtime,points,energy,owned:true} where
points is a flat JS array and energy is a JS array. Inputs have magnitude <= 100.
Example job {"rows":2,"cols":2,"x":[1,2,0,-1],"weights":[1,0,2,-1],"bias":[1,2]}
gives {"points":[6,0,-1,3],"energy":[36,10],"owned":true}.`,
  wasm: `Install root only with natural Wasm selection. Own exactly one persistent Node
worker using this same file for the complete batch. All jobs including invalid ones
must be processed in order in that worker. Do not import ndarx in the main thread.
Shut the worker down cleanly. Each job has rows (1..16), cols (1..32), x (rows × cols).
Return {runtime,means,spans} with two JS arrays of length rows giving each row's
mean and range (maximum minus minimum). Use one ndarx mean, min and max reduction
per valid job along the row's feature axis. Values have magnitude <= 100.
Example job {"rows":2,"cols":3,"x":[1,3,5,2,2,2]} gives
{"means":[3,2],"spans":[4,0]}. A job with x of length 1 instead gives
{"error":"INVALID"}. The next valid job must still succeed in the same worker.`,
};

export function instructions(role) {
  assert.ok(profile.roles.includes(role));
  return common + '\n\n' + briefs[role];
}

export function publicJobs(role) {
  const job = role === 'native'
    ? { rows: 2, cols: 2, x: [1,2,0,-1], weights: [1,0,2,-1], bias: [1,2] }
    : { rows: 2, cols: 3, x: [1,3,5,2,2,2] };
  return [job, { ...job, x: [1] }, job];
}

// The generator and seed stay with the operator. No solutions travel with the packet.
export function holdout(role, seed) {
  assert.ok(profile.roles.includes(role));
  let state = seed;
  const vector = length => Array.from({ length }, () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return ((state % 1201) - 600) / 17;
  });
  const native = role === 'native';
  const job = (rows, cols) => ({ rows, cols, x: vector(rows * cols),
    ...(native ? { weights: vector(cols * 2), bias: vector(2) } : {}) });
  const first = job(5, 7);
  const last = job(3, 1);
  const max = native ? job(32, 12) : job(16, 32);
  const invalid = native ? { ...first, weights: first.weights.slice(1) } : job(16, 33);
  return [first, { ...first, x: first.x.slice(1) }, job(1, 9), invalid, max,
    { ...last, x: [1, null, 2] }, last, job(native ? 33 : 17, 1),
    { ...first, x: first.x.map(() => 7) }, first];
}
