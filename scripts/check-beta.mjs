import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkBeta, checkReports } from './beta-policy.mjs';

const root = resolve(import.meta.dirname,'..');
checkBeta(root);
const [folder, source, manifest, ...extra] = process.argv.slice(2);
if (folder) {
  if (!source || !manifest || extra.length) throw new Error('Expected report directory, source SHA and manifest SHA-256');
  const reports = readdirSync(folder).map(f => JSON.parse(readFileSync(join(folder,f),'utf8')));
  checkReports(reports, source, manifest);
  console.log('All', reports.length, 'target and Node pairs passed on manifest', manifest);
}
console.log('Beta metadata verified. Publication remains disabled.');
