#!/usr/bin/env node

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ignoredDirectories = new Set([
  '.git',
  'coverage',
  'dist',
  'node_modules',
  'target',
  'wasm-dist',
]);

const toRepoPath = (path) => relative(repoRoot, path).split(sep).join('/');

function walkMarkdown(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    // Local benchmark evidence can contain historical source/documentation
    // snapshots. Exclude only this repository-relative tree, not every `local`.
    if (entry.isDirectory() && (ignoredDirectories.has(entry.name)
        || toRepoPath(path) === 'benchmarks/reports/local')) continue;
    if (entry.isDirectory()) files.push(...walkMarkdown(path));
    else if (entry.isFile() && extname(entry.name).toLowerCase() === '.md') files.push(path);
  }
  return files;
}

function stripCodeBlocks(markdown) {
  const lines = markdown.split(/\r?\n/);
  let fence = null;
  return lines.map((line) => {
    const match = line.match(/^\s*(```+|~~~+)/);
    if (match) {
      const marker = match[1][0];
      fence = fence === null ? marker : (fence === marker ? null : fence);
      return '';
    }
    return fence === null ? line : '';
  }).join('\n');
}

function githubBaseSlug(heading) {
  return heading
    .trim()
    .toLowerCase()
    .replace(/<[^>]*>/g, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[`*_~]/g, '')
    .replace(/[\p{P}\p{S}]/gu, (character) => (
      character === '-' || character === '_' ? character : ''
    ))
    .replace(/\s/g, '-');
}

function headingAnchors(markdown) {
  const anchors = new Set();
  const occurrences = new Map();
  for (const line of stripCodeBlocks(markdown).split(/\r?\n/)) {
    const match = line.match(/^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$/);
    if (!match) continue;
    const base = githubBaseSlug(match[1]);
    const count = occurrences.get(base) ?? 0;
    occurrences.set(base, count + 1);
    anchors.add(count === 0 ? base : `${base}-${count}`);
  }
  return anchors;
}

function extractTargets(markdown) {
  const text = stripCodeBlocks(markdown);
  const targets = [];
  const inline = /!?\[[^\]]*\]\(\s*(<[^>]+>|[^\s)]+)(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g;
  const reference = /^\s*\[[^\]]+\]:\s*(<[^>]+>|\S+)/gm;
  for (const expression of [inline, reference]) {
    for (const match of text.matchAll(expression)) {
      targets.push({ target: match[1], line: text.slice(0, match.index).split('\n').length });
    }
  }
  return targets;
}

function exactCaseExists(path) {
  const absolute = resolve(path);
  if (!existsSync(absolute)) return false;

  const rel = relative(repoRoot, absolute);
  if (rel === '' || rel.startsWith(`..${sep}`) || rel === '..') return true;

  let cursor = repoRoot;
  for (const part of rel.split(sep)) {
    const names = readdirSync(cursor);
    if (!names.includes(part)) return false;
    cursor = resolve(cursor, part);
  }
  return true;
}

function parseTarget(rawTarget) {
  let target = rawTarget.startsWith('<') && rawTarget.endsWith('>')
    ? rawTarget.slice(1, -1)
    : rawTarget;
  try {
    target = decodeURI(target);
  } catch {
    return { error: `invalid URL encoding in ${rawTarget}` };
  }

  const hashIndex = target.indexOf('#');
  const fragment = hashIndex >= 0 ? target.slice(hashIndex + 1) : '';
  const withoutFragment = hashIndex >= 0 ? target.slice(0, hashIndex) : target;
  const queryIndex = withoutFragment.indexOf('?');
  const path = queryIndex >= 0 ? withoutFragment.slice(0, queryIndex) : withoutFragment;
  return { path, fragment };
}

// The root README also ships in the npm archive. Check its repository
// links against this source tree even before it reaches the default branch.
const repositoryLinks = [
  'https://github.com/valerypopoff/ndarx/blob/9dfb18d9ca3d6daf3f0d3afdfb7d8936e1c24c35/',
  'https://github.com/valerypopoff/ndarx/blob/1074a92a415c58ad56cc55f4303846663829f334/',
  'https://github.com/valerypopoff/ndarx/blob/ade065211d6e251abce4ca34f889d126acd4059e/',
  'https://github.com/valerypopoff/ndarx/blob/codex/beta1-rehearsal/',
  'https://github.com/valerypopoff/ndarx/blob/690956664f38c9fe81a90d8aee1d7a212d612041/',
];
const markdownFiles = walkMarkdown(repoRoot).sort();
const markdownCache = new Map();
const anchorCache = new Map();
const failures = [];
let checkedLinks = 0;

for (const source of markdownFiles) {
  const markdown = readFileSync(source, 'utf8');
  markdownCache.set(source, markdown);

  for (const { target, line } of extractTargets(markdown)) {
    const repositoryLink = toRepoPath(source) === 'README.md' && repositoryLinks.find(prefix => target.startsWith(prefix));
    const local = repositoryLink
      ? target.slice(repositoryLink.length)
      : target;
    if (/^[a-z][a-z\d+.-]*:/i.test(local) || local.startsWith('//')) continue;
    const parsed = parseTarget(local);
    if (parsed.error) {
      failures.push(`${toRepoPath(source)}:${line}: ${parsed.error}`);
      continue;
    }

    const destination = parsed.path === ''
      ? source
      : resolve(dirname(source), parsed.path);
    checkedLinks += 1;

    const destinationRelative = relative(repoRoot, destination);
    if (destinationRelative === '..' || destinationRelative.startsWith(`..${sep}`)) {
      failures.push(`${toRepoPath(source)}:${line}: local target leaves the repository: ${target}`);
      continue;
    }

    if (!exactCaseExists(destination)) {
      failures.push(
        `${toRepoPath(source)}:${line}: missing or case-mismatched target ${target}`,
      );
      continue;
    }

    if (!parsed.fragment || statSync(destination).isDirectory()) continue;
    if (extname(destination).toLowerCase() !== '.md') continue;

    let anchors = anchorCache.get(destination);
    if (!anchors) {
      const destinationMarkdown = markdownCache.get(destination)
        ?? readFileSync(destination, 'utf8');
      anchors = headingAnchors(destinationMarkdown);
      anchorCache.set(destination, anchors);
    }
    if (!anchors.has(parsed.fragment.toLowerCase())) {
      failures.push(
        `${toRepoPath(source)}:${line}: missing Markdown anchor #${parsed.fragment} in ${toRepoPath(destination)}`,
      );
    }
  }
}

if (failures.length > 0) {
  console.error(`Documentation link check failed (${failures.length} problem${failures.length === 1 ? '' : 's'}):`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`Documentation links OK: ${checkedLinks} local links across ${markdownFiles.length} Markdown files.`);
}
