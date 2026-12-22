// Mounted in an isolated Linux container. Exercise two HTTP requests in
// the same warm runtime, including recovery after an invalid query.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

const [platform, tier, major, revision] = process.argv.slice(2);
assert.equal(process.versions.node.split('.')[0], major);
assert.equal(process.arch, 'x64');
const lambda = platform === 'lambda';
const port = Number(process.env.PORT ?? 8080);
const url = lambda ? 'http://127.0.0.1:8080/2015-03-31/functions/function/invocations'
  : 'http://127.0.0.1:' + port + '/';
let server, emulator;
try {
  if (lambda) {
    emulator = spawn('/lambda-entrypoint.sh', ['index.handler'], { stdio: ['ignore','ignore','inherit'] });
    await once(emulator, 'spawn');
  } else {
    const { handler } = await import('./index.mjs');
    server = createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      res.end(JSON.stringify(await handler(JSON.parse(body))));
    });
    server.listen(port, '0.0.0.0');
    await once(server, 'listening');
  }
  async function invoke(query) {
    for (let i = 0; ; ++i) {
      try {
        const res = await fetch(url, { method: 'POST', body: JSON.stringify({query}),
          headers: {'content-type':'application/json'}, signal: AbortSignal.timeout(15000) });
        assert.equal(res.status, 200);
        return await res.json();
      } catch (error) {
        // A refused connection precedes delivery. Never repeat a received request.
        if (!lambda || error.cause?.code !== 'ECONNREFUSED' || i >= 50 || emulator.exitCode !== null) throw error;
        await delay(100);
      }
    }
  }
  assert.deepEqual(await invoke([]), { error: 'INVALID' });
  const { scores, runtime } = await invoke([1,-1,2]);
  assert.deepEqual(scores, [5,11]);
  assert.equal(runtime.package.buildIdentity, revision);
  assert.equal(runtime.backend.tier, tier);
  assert.equal(runtime.platform.target, 'linux-x64-gnu');
  assert.equal(runtime.runtime.node, process.version);
  console.log(JSON.stringify({platform, tier, node: process.version, revision,
    glibc:process.report.getReport().header.glibcVersionRuntime, scores}));
} finally {
  server?.close();
  emulator?.kill('SIGKILL');
}
