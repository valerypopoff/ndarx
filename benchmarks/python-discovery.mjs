/** Probe candidates in preference order and stop at the first validated runtime. */
export function discoverPythonCommand(commands, { probe, preflightProblems, platform }) {
  const candidates = [];
  const seenExecutables = new Set();
  for (const command of commands) {
    const result = probe(command.executable, command.args);
    if (result) {
      const executableKey = platform === 'win32'
        ? String(result.executable).toLowerCase()
        : String(result.executable);
      if (seenExecutables.has(executableKey)) continue;
      seenExecutables.add(executableKey);
    }
    const candidate = {
      ...command,
      probe: result,
      problems: preflightProblems(result),
    };
    candidates.push(candidate);
    if (candidate.problems.length === 0) {
      return { candidates, ready: candidate, installTarget: candidate };
    }
  }
  return {
    candidates,
    ready: null,
    installTarget: candidates.find((candidate) => /^3\.12(?:\.|$)/.test(candidate.probe?.python || ''))
      || candidates.find((candidate) => candidate.probe)
      || null,
  };
}
