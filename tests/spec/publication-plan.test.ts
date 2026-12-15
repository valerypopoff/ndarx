import { createServer } from 'node:http';
import { once } from 'node:events';
import { describe, expect, it, vi } from 'vitest';

import { PLATFORM_PACKAGES } from '../../scripts/package-contract.mjs';
import { planPublication } from '../../scripts/publication-plan.mjs';
import { createRegistryClient } from '../../scripts/verify-published-release.mjs';

const first = '0.1.0-alpha.1';
const later = '0.1.0-alpha.2';
const names = [...PLATFORM_PACKAGES.map(p => 'ndarx-' + p.target), 'ndarx'];
const packages = names.map(name => ({ name, integrity: 'sha512-' + name }));
const root = packages.at(-1)!;
const document = (name: string, version = first, tags: Record<string, string> = { next: version }) => ({
  name,
  'dist-tags': tags,
  versions: { [version]: { name, version, dist: { integrity: 'sha512-' + name } } },
});
const missing = () => Response.json({ error: 'Not found' }, { status: 404 });
const options = (registry: unknown, bootstrapSession = 'resume') => ({
  registry, bootstrapSession, version: first, npmTag: 'next', authorityMode: 'bootstrap',
});

describe('publication registry planning', () => {
  it('reads next-only package metadata over HTTP without resolving latest or requesting a version', async () => {
    const paths: string[] = [];
    const server = createServer((req, res) => {
      paths.push(req.method + ' ' + req.url);
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(document(root.name)));
    });
    server.listen(0, '127.0.0.1');
    try {
      await once(server, 'listening');
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('missing loopback port');
      const registry = createRegistryClient({ registryUrl: 'http://127.0.0.1:' + address.port });
      expect(await planPublication([root], options(registry))).toEqual([{ action: 'skip', entry: root }]);
      expect(await planPublication([root], {
        registry, version: later, npmTag: 'next', authorityMode: 'oidc',
      })).toEqual([{ action: 'publish', entry: root }]);
      expect(paths).toEqual(['GET /ndarx', 'GET /ndarx']);
    } finally {
      server.close();
    }
  });

  it('recovers at every platform boundary including an already published root', async () => {
    for (let count = 0; count <= packages.length; count++) {
      const fetchImpl = vi.fn(async (url: URL) => {
        const name = url.pathname.slice(1);
        return names.indexOf(name) < count ? Response.json(document(name)) : missing();
      });
      const registry = createRegistryClient({ fetchImpl });
      const plan = await planPublication(packages, options(registry, count ? 'resume' : 'start'));
      expect(plan).toEqual(packages.map((entry, i) => ({ entry, action: i < count ? 'skip' : 'publish' })));
      expect(fetchImpl).toHaveBeenCalledTimes(8);
      await expect(planPublication(packages, options(registry, count ? 'start' : 'resume'))).rejects.toThrow();
    }
  });

  it('repairs platforms before root and distinguishes a missing tag from a missing version', async () => {
    const registry = createRegistryClient({ fetchImpl: async (url: URL) =>
      url.pathname === '/ndarx' ? missing() : Response.json(document(url.pathname.slice(1), first, {})) });
    expect(await planPublication(packages, options(registry))).toEqual(
      packages.map(entry => ({ entry, action: entry === root ? 'publish' : 'retag' })),
    );
    const other = createRegistryClient({ fetchImpl: async () => Response.json(document('ndarx', '0.0.1', {})) });
    for (const session of ['resume', 'start']) {
      await expect(planPublication([root], options(other, session))).rejects.toThrow();
    }
  });

  it('stops on a conflicting final archive, a newer shared tag or an absent OIDC package', async () => {
    const registry = createRegistryClient({ fetchImpl: async (url: URL) => Response.json(document(url.pathname.slice(1))) });
    const conflict = [...packages.slice(0, -1), { ...root, integrity: 'different' }];
    await expect(planPublication(conflict, options(registry))).rejects.toThrow(/overwrite ndarx@/);
    const newer = createRegistryClient({ fetchImpl: async () => Response.json(document(root.name, later)) });
    await expect(planPublication([root], options(newer))).rejects.toThrow(/backward/);
    await expect(planPublication([root], {
      registry: createRegistryClient({ fetchImpl: missing }), version: later, npmTag: 'next', authorityMode: 'oidc',
    })).rejects.toThrow(/existing package/);
  });

  it('rejects malformed and inconsistent metadata instead of planning a write', async () => {
    const good = document(root.name);
    for (const bad of [
      null, {}, [], { ...good, name: 'other' }, { ...good, versions: {} },
      { ...good, 'dist-tags': [] }, { ...good, 'dist-tags': { next: 5 } },
      { ...good, 'dist-tags': { next: later } }, { ...good, time: { unpublished: {} } },
      { ...good, versions: { [first]: { ...good.versions[first], dist: {} } } },
      { ...good, versions: { [first]: { ...good.versions[first], name: 'other' } } },
    ]) {
      const registry = createRegistryClient({ fetchImpl: async () => Response.json(bad) });
      await expect(planPublication([root], options(registry))).rejects.toThrow();
    }
  });

  it('rejects invalid published versions even when the candidate is missing', async () => {
    const bad = { ...document(root.name), versions: { [first]: {} }, 'dist-tags': {} };
    const registry = createRegistryClient({ fetchImpl: async () => Response.json(bad) });
    await expect(planPublication([root], {
      registry, version: later, npmTag: 'next', authorityMode: 'oidc',
    })).rejects.toThrow(/metadata/);
  });

  it('only treats a registry package-not-found response as absence during bootstrap', async () => {
    for (const fetchImpl of [
      async () => new Response(''),
      async () => new Response('gateway 404', { status: 404 }),
      async () => Response.json({ ...document(root.name), error: 'Not found' }, { status: 404 }),
      async () => Response.json({ error: 'wrong endpoint' }, { status: 404 }),
      async () => Response.json({ error: 'Not found' }, { status: 403 }),
      async () => new Response('E404', { status: 503 }),
      async () => { throw new Error('offline'); },
    ]) {
      const registry = createRegistryClient({ fetchImpl });
      await expect(planPublication([root], options(registry, 'start'))).rejects.toThrow();
    }
    const registry = createRegistryClient({ fetchImpl: missing });
    await expect(registry.getPackageMetadata('ndarx')).rejects.toThrow(/404/);
  });
});
