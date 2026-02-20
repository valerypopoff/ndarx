import { readFileSync } from 'node:fs';

const src = readFileSync('js/p2-core.ts', 'utf-8');
const exportMatches = [...src.matchAll(/^export (?:function\*?|const|class|type|interface) (\w+)/gm)];
const exportNames = exportMatches.map(m => m[1]);
const reExports = [...src.matchAll(/^export \{ (\w+) as (\w+) \}/gm)];
reExports.forEach(m => { exportNames.push(m[2]); });
console.log('Total exports from p2-core.ts:', exportNames.length);

const domainFiles = [
  'p2-array.ts', 'p2-indexing.ts', 'p2-stats.ts', 'p2-linalg.ts',
  'p2-ufunc.ts', 'p2-fft.ts', 'p2-random.ts', 'p2-io.ts',
  'p2-setops.ts', 'p2-misc.ts',
];
const domainExports = new Set();
for (const f of domainFiles) {
  const content = readFileSync('js/' + f, 'utf-8');
  const matches = [...content.matchAll(/(\w+)/g)];
  matches.forEach(m => domainExports.add(m[1]));
}
const notInDomain = exportNames.filter(name => {
  return !domainExports.has(name);
});
if (notInDomain.length > 0) {
  console.log('Not re-exported by any domain file:', notInDomain);
} else {
  console.log('All exports are covered by domain files.');
}
