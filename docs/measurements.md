# Measured size and performance

Measurements were performed on 2026-11-26 using Node.js **26.13.1**, V8 **14.6.202.34-node.40**, on an **Apple M2 Pro**, **10 logical CPUs**, **32 GiB RAM**, Darwin **27.2.0**, ARM64. The metadata snapshot is Google libphonenumber **v9.0.44**, pinned to commit `2a2aee91ebd03897a1d3894692b3e553bff35944`.

Results describe this machine and these inputs. They are observations, not throughput guarantees. No competing-library speed or size comparison is claimed.

## Real browser bundles

`npm run measure` uses **esbuild 0.27.0**, with bundling, tree shaking and minification enabled, `platform: 'browser'`, `format: 'esm'`, and `target: 'esnext'`. Exported parser objects remain reachable, so the build cannot remove the functionality being measured. gzip uses level 9; Brotli uses quality 11. All values below are **bytes**.

| Entry | Reachable source | Minified bundle | gzip | Brotli | Country/plan modules |
| --- | ---: | ---: | ---: | ---: | ---: |
| Core, without country rules | 26,778 | 16,209 | 5,731 | 4,854 | 0 |
| Core + Austria | 31,545 | 20,387 | 6,776 | 5,812 | 1 |
| Core + DACH | 41,579 | 29,473 | 8,184 | 7,050 | 3 |
| `/all`, worldwide | 1,095,987 | 979,261 | 108,537 | 56,249 | 254 |
| `/input`, extension only | 12,276 | 5,770 | 2,355 | 2,136 | 0 |
| `/extract`, extension only | 6,686 | 3,204 | 1,537 | 1,369 | 0 |

Reachable source is the sum of each unique imported source file before bundling; the synthetic entry string is excluded. Extension-only rows contain the extension's own dependencies and require a separately supplied parser. Austria and DACH rows include both the parser and their country modules. Shared-code peer routing rules and common provenance are included in these measured inputs. The core includes a small calling-code routing index; it imports no country numbering-plan rules.

The actual esbuild import graphs prove that Austria includes exactly `countries/AT.js`, DACH includes exactly AT/DE/CH, and neither reaches `data/all.js`. The worldwide row includes all 254 geographic and non-geographic plan modules. The measurement script asserts these boundaries. It also checks for Node-specific imports in all bundled inputs.

`reports/sizes.json` retains byte counts, SHA-256 bundle hashes and complete input paths. Actual bundles and esbuild metafiles are stored under `reports/bundles/`. They can be inspected independently of this table. Compression sizes refer to generated bundles, not npm tarball size or an HTTP server's compression configuration.

## Benchmarks

`npm run benchmark` loads the full parser and rotates through **46 valid upstream example numbers** from **16 countries**: AR, AT, AU, BR, CA, CH, DE, FR, GB, IN, IT, JP, MX, NZ, US and ZA. It selects up to three documented type examples per country. National parsing uses the corresponding country context. Formatting operates on already parsed values. Extraction rotates six short texts containing two phone numbers each. Input formatting pastes the varying international examples into an empty state.

Each scenario receives **1,000 warm-up operations**, followed by **five repeats of 5,000 operations**. The table reports the median elapsed repeat, converted to operations per second and microseconds per operation. Browser checks, builds and tests had completed before this benchmark run. Repeated identical parsing is reported separately; the varied-input scenarios do not rely exclusively on one repeated input. Parsed results are not memoized. A checksum consumes operation results to make the work observable.

| Operation | Operations/second | Microseconds/operation |
| --- | ---: | ---: |
| International parsing, varied examples | 290,507 | 3.44 |
| National parsing, varied examples | 373,216 | 2.68 |
| Strict validation | 212,207 | 4.71 |
| Possible-length validation | 327,131 | 3.06 |
| International formatting | 226,378 | 4.42 |
| Extraction, two-number text | 71,260 | 14.03 |
| Parsing, repeated identical example | 458,101 | 2.18 |
| Input formatting, paste | 86,573 | 11.55 |

An extraction operation is an entire two-number text, not one match. Input formatting includes parsing and possible-length validation. These cases therefore measure different amounts of work and should not be compared as interchangeable operations.

`reports/benchmarks.json` retains the exact input strings and extraction texts, all five timings, runtime and hardware information, metadata provenance, source SHA-256 hashes, and the checksum. Re-running the benchmark overwrites that report with a new real measurement. Environment variables `BENCH_WARMUP`, `BENCH_ITERATIONS`, and `BENCH_REPEATS` accept positive integers to increase the run length.

## Package verification

`npm run package:verify` creates a real tarball under `artifacts/`, installs it into a fresh temporary consumer, imports every country/plan subpath and every public entry, runs API smoke checks, verifies declarations with TypeScript, and confirms the absence of runtime, peer and optional dependencies. It removes the temporary consumer and retains tarball size, SHA-256 and outcomes in `reports/package.json`. Package size varies with documentation changes; use the latest package report for the final tarball size.

## Reproduce

```sh
npm ci
npm run measure
npm run benchmark
npm run package:verify
```

Run the benchmark separately from CPU-intensive work. Development dependencies are used solely for real bundler, type and browser verification; they are not required by the published library.
