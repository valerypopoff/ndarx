import assert from 'node:assert/strict';

export function parseInstall(lines, files) {
  assert.match(lines[0], /^npm init (?:-y|--yes)$/);
  const [npm, action, ...args] = lines[1].trim().split(/\s+/);
  assert.equal(npm, 'npm');
  assert.equal(action, 'install');
  const expected = ['--ignore-scripts', '--omit=optional', ...files.map(f => '../archives/' + f)];
  assert.deepEqual(args.filter(a => !['--offline', '--no-fund', '--no-audit'].includes(a))
    .map(a => a.replaceAll('\\', '/')).sort(), expected.sort(), 'unexpected install arguments');
  return [['init', '-y'], ['install', ...args]];
}
