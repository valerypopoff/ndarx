import assert from 'node:assert/strict';
import { tier } from 'ndarx';

const tasks = new Map([
  ['repair', 'Replace sensor faults and compute channel RMS'],
  ['align', 'Filter Float32 features and labels together'],
  ['clean', 'Select fallback readings from a resident table'],
  ['rank', 'Sort alerts by severity and keep ties stable'],
  ['project', 'Compute channel energy without a score matrix'],
  ['filter', 'Remove a signal offset and reuse output storage'],
  ['fit', 'Fit a line and check its rank before prediction'],
]);

const args = process.argv.slice(2);
const task = args[0];
if (args.length === 1 && task === '--list') {
  for (const [name, description] of tasks) console.log(name.padEnd(10), description);
} else if (args.length > 1 || (args.length && !tasks.has(task))) {
  console.error('Choose one recipe. Run npm run recipes -- --list to see the names.');
  process.exitCode = 1;
} else {
  if (process.env.NDARX_EXPECT_TIER) assert.equal(tier, process.env.NDARX_EXPECT_TIER);
  console.log('ndarx backend:', tier);
  for (const name of task ? [task] : tasks.keys()) require('./' + name + '.js');
}
