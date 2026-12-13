// Copied only into a fresh grading installation. This is a diagnostic probe,
// not a sandbox. The operator reviews source before executing a trial or grade.
const { writeSync } = require('node:fs');
const { threadId } = require('node:worker_threads');
const { join } = require('node:path');
const Module = require('node:module');
const load = Module._load;
const solution = join(__dirname, 'solution.cjs');
const emit = data => writeSync(2, JSON.stringify({ threadId, rss: process.memoryUsage.rss(), ...data }) + '\n');
const inputs = new WeakMap();
const exportsByArray = new WeakMap();
let observed;
function instrument(np) {
  const result = { ...np };
  for (const name of ['showRuntime', 'fromFloat64Array', 'matmul', 'toTypedArray', 'mean', 'min', 'max']) {
    result[name] = (...args) => {
      const value = np[name](...args);
      const [a, b] = args;
      if (name === 'showRuntime') emit({ name, value });
      if (name === 'fromFloat64Array') inputs.set(value, { source: a, original: a[0] });
      if (name === 'matmul') {
        const input = inputs.get(a);
        emit({ name, changed: !!input && input.source[0] !== input.original,
          imported: inputs.has(b), x: [...np.toTypedArray(a)], weights: [...np.toTypedArray(b)],
          product: [...np.toTypedArray(value)] });
        exportsByArray.set(value, []);
      }
      if (name === 'toTypedArray' && exportsByArray.has(a)) {
        const list = exportsByArray.get(a);
        const previous = list.at(-1);
        emit({ name, copied: !!previous && previous.buffer !== value.buffer && previous[0] !== value[0],
          values: [...value] });
        list.push(value);
      }
      if (['mean', 'min', 'max'].includes(name)) {
        emit({ name, values: [...np.toTypedArray(value)] });
      }
      return value;
    };
  }
  return result;
}
Module._load = function (id, parent, ...rest) {
  if (parent?.filename !== solution) return load.call(this, id, parent, ...rest);
  if (id === 'node:worker_threads') return load.call(this, id, parent, ...rest);
  if (id !== 'ndarx') throw new Error('unexpected submission import');
  if (!observed) {
    const np = load.call(this, id, parent, ...rest);
    emit({ name: 'import', path: require.resolve('ndarx'), runtime: np.showRuntime() });
    observed = instrument(np);
  }
  return observed;
};
