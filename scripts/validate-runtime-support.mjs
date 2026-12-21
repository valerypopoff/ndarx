#!/usr/bin/env node

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import {
  NODE_ENGINE_RANGE,
  PLATFORM_PACKAGES,
  RUNTIME_FLOORS,
  SUPPORTED_NODE_MAJORS,
  nodeVersionSatisfiesContract,
} from './package-contract.mjs';

const modulePath = fileURLToPath(import.meta.url);

const parseYamlScalar = (rawValue) => {
  const value = rawValue.trim();
  if (/^(['"]).*\1$/.test(value)) return value.slice(1, -1);
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (/^-?\d+$/.test(value)) return Number(value);
  return value;
};

const workflowJobBlock = (source, jobName) => {
  const lines = source.split(/\r?\n/);
  const start = lines.findIndex((line) => line === `  ${jobName}:`);
  if (start === -1) throw new Error(`workflow is missing job ${jobName}`);
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^  [A-Za-z0-9_-]+:\s*$/.test(lines[index])) {
      end = index;
      break;
    }
  }
  return lines.slice(start, end);
};

/** Parse one list-of-records matrix field from a workflow job. */
export const parseWorkflowMatrixRows = (source, jobName, field) => {
  const lines = workflowJobBlock(source, jobName);
  const matrix = lines.findIndex((line) => /^ {6}matrix:\s*$/.test(line));
  if (matrix === -1) throw new Error(`workflow job ${jobName} is missing a matrix`);
  const fieldLine = lines.findIndex(
    (line, index) => index > matrix && line === `        ${field}:`,
  );
  if (fieldLine === -1) {
    throw new Error(`workflow job ${jobName} matrix is missing ${field}`);
  }

  const rows = [];
  let current = null;
  for (let index = fieldLine + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.trim().length === 0) continue;
    const indentation = line.length - line.trimStart().length;
    if (indentation <= 8) break;

    const first = /^ {10}- ([A-Za-z0-9_]+):\s*(.+)$/.exec(line);
    if (first) {
      current = { [first[1]]: parseYamlScalar(first[2]) };
      rows.push(current);
      continue;
    }
    const continuation = /^ {12}([A-Za-z0-9_]+):\s*(.+)$/.exec(line);
    if (continuation && current) {
      current[continuation[1]] = parseYamlScalar(continuation[2]);
      continue;
    }
    throw new Error(
      `workflow job ${jobName} has an unsupported ${field} matrix line: ${line.trim()}`,
    );
  }
  return rows;
};

/** Parse one inline matrix list, such as `node: [22, 24, 26]`. */
export const parseWorkflowMatrixValues = (source, jobName, field) => {
  const lines = workflowJobBlock(source, jobName);
  const matrix = lines.findIndex((line) => /^ {6}matrix:\s*$/.test(line));
  if (matrix === -1) throw new Error(`workflow job ${jobName} is missing a matrix`);
  const prefix = `        ${field}:`;
  const line = lines.find((candidate, index) => index > matrix && candidate.startsWith(prefix));
  if (!line) throw new Error(`workflow job ${jobName} matrix is missing ${field}`);
  const match = /^\s*\[([^\]]*)\]\s*$/.exec(line.slice(prefix.length));
  if (!match) {
    throw new Error(`workflow job ${jobName} matrix ${field} must use an inline list`);
  }
  if (match[1].trim().length === 0) return [];
  return match[1].split(',').map(parseYamlScalar);
};

/**
 * Parse shell commands from the run steps owned by one workflow job.
 *
 * This is intentionally a narrow parser for the workflow style used here. It
 * recognizes only ordinary one-line runs and literal/folded run blocks, drops
 * blank/comment-only shell lines, and joins backslash continuations. Anything
 * more elaborate must be made explicit here rather than passing a source-text
 * substring check accidentally.
 */
export const parseWorkflowRunCommands = (source, jobName) => {
  const lines = workflowJobBlock(source, jobName);
  const scripts = [];

  for (let index = 0; index < lines.length; index += 1) {
    const match = /^(?: {6}- | {8})run:\s*(.*?)\s*$/.exec(lines[index]);
    if (!match) continue;

    const value = match[1];
    if (value !== '|' && value !== '|-' && value !== '>' && value !== '>-') {
      if (value.length === 0) {
        throw new Error(`workflow job ${jobName} has an empty run step`);
      }
      scripts.push({ source: value, folded: false });
      continue;
    }

    const block = [];
    for (index += 1; index < lines.length; index += 1) {
      const line = lines[index];
      if (line.trim().length === 0) {
        block.push('');
        continue;
      }
      const indentation = line.length - line.trimStart().length;
      if (indentation <= 8) {
        index -= 1;
        break;
      }
      block.push(line.slice(10));
    }
    scripts.push({
      source: block.join('\n'),
      folded: value === '>' || value === '>-',
    });
  }

  const commands = [];
  for (const script of scripts) {
    let pending = '';
    const lines = script.folded
      ? [script.source
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter((line) => line.length > 0)
          .join(' ')]
      : script.source.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.length === 0 || trimmed.startsWith('#')) continue;
      pending = pending.length === 0 ? trimmed : `${pending} ${trimmed}`;
      if (pending.endsWith('\\')) {
        pending = pending.slice(0, -1).trimEnd();
        continue;
      }
      commands.push(pending);
      pending = '';
    }
    if (pending.length > 0) commands.push(pending);
  }
  return commands;
};

const canonicalRows = (rows) => rows
  .map((row) => JSON.stringify(row, Object.keys(row).sort()))
  .sort();

const requireExactRows = (errors, label, actual, expected) => {
  if (JSON.stringify(canonicalRows(actual)) !== JSON.stringify(canonicalRows(expected))) {
    errors.push(`${label} does not match the exact supported runtime tuples`);
  }
};

const requireRuntimeAssertion = (errors, workflowName, source, jobName, expectedCommand) => {
  const assertionPrefix = 'node scripts/assert-runtime-environment.mjs';
  const assertions = parseWorkflowRunCommands(source, jobName)
    .filter((command) => command.startsWith(assertionPrefix));
  if (assertions.length !== 1 || !expectedCommand.test(assertions[0])) {
    errors.push(
      `${workflowName} ${jobName} must execute exactly one reviewed runtime-environment assertion`,
    );
  }
};

const releaseHostRows = Object.freeze([
  Object.freeze({
    target: 'x86_64-unknown-linux-gnu',
    package_target: 'linux-x64-gnu',
    host: 'ubuntu-latest',
  }),
  Object.freeze({
    target: 'x86_64-pc-windows-msvc',
    package_target: 'win32-x64-msvc',
    host: 'windows-2025',
  }),
  Object.freeze({
    target: 'x86_64-apple-darwin',
    package_target: 'darwin-x64',
    host: 'macos-15-intel',
  }),
  Object.freeze({
    target: 'aarch64-apple-darwin',
    package_target: 'darwin-arm64',
    host: 'macos-15',
  }),
]);

const rustTargetByPackageTarget = Object.freeze({
  'linux-x64-gnu': 'x86_64-unknown-linux-gnu',
  'linux-x64-musl': 'x86_64-unknown-linux-musl',
  'linux-arm64-gnu': 'aarch64-unknown-linux-gnu',
  'linux-arm64-musl': 'aarch64-unknown-linux-musl',
});

const expectedLinuxRuntimeRows = (includeRustTarget) => PLATFORM_PACKAGES
  .filter(({ os }) => os === 'linux')
  .flatMap(({ target, arch, libc }) => SUPPORTED_NODE_MAJORS.map((node) => {
    const runtime = RUNTIME_FLOORS[libc];
    return {
      ...(includeRustTarget ? { target: rustTargetByPackageTarget[target] } : { target }),
      ...(includeRustTarget ? { package_target: target } : {}),
      floor: libc,
      node,
      image: runtime.images[node],
      runtime_platform: `linux/${arch === 'x64' ? 'amd64' : 'arm64'}`,
      host: arch === 'arm64' ? 'ubuntu-24.04-arm' : 'ubuntu-24.04',
    };
  }));

const requireNativeLinuxRunner = (errors, source, jobName) => {
  const job = workflowJobBlock(source, jobName);
  const runners = job.filter((line) => /^    runs-on:/.test(line));
  const commands = parseWorkflowRunCommands(source, jobName);
  const guard = commands.indexOf('case "$RUNNER_ARCH:$NDARX_RUNTIME_PLATFORM" in');
  const docker = commands.findIndex((command) => command.startsWith('docker run '));
  if (
    runners.length !== 1 || runners[0] !== '    runs-on: ${{ matrix.settings.host }}'
    || job.some((line) => /setup-qemu-action/i.test(line))
    || guard < 0 || docker <= guard
    || commands[guard + 1] !== 'X64:linux/amd64|ARM64:linux/arm64) ;;'
    || !/^\*\) .+; exit 1 ;;$/.test(commands[guard + 2])
    || !commands[docker].includes('--platform "$NDARX_RUNTIME_PLATFORM"')
  ) {
    errors.push(`${jobName} must run each Linux image on its native runner architecture`);
  }
};

// macos-15 runs all supported versions in a single job. Count only ordered, executable
// setup/test pairs, never a job name or a comment mentioning a Node version.
const requireMacSequence = (errors, source, jobName, profile) => {
  const body = workflowJobBlock(source, jobName).filter(line => !/^\s*#/.test(line)).join('\n');
  const [header, ...steps] = body.split('\n      - ');
  const ready = steps.findIndex(step => /^\s*id: ready$/m.test(step));
  const commands = parseWorkflowRunCommands(source, jobName);
  // Keep the reviewed release build runtime last.
  const order = [...SUPPORTED_NODE_MAJORS.filter(n => n !== 24), 24];
  const expected = order.map(major =>
    `bash .github/scripts/test-macos-arm64.sh ${profile} ${major}`);
  const buildsBinding = profile === 'debug';
  if (buildsBinding) {
    const [build, upload] = steps.splice(-2);
    if (commands.pop() !== 'bash .github/scripts/build-macos-arm64.sh'
      || !build?.includes('\n        id: arm64_build\n')
      || !build.includes("\n        if: ${{ success() && github.event_name == 'workflow_dispatch' && inputs.release_revision != '' && steps.debug22.outcome == 'success' && steps.debug26.outcome == 'success' && steps.debug24.outcome == 'success' }}\n")
      || !build.includes('\n          REVIEWED_SHA: ${{ inputs.release_revision }}\n')
      || !upload?.includes("\n        if: ${{ success() && steps.arm64_build.outcome == 'success' }}\n")
      || !upload.includes('\n          name: bindings-aarch64-apple-darwin-${{ github.run_id }}-${{ github.run_attempt }}\n')) {
      errors.push('ARM64 binding must follow all successful debug checks in the reviewed release attempt');
    }
  }
  if (!/^    runs-on: macos-15$/m.test(header)
    || /^    strategy:|^\s+(?:- )?continue-on-error:/m.test(body)
    || (body.match(/^\s+(?:- )?if:/gm) ?? []).length !== (2 * (order.length - 1) + (buildsBinding ? 2 : 0))
    || ready < 0 || steps.length !== ready + 1 + expected.length * 2
    || JSON.stringify(commands) !== JSON.stringify(expected)
    || order.some((major, i) => {
      const setup = steps[ready + 1 + 2 * i];
      const test = steps[ready + 2 + 2 * i];
      return !/^        uses: actions\/setup-node@[a-f0-9]{40}(?: #.*)?$/m.test(setup)
        || !setup.includes(`\n          node-version: ${major}\n`)
        || (buildsBinding && !test.includes(`\n        id: debug${major}\n`))
        || !test.trimEnd().endsWith(`\n        run: ${expected[i]}`)
        || (i > 0 && (
          !setup.includes('\n        id: node' + major + '\n')
          || !setup.includes("\n        if: ${{ !cancelled() && steps.ready.outcome == 'success' }}\n")
          || !test.includes("\n        if: ${{ !cancelled() && steps.node" + major + ".outcome == 'success' }}\n")
        ));
    })) {
    errors.push(`${jobName} must run mandatory sequential macOS ARM64 checks for Node ${order.join(', ')}`);
  }
};

/** Validate package metadata and exact source/retained runtime matrix tuples. */
export const validateRuntimeSupportSources = ({
  packageJson,
  releaseWorkflow,
  promotionWorkflow,
  ciWorkflow,
}) => {
  const errors = [];

  if (packageJson.engines?.node !== NODE_ENGINE_RANGE) {
    errors.push(`package.json engines.node must be ${NODE_ENGINE_RANGE}`);
  }

  for (const major of [21, 22, 23, 24, 25, 26, 27]) {
    const expected = SUPPORTED_NODE_MAJORS.includes(major);
    if (nodeVersionSatisfiesContract(`${major}.0.0`) !== expected) {
      errors.push(`Node contract predicate must ${expected ? 'accept' : 'reject'} Node ${major}`);
    }
  }

  const expectedTargets = [
    'darwin-arm64',
    'darwin-x64',
    'linux-arm64-gnu',
    'linux-arm64-musl',
    'linux-x64-gnu',
    'linux-x64-musl',
    'win32-x64-msvc',
  ];
  const actualTargets = PLATFORM_PACKAGES.map(({ target }) => target).sort();
  if (JSON.stringify(actualTargets) !== JSON.stringify(expectedTargets)) {
    errors.push(`native package targets differ from the alpha support matrix: ${actualTargets.join(', ')}`);
  }

  for (const runtime of [RUNTIME_FLOORS.glibc, RUNTIME_FLOORS.musl]) {
    if (
      runtime.family !== 'glibc' && runtime.family !== 'musl'
      || !runtime.versionPrefix
      || !runtime.distro?.id
      || !runtime.distro.versionPrefix
    ) {
      errors.push(`Linux runtime floor ${runtime.minimum} lacks structured assertion metadata`);
    }
  }

  try {
    requireMacSequence(errors, ciWorkflow, 'js-test-macos-arm64', 'debug');
    requireMacSequence(errors, releaseWorkflow, 'test-native-macos-arm64', 'release');
    const expectedCiRows = ['ubuntu-latest', 'windows-2025']
      .flatMap((os) => SUPPORTED_NODE_MAJORS.map((node) => ({ os, node })));
    requireExactRows(
      errors,
      'ci.yml js-test matrix',
      parseWorkflowMatrixRows(ciWorkflow, 'js-test', 'include'),
      expectedCiRows,
    );

    requireExactRows(
      errors,
      'release.yml test-native host matrix',
      parseWorkflowMatrixRows(releaseWorkflow, 'test-native', 'settings'),
      releaseHostRows.filter(({ package_target }) => package_target !== 'darwin-arm64'),
    );
    requireExactRows(
      errors,
      'publish-candidate.yml verify-published host matrix',
      parseWorkflowMatrixRows(promotionWorkflow, 'verify-published', 'settings'),
      releaseHostRows.map(({ package_target, host }) => ({
        target: package_target,
        host: host === 'ubuntu-latest' ? 'ubuntu-24.04' : host,
      })),
    );
    requireExactRows(
      errors,
      'release.yml test-native-linux-runtime matrix',
      parseWorkflowMatrixRows(releaseWorkflow, 'test-native-linux-runtime', 'settings'),
      expectedLinuxRuntimeRows(true),
    );
    requireExactRows(
      errors,
      'publish-candidate.yml verify-published-linux-runtime matrix',
      parseWorkflowMatrixRows(promotionWorkflow, 'verify-published-linux-runtime', 'settings'),
      expectedLinuxRuntimeRows(false),
    );

    requireNativeLinuxRunner(errors, releaseWorkflow, 'test-native-linux-runtime');
    requireNativeLinuxRunner(errors, promotionWorkflow, 'verify-published-linux-runtime');

    const expectedNodeMajors = [...SUPPORTED_NODE_MAJORS];
    for (const job of [
      'test-native',
      'test-packed-wasm',
      'test-temporary-registry',
    ]) {
      const actual = parseWorkflowMatrixValues(releaseWorkflow, job, 'node');
      if (JSON.stringify(actual) !== JSON.stringify(expectedNodeMajors)) {
        errors.push(`release.yml ${job} must test exactly Node ${expectedNodeMajors.join(' and ')}`);
      }
    }
    for (const job of ['verify-published', 'verify-published-wasm']) {
      const actual = parseWorkflowMatrixValues(promotionWorkflow, job, 'node');
      if (JSON.stringify(actual) !== JSON.stringify(expectedNodeMajors)) {
        errors.push(`publish-candidate.yml ${job} must test exactly Node ${expectedNodeMajors.join(' and ')}`);
      }
    }

    requireRuntimeAssertion(
      errors,
      'release.yml',
      releaseWorkflow,
      'test-native',
      /^node scripts\/assert-runtime-environment\.mjs --target "\$\{\{ matrix\.settings\.package_target \}\}"$/,
    );
    requireRuntimeAssertion(
      errors,
      'release.yml',
      releaseWorkflow,
      'test-native-linux-runtime',
      /^node scripts\/assert-runtime-environment\.mjs --target "\$EXPECTED_TARGET" --floor "\$EXPECTED_FLOOR"$/,
    );
    requireRuntimeAssertion(
      errors,
      'publish-candidate.yml',
      promotionWorkflow,
      'verify-published',
      /^node scripts\/assert-runtime-environment\.mjs --target "\$\{\{ matrix\.settings\.target \}\}"$/,
    );
    requireRuntimeAssertion(
      errors,
      'publish-candidate.yml',
      promotionWorkflow,
      'verify-published-linux-runtime',
      /^node scripts\/assert-runtime-environment\.mjs --target "\$EXPECTED_TARGET" --floor "\$EXPECTED_FLOOR" >&2$/,
    );
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
  if (/node-version:\s*(?:25|latest)/.test(`${releaseWorkflow}\n${promotionWorkflow}\n${ciWorkflow}`)) {
    errors.push('workflows must not test or imply an uncontracted future Node major');
  }
  if (/\b(?:windows|macos)-latest\b/.test(`${releaseWorkflow}\n${promotionWorkflow}`)) {
    errors.push('release workflows must use explicit Windows and macOS runner floors');
  }

  return errors;
};

const run = () => {
  const root = resolve(import.meta.dirname, '..');
  const errors = validateRuntimeSupportSources({
    packageJson: JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')),
    releaseWorkflow: readFileSync(resolve(root, '.github/workflows/release.yml'), 'utf8'),
    promotionWorkflow: readFileSync(resolve(root, '.github/workflows/publish-candidate.yml'), 'utf8'),
    ciWorkflow: readFileSync(resolve(root, '.github/workflows/ci.yml'), 'utf8'),
  });
  if (errors.length > 0) {
    for (const error of errors) console.error(`- ${error}`);
    process.exitCode = 1;
    return;
  }
  console.log(
    `Runtime support contract OK: Node ${SUPPORTED_NODE_MAJORS.join('/')} on `
    + `${PLATFORM_PACKAGES.length} native targets; ${RUNTIME_FLOORS.glibc.minimum}; `
    + `${RUNTIME_FLOORS.musl.minimum}; ${RUNTIME_FLOORS.darwin.minimum}; `
    + RUNTIME_FLOORS.windows.minimum,
  );
};

if (process.argv[1] && resolve(process.argv[1]) === modulePath) run();
