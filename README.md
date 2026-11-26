# parse-phone-number

Parse, normalize, validate, format and find phone numbers offline, with explicit results and composable country packages. Native JavaScript ES modules, complete versioned numbering-plan data, and **zero runtime dependencies**.

Structural validity never proves that a number is assigned, reachable, owned by a person, or safe to contact.

## Installation and runtime

This checkout prepares **`@oliverj/parse-phone-number` 0.1.0** for publication. Build and verify a fresh scoped artifact before installing it locally:

```sh
npm run package:verify
npm install ./artifacts/oliverj-parse-phone-number-0.1.0.tgz
```

Node.js **26.0.0 or later**. Native ESM only; use `import`. Browsers must support the adopted ECMAScript 2026 `Map.prototype.getOrInsertComputed` method; there is no polyfill or legacy build. See the [tested compatibility matrix](docs/compatibility.md).

## Start with individual countries

```js
import { createPhoneParser } from '@oliverj/parse-phone-number'
import AT from '@oliverj/parse-phone-number/countries/AT'
import DE from '@oliverj/parse-phone-number/countries/DE'
import CH from '@oliverj/parse-phone-number/countries/CH'

const phone = createPhoneParser({ countries: [AT, DE, CH] })
// Google's documented Austrian mobile example, not a reachability claim.
const result = phone.parse('0664 123456', { defaultCountry: 'AT' })
if (result.ok) {
  console.log(result.value.number) // +43664123456
  console.log(phone.validate(result.value).status) // valid
}
```

The root imports no country rules, input helpers or extraction code. It includes a small calling-code index so it can distinguish an invalid code from an unloaded plan. Instances have independent immutable metadata; no global country registration is required. Country packages retain complete rules, with peer allocation records for shared calling codes.

## Start with all plans

```js
import {
  parsePhoneNumber,
  parsePhoneNumberOrThrow,
  validatePhoneNumber,
  formatPhoneNumber
} from '@oliverj/parse-phone-number/all'

const parsed = parsePhoneNumberOrThrow('+43 664 123456')
console.log(formatPhoneNumber(parsed, { format: 'tel' })) // tel:+43664123456
console.log(validatePhoneNumber(parsed).status) // valid
console.log(parsePhoneNumber('abc').error.code) // NOT_A_PHONE_NUMBER
```

Factory and `/all` use exactly the same implementation. Only loaded coverage differs: 245 geographic regions and nine nongeographic plans in the bundled snapshot.

## Parsing and validation

`parse()` processes the **entire input** and returns `{ ok: true, value, diagnostics }` or `{ ok: false, error: { code, details }, diagnostics }`. A parse success only means that the digits and numbering plan can be interpreted. Short, long or unallocated numbers may parse successfully.

`parseOrThrow()` returns the same `PhoneNumber` on success and throws `PhoneParseError` with the identical `code`, `details` and `diagnostics` on failure. Ordinary invalid user input does not throw from `parse()` or `validate()`. Invalid configuration and programmer errors remain exceptions.

```js
phone.parse('+43100').ok // true
phone.validate('+43100').status // invalid: too short

const validation = phone.validate('+43664123456', {
  profile: 'strict', // default
  allowedCountries: ['AT'],
  allowedTypes: ['mobile']
})
console.log(validation.checks) // syntax, length, numberingPlan, policy
console.log(validation.metadata) // source, version, coverage
```

| Profile or status | Meaning |
| --- | --- |
| `possible` | Interpretable structure and possible national length, including the E.164 maximum. Does not check allocation patterns. |
| `strict` | `possible` plus complete general and number-type allocation rules. The default in every entry point. |
| `valid` | Every required check for the selected profile and supplied policy passed. |
| `invalid` | At least one required check definitely failed. |
| `unknown` | No confirmed failure, but a required check cannot be completed. |
| `not_checked` | A check was not required or cannot be reached after interpretation failed. |

Missing country/type rules never silently downgrade strict validation. Known failures, such as exceeding 15 global digits, still produce `invalid` even if country resolution is unavailable. `allowedCountries`, `allowedTypes` and `requireCanonical` are application policy and appear separately from plan validity. An ambiguous type only satisfies `allowedTypes` if every matching type is allowed; otherwise policy is `unknown` when some matches are allowed. `canonicalInput` describes original spelling, while `number` contains normalized international digits. Use `requireCanonical: true` to require unchanged E.164 input without separators or extension.

## Errors and diagnostics

```js
const failure = phone.parse('664123456')
// { ok: false, error: { code: 'COUNTRY_REQUIRED', details: {} }, diagnostics: [] }

const national = phone.parse('0664 123456', { defaultCountry: 'AT' })
// Diagnostics include SEPARATORS_REMOVED and NATIONAL_PREFIX_REMOVED.
```

Error codes include `INVALID_INPUT_TYPE`, `EMPTY_INPUT`, `NOT_A_PHONE_NUMBER`, `INVALID_CALLING_CODE`, `COUNTRY_REQUIRED`, `COUNTRY_NOT_LOADED`, `AMBIGUOUS_COUNTRY` and `INVALID_EXTENSION`. Validation reasons include `TOO_SHORT`, `TOO_LONG`, `INVALID_LENGTH`, `INVALID_NUMBER_PATTERN`, `VALIDATION_RULES_UNAVAILABLE`, `COUNTRY_NOT_ALLOWED`, `NUMBER_TYPE_NOT_ALLOWED`, `AMBIGUOUS_NUMBER_TYPE` and `NON_CANONICAL_INPUT`. See the [complete API and error contract](docs/library.md).

Types are `{ status: 'known' | 'ambiguous' | 'unknown', types }`. An unknown type distinguishes unavailable rules (`TYPE_RULES_UNAVAILABLE`) from no matching type (`NO_TYPE_MATCH`). A shared international range that cannot identify one region returns `AMBIGUOUS_COUNTRY`; import order never resolves it. National context can identify a region's shared service range. An explicit international calling code always takes precedence over `defaultCountry`.

## Formatting and extensions

```js
const number = phone.parseOrThrow('+43 664 123456 ext. 42')
phone.format(number, { format: 'national' })       // 0664 123456 ext. 42
phone.format(number, { format: 'international' }) // +43 664 123456 ext. 42
phone.format(number, { format: 'E.164' })          // +43664123456
phone.format(number, { format: 'tel' })           // tel:+43664123456;ext=42
```

Extensions are separate strings; E.164 excludes them. Italian leading zeros are retained. Nongeographic numbers have a `numberingPlan`, for example `001-800`, without an ISO `country`: import `@oliverj/parse-phone-number/countries/001-800` for a subset. Prefix transforms follow pinned plan rules and are reported in diagnostics. No plus sign or missing subscriber digits are guessed.

Supported digits are ASCII, Arabic-Indic, Extended Arabic-Indic, Devanagari and fullwidth decimal digits. Other digit scripts and vanity letters are rejected. `tel:` URIs with global numbers and `;ext=` are supported. Local `phone-context` scopes need an explicit application mapping; they are not inherently dialable prefixes ([RFC 3966](https://www.rfc-editor.org/rfc/rfc3966#section-5.1.5)):

```js
import US from '@oliverj/parse-phone-number/countries/US'
const local = createPhoneParser({
  countries: [US],
  phoneContexts: { '+1-213': '+1213' } // Explicit known local dialing-plan mapping.
})
local.parse('tel:5551234;phone-context=+1-213') // +12135551234
```

Unmapped numeric/domain contexts return `UNSUPPORTED_PHONE_CONTEXT`; malformed URIs return `INVALID_TEL_URI`. URI subaddresses and unknown parameters are explicitly unsupported. Repeated calls are stateless.

## Input editing

```js
import { editPhoneInput } from '@oliverj/parse-phone-number/input'

const next = editPhoneInput(phone,
  { value: '0664 123456', selectionStart: 4, selectionEnd: 4 },
  { inputType: 'deleteContentBackward' },
  { defaultCountry: 'AT', mode: 'national' }
)
// next: value, selectionStart, selectionEnd, normalized, state, composing
```

The editing algorithm uses no DOM or framework. It handles selections, middle edits, separator deletion, paste, country changes and IME composition. `state` is `empty`, `incomplete`, `complete` or `invalid`; complete means possible length, not strict validity. Modes prefer grouping while preserving the entered digit representation: they never synthesize country/trunk digits. Use `phone.format()` for explicit complete-number conversion. See the [real input adapter](examples/input.html) and [editing contract](docs/input-extraction.md).

## Find numbers in text

```js
import { extractPhoneNumbers, iteratePhoneNumbers } from '@oliverj/parse-phone-number/extract'

const text = '📞 Austria: +43 664 123456; call later.'
const matches = extractPhoneNumbers(text, { parser: phone })
for (const match of matches) {
  console.log(text.slice(match.start, match.end) === match.raw) // true
  console.log(match.parsed, match.validation)
}

for (const match of iteratePhoneNumbers(text, { parser: phone })) {
  // Incremental next()/break/return() and AbortSignal are supported.
}
```

Offsets are UTF-16 indices into the unchanged text, with an exclusive `end`. National extraction requires `defaultCountry`. The default requires strict validation, rejects adjacent Unicode identifier characters and excludes date-shaped candidates. Opt in to `leniency: 'possible'`, `boundary: 'loose'` or `excludeDates: false` for broader matching, with more false positives. Use `diagnostics: true, onRejected(candidate) { ... }` to inspect discarded candidates and reason codes.

Default limits are 1,000,000 UTF-16 units and 10,000 scanned candidates; each candidate is capped at 256 units. Limits fail explicitly. For large sources use a bounded iterator, abort between steps or split at paragraph boundaries while retaining each chunk's source offset. See the [extraction contract](docs/input-extraction.md).

## Metadata and maintenance

Data comes from [Google libphonenumber v9.0.44](https://github.com/google/libphonenumber/tree/v9.0.44), pinned to commit `2a2aee91ebd03897a1d3894692b3e553bff35944`, source date **2026-11-18**. The separate generation date is **2026-11-26**. `phone.getMetadataInfo()` exposes provenance, checksum, schema version, loaded coverage and snapshot information. See the [reproducible pipeline, updates and schema](docs/metadata.md).

```sh
npm run metadata:check
npm run metadata:generate
npm run metadata:update -- --version v9.0.44
```

Generation is offline; only the explicit update command downloads data. Updates produce a reviewable rule-change summary and never modify a previously published package. Metadata retains its [Apache-2.0 license and notices](THIRD_PARTY_NOTICES.md); library code is MIT.

## Compatibility, sizes and benchmarks

See [exact tested engines](docs/compatibility.md) and [measured source, bundle, gzip, Brotli and timing results](docs/measurements.md). Reports record real browser builds, hardware, inputs, warmup and repetitions. No speed or size superiority over another library is claimed.

Native browser checks passed on Chromium **159.0.8154.6**, Firefox **159.0** and WebKit **27.2**, alongside Node **26.0.0** and **26.13.1**. Browser versions are tested automation engines, not inferred minimum retail releases.

| Real minified browser ESM build | Bundle bytes | gzip bytes |
| --- | ---: | ---: |
| Core, no country rules | 16,209 | 5,731 |
| Core + AT | 20,387 | 6,776 |
| Core + DACH | 29,473 | 8,184 |
| Core + worldwide | 979,261 | 108,537 |
| Input module, without parser/data | 5,770 | 2,355 |
| Extraction module, without parser/data | 3,204 | 1,537 |

Measured using esbuild 0.27.0 with `target: esnext`, minification and gzip level 9. AT and DACH build graphs contain exactly one and three country modules. On Node 26.13.1 / Apple M2 Pro, a separate timing run over 46 upstream examples from 16 countries measured median **290,507 international parses/s**, **212,207 strict validations/s**, **226,378 formats/s**, **71,260 two-number extractions/s** and **86,573 input pastes/s**. Each scenario used 1,000 warmups and five repeats of 5,000 operations. These local measurements are not service-level guarantees; complete source/Brotli sizes, all scenarios and raw evidence are linked above.

## Local playground and checks

Run these commands from the repository checkout:

```sh
npm ci
npm test
npm run metadata:check
npm run package:verify
npm run measure
npm run benchmark
npx playwright install chromium firefox webkit
npm run browser:check
npm run playground
```

The playground prints its local URL and shows every validation check, normalized formats, diagnostics and loaded metadata. It copies a minimal reproduction; all presets use upstream examples. `package:verify` builds a real tarball, installs it in a fresh consumer, imports all country paths and type-checks installed declarations. `npm pack --ignore-scripts` builds the package directly. Nothing publishes automatically.

## Publish to npm

From the checkout, install development tools with `npm ci` if needed, then run:

```sh
npm login --registry=https://registry.npmjs.org/
npm run publish:npm
```

The script runs tests, verifies the metadata, builds and installs a fresh tarball,
and checks its public exports and types. It verifies the package name, version
and SHA-256 before publishing exactly those bytes publicly to npm. Any failed
check stops publication. npm handles authentication and two-factor prompts in
your terminal. The script does not change versions, commit or push.

To perform the same checks and preview the npm publication without uploading:

```sh
npm run publish:npm -- --dry-run
```

Optional arguments are `--tag next` and `--otp <code>` (the `--tag=next` and
`--otp=<code>` forms also work). A dry-run does not confirm registry ownership or
publish permissions. For later releases, update the package version, lockfile
and changelog first; npm cannot reuse an already published name/version pair.
See the [npm publish documentation](https://docs.npmjs.com/cli/v11/commands/npm-publish/).

## Limits

This is one dated numbering-plan snapshot, not an assignment database. Short/emergency codes, carrier/geocoding lookup, reachability, vanity numbers, automatic phone-context resolution, URI subaddresses and arbitrary carrier-code output options are excluded. Parsing is limited to 512 UTF-16 units, editing to 1,024 units and extensions to 20 digits. Extraction does not infer adjacent numbers separated only by whitespace. Browser bare imports require bundling or an application-provided module mapping; no CDN is needed. CommonJS and older engines are unsupported.

## Migrating from libphonenumber-js

| Existing pattern | Here |
| --- | --- |
| `parsePhoneNumberFromString()` / import-dependent errors | `phone.parse()` result union; explicit `parseOrThrow()` |
| `.isPossible()` | `phone.validate(input, { profile: 'possible' })` |
| `.isValid()` with `min` / `max` differences | `phone.validate(input)` with explicit full-rule availability |
| `.formatNational()` / `.formatInternational()` | `phone.format(parsed, { format: 'national' })` / `international` |
| Custom country generator | Direct `countries/AT`, `countries/DE` imports with full rules |
| `AsYouType` plus UI cursor workarounds | Explicit editing operation and old selection through `/input` |
| `findPhoneNumbersInText()` | `/extract` with original `raw` and UTF-16 offsets |

Handle shared-region ambiguity and `unknown` explicitly when migrating. This library does not promise identical output or every permissive behavior of another package. [Investigated upstream issue classes](docs/library.md#regression-evidence) explain the regression choices.

## Changelog

See the [changelog](docs/changelog.md) for release notes and changes.

## License

MIT for library code. Google numbering metadata: Apache-2.0.
