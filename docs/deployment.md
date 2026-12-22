# Deploy a Node service

Start from a [standalone app](getting-started.md#run-outside-the-checkout)
with a working local install. The [example handler](../examples/deployment/handler.ts)
keeps a Float32 feature matrix resident. It accepts `{"query":[1,-1,2]}`
and returns scores `[5,11]` and diagnostic metadata. Keep diagnostics
in startup logs in a real service.

## Bundle the application

Run this from a built checkout. The example uses the esbuild version
in the development lockfile. Keep the package [external](https://esbuild.github.io/api/#external)
so Node resolves the native binding and Wasm file from their installed locations.

```sh
npx --no-install esbuild examples/deployment/handler.ts --bundle --platform=node --target=node22 --external:ndarx --format=esm --outfile=target/service/index.mjs
npx --no-install esbuild examples/deployment/handler.ts --bundle --platform=node --target=node22 --external:ndarx --format=cjs --outfile=target/service/index.cjs
```

Copy **one** output next to the app's installed `node_modules`. From that
app run the following command, substituting `index.cjs` for CommonJS.

```sh
node --input-type=module -e "import {handler} from './index.mjs'; console.log(await handler({query:[1,-1,2]}))"
```

- Install for the target OS, architecture and Linux libc. Retain the root,
  its runtime dependencies and, for native execution, the matching optional
  addon. An install on Windows cannot provide the correct Linux binary by default.
  Check the [runtime floors](runtime-support.md#native-targets-and-floors).
- Set the example's `REQUIRE_NATIVE=1` at process startup when fallback
  would be too slow. A Wasm-only installation must fail that startup check.
  Otherwise inspect `showRuntime().backend.tier` and compare
  `showRuntime().package.buildIdentity` with the revision you deployed.
- Keep heavy synchronous work off request threads. See the
  [worker example](getting-started.md#search-embeddings-off-the-event-loop).
  Budget per-worker memory and measure first use as well as warm requests.

The original [bundle comparison](developer-fit-beta.md#deployment-surprise)
found that ordinary inlining could build successfully and fail at runtime.
`npm run test:app` now runs both formats **after relocation**, verifies
backend identity and checks recovery after a bad query. The first two
checks in [developer setup](development.md#deployment-and-lookup-checks)
cover both tiers.

## Local container checks

For an [AWS Lambda Node image](https://docs.aws.amazon.com/lambda/latest/dg/nodejs-image.html)
put the ESM file and dependencies under `/var/task` and use `index.handler`.
For an HTTP container, listen on `0.0.0.0` at the supplied `PORT` and pass
the parsed body to the handler. The [probe](../scripts/serverless-probe.mjs)
is a local test client and minimal listener, unsuitable for public traffic.

On 23 December the local x64 Linux checks used the **unsigned 1074a92
archives** and the checkout's bundled handler. All 12 cases verified
the Node version, target, revision, backend, invalid request and then a
valid answer in the same runtime. The checks ran with read-only filesystems,
temporary `/tmp` and no external network.

| Local host | glibc | Node 22.24.0 | Node 24.24.0 | Node 26.15.1 |
|---|---|---|---|---|
| AWS Lambda base image with its runtime emulator | 2.34 | native + Wasm | native + Wasm | native + Wasm |
| Debian Node container with HTTP on port 8080 | 2.36 | native + Wasm | native + Wasm | native + Wasm |

These tests cover container packaging and invocation. They do not measure
cloud cold starts, ZIP packaging, remote service limits, concurrency,
provider availability or ARM64. Lambda's glibc is below the declared
2.36 floor. Keep the existing support contract. No live service was deployed.

To reproduce with Docker, cached runtime dependencies, matching clean source
and independently approved local archives, run from this checkout

```sh
npm run test:serverless -- target/qship/audited/release-packages be6d6c38af0743f205b2a9a0a34f2ca626d7fbb1db1c062a9975793dc778777d target/qship/audited
```

The [runner](../scripts/check-serverless.mjs) verifies the archive set,
uses digest-pinned images, installs the root offline with optional dependencies
omitted and stages the verified Linux addon only for the native test.
Docker may need to fetch missing public images. Platform selection by npm is
covered separately in the [retained install matrix](development.md#release-progress).
