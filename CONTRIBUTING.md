# Contributing to ndarx

Start with the [development guide](docs/development.md#clean-setup) to
build the checkout and run a focused test. [The product contract](PRODUCT.md)
defines scope. [The execution queue](plan.md#execution-queue) lists priorities
and [the roadmap](ROADMAP.md) describes release criteria.

## Make a focused change

1. Find the [code that owns the behavior](docs/architecture.md#ownership-map).
   Preserve unrelated local edits and use existing implementations and tools.
2. Keep supported behavior in the `ndarx` contract. Check both adapters
   for observable differences in dtype, layout, errors, ownership and
   backend selection. Keep broader behavior in `ndarx/experimental`.
3. Cover regressions at the lowest useful layer and at the public boundary.
   Follow the [compatibility policy](docs/compatibility.md) when changing
   supported behavior. Every parity claim needs direct, mapped evidence.
4. **Update the owning developer documentation with every code change.**
   Regenerate affected fixtures and reports from their
   [sources](docs/validation-dependency-map.md#required-update-sequence).
   Never hand-edit generated bindings, distributions or inventories.

## Verify and hand off

Run the [required checks](docs/development.md#required-local-checks)
and the relevant [checks by change](docs/development.md#checks-by-change).
For benchmarks use one-shot mode, such as `npm run bench:elementwise` or
`npx vitest bench --run <suite>`. Keep compiled JavaScript and source maps
out of the benchmark source directory. Follow the
[benchmarking guide](docs/benchmarking.md) before interpreting results.

Explain the problem, the change, remaining risks, commands run, backends
tested and any evidence still missing. Mention updated documentation and
compatibility records. Ordinary contributions do not include publication,
release creation or credential changes. Report vulnerabilities privately
following [SECURITY.md](SECURITY.md).
