# ndarx Windows preview feedback

This private exercise uses the Windows x64 build at
`6f8c108ca83ceb7346e502b91f6f0d14b3205e5a`. Use disposable data.
Production use, public npm installation and speed guarantees are outside
this preview. The runner writes local files. It submits no feedback.

## Before installing

Use Windows 11 24H2 or Windows Server 2025 or newer on an x64 CPU, with
x64 Node 22 or 24 and its bundled npm. The Windows processor checks require
SSE3 and CMPXCHG16B. They screen for known build requirements. Actual
compatibility still needs a successful run on your machine.

Compare the outer ZIP's SHA-256 against the digest supplied separately.
Use `Get-FileHash -Algorithm SHA256` in PowerShell. Stop if it differs.
Extract into a fresh folder outside any project. Keep the inner ZIP intact.
Only run code you trust. You can run the preflight with just `run.mjs`
before receiving the archives.

```powershell
node .\run.mjs preflight
```

Expect Windows build 26100 or newer, architecture 9 (x64), both feature
flags true and your Node and npm versions. If Windows policy prevents
the processor query, report that. Leave those policies in place.

## Try the supplied tasks

From the extracted folder, choose a new output directory with a short path.
Use a clean shell without Node preloads, forced Wasm or exposed GC.

```powershell
node .\run.mjs run .\trial
Get-Content .\trial\feedback.json
```

The runner verifies the ZIP and every manifest entry before installation.
It uses the two local archives and `npm ci` with install scripts, optional
dependencies, audit and funding requests disabled. npm may contact your
configured registry for locked dependencies. Add `--offline` if your npm
cache already contains them. The kit needs no compiler, Python or checkout.

Expect `status` of `passed`, native CommonJS and ESM imports, 74 tests
with zero skips, and two native CSV results. Each precision runs three
iterations on 250,000 synthetic rows and eight channels. The worker checks
statistics and all 64 correlations against an independent calculation.
The maximum error as a fraction of the budget should be below one.
Peak RSS is sampled process memory in bytes. Elapsed times are in ms.

The default suite includes small persistent batch tests. For an optional
heavier exercise, use a **new** directory and add `--soak`. This runs
the default checks followed by 100 jobs per precision with one worker
per precision. Allow at least 1 GiB of free memory. A sampled peak at
1 GiB or warm growth at 128 MiB stops that schedule. An empty `batch`
array on the default run means those long schedules were omitted.

On failure, keep the failed directory and note the stage. Inspect
`private-error.txt` locally. Do not send raw errors, paths, credentials,
logs or data. A failed native load needs investigation. Large repeated
jobs require native. Do not force a fallback to make the checks pass.

## Try a task of your own

Record your expected result, tolerance, latency and memory needs in a
copy of FEEDBACK.md before running. Work in `trial\consumer`. Use the
installed `ndarx` root API from your own Node program. Start with a small
representative input and an independent reference such as a hand calculation
or existing implementation. Include repeats if they matter to your task.
For examples see `trial\consumer\README.md` and
`trial\consumer\batch-preprocessing\README.md`. Check the actual worker
backend for worker jobs. Keep private inputs and outputs on your machine.

Review `feedback.json` and your answers before sharing them through the
agreed private channel. A successful example run alone cannot establish
that ndarx works for your task.

## Change versions or uninstall

Keep the previous project. Run each kit in a fresh directory and switch
only after checking its revision and results. Switch back to the previous
directory to roll back. Both local candidates use version 0.1.0-alpha.1.
Their archives and examples must stay separate. From the disposable
consumer directory, uninstall with
`npm uninstall --ignore-scripts --no-audit --no-fund ndarx ndarx-win32-x64-msvc`.
Check `npm ls --depth=0` and keep your work and reports separately.
