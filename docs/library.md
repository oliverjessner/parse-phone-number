# Public library contract

All public runtime modules are JavaScript ESM. Every export has a matching `.d.ts`
declaration, checked against an installed npm tarball. No runtime dependencies,
network activity, environment-specific imports or automatic logs are required.

## Entry points

| Entry | Exports |
| --- | --- |
| `@oliverj/parse-phone-number` | `createPhoneParser`, `PhoneParseError` |
| `@oliverj/parse-phone-number/all` | The same two exports, `phoneParser`, `parsePhoneNumber`, `parsePhoneNumberOrThrow`, `validatePhoneNumber`, `formatPhoneNumber`, `getMetadataInfo` |
| `@oliverj/parse-phone-number/countries/AT` | Default country metadata; replace `AT` with a supported plan ID |
| `@oliverj/parse-phone-number/input` | `editPhoneInput`, `createPhoneInput` |
| `@oliverj/parse-phone-number/extract` | `extractPhoneNumbers`, `iteratePhoneNumbers` |
| `@oliverj/parse-phone-number/package.json` | Package manifest |

Other internal paths are intentionally not public exports. Nongeographic IDs
have the form `001-800`. Full supported IDs are recorded in the metadata manifest.
Type-only exports from the root include `PhoneParser`, `PhoneNumber`,
`ParseResult`, `ValidationResult`, `CountryMetadata`, `ParserConfiguration`,
`ParseOptions`, `ValidateOptions` and `FormatOptions`.

## Parser configuration and operations

`createPhoneParser({ countries, phoneContexts? })` copies and freezes its own
metadata. Source objects are not mutated or frozen. Duplicated plan IDs, corrupt
regexes, malformed rule lengths and invalid declared coverage throw at creation.
Configuration is fixed after construction; create another instance to change it.
An empty parser is allowed and reports unloaded plans rather than downloading data.

`phoneContexts` is an exact string-to-prefix mapping owned by the application.
For example `{ '+1-213': '+1213' }` permits the known local interpretation
`tel:5551234;phone-context=+1-213` as `+12135551234`. A context may identify an
organization's entire assigned range; RFC 3966 does not generally make it a
dialable prefix. No context concatenation occurs without this mapping. Keys are
matched exactly after controlled digit normalization, including punctuation and
domain spelling. Mappings are copied once, checked for global digit-prefix values
and remain independent across instances. Invalid mappings throw at creation.

| Operation | Result |
| --- | --- |
| `parse(input, { defaultCountry? })` | Discriminated `ParseResult` union; `input` may be unknown |
| `parseOrThrow(input, options)` | `PhoneNumber` or `PhoneParseError` |
| `validate(inputOrParsed, options)` | `ValidationResult`, never throws for ordinary input failure |
| `format(parsed, { format? })` | String; default `international`; `national`, `E.164`, `tel` also accepted |
| `getMetadataInfo()` | Frozen provenance, source date, generation date, schema, checksum, coverage, countries and plan IDs |
| `getCountryMetadata(id)` | Frozen instance metadata or `undefined`; useful for custom input adapters |

`defaultCountry` uses an exact uppercase region ID or nongeographic plan ID. It
supplies national context and the international dialing-prefix rule for inputs
such as `0049…`. It does not override `+49…`, even if the default country is
unloaded. International country identity is resolved using all peer allocation
records for that code; it never depends on import order. National context can
resolve a shared service range valid in the selected region. A parsed object's
known plan is retained when formatting or validating that object.

## PhoneNumber

```js
{
  number: '+43664123456',
  country: 'AT',
  numberingPlan: 'AT',
  countryCallingCode: '43',
  nationalNumber: '664123456',
  originalInput: '0664 123456',
  normalization: [
    { code: 'SEPARATORS_REMOVED', details: {} },
    { code: 'NATIONAL_PREFIX_REMOVED', details: {} }
  ],
  type: { status: 'known', types: ['mobile'] }
}
```

`extension`, when present, is a separate string. `country` is undefined for a
nongeographic plan. Every digit-bearing value is a string; significant leading
zeroes are retained. The `number` field is an E.164-shaped interpretation and
still requires validation: parsing can retain more than 15 digits, which
validation rejects. Formatting does not establish validity. When no display
rule matches, national output retains the national digits and international
output prepends `+callingCode`; it never pads missing digits.

Type statuses distinguish a single match, multiple matches (for example fixed
line/mobile in NANPA), and no determination. `unknown` includes a `reason`:
`TYPE_RULES_UNAVAILABLE` or `NO_TYPE_MATCH`. An absent type in full generated
metadata means there is no allocated rule for that type; partial custom
metadata must declare `coverage.types` as `partial` or `none`.

Returned parse results are ordinary independent objects. Mutation of one result
does not change subsequent results or parser metadata. Validation of a parsed
object checks its international digits and preserves its original input and
normalization trace; those source-trace fields remain caller-editable data.

## Validation contract

`profile` is `strict` by default. `possible` requires interpretable structure,
a metadata-supported national length and at most 15 global digits. `strict`
additionally requires a full general pattern and at least one full matching
type allocation rule. Local-only subscriber lengths do not establish a complete
international number and are excluded from possible lengths.

Every result includes `status`, `profile`, four named `checks`, `metadata` and
`diagnostics`. Check reasons are `{ code, details }` objects. Required failed
checks dominate missing checks: any definite failure yields `invalid`, otherwise
any unavailable required check yields `unknown`, otherwise `valid`. A proof
independent of country identity (global maximum length, rejection by every
loaded candidate, or country policy excluding every candidate) is retained even
when parsing reports ambiguity. Checks not requested by the profile or not
reachable after interpretation failure are `not_checked`.

Policy options are independent of numbering-plan validity:

- `allowedCountries: string[]`: permits geographic ISO/CLDR region IDs. An empty
  list excludes every number; nongeographic numbers have no ISO country and
  therefore do not satisfy a country list.
- `allowedTypes: string[]`: one matching type must be permitted and every
  matching type must be permitted for a definitive policy pass. A partly
  allowed ambiguous type is `unknown`; no allowed matches is `invalid`.
- `requireCanonical: true`: requires the unchanged original input to equal the
  normalized international number exactly. Extensions and formatting fail this
  policy. Without this policy, `canonicalInput` merely reports the spelling.

The result's `metadata` identifies the actual selected plan's source/version and
coverage. `getMetadataInfo().snapshots` retains all distinct provenance records
if an application deliberately mixes metadata snapshots.

## Error and reason codes

Codes are stable machine-readable strings. Details may grow with new versions;
consumers should match codes rather than exact human text or the entire detail
object. `PhoneParseError` carries `name`, `message` (the code), `code`, `details`
and `diagnostics`. It is used by `parseOrThrow` and by formatting unusable input.

| Code | Concrete finding |
| --- | --- |
| `INVALID_INPUT_TYPE` | Input is neither a string nor, for validation/formatting, a usable parsed object |
| `EMPTY_INPUT` | Empty or whitespace-only input |
| `INPUT_TOO_LONG` | Parser input exceeds 512 UTF-16 units |
| `NOT_A_PHONE_NUMBER` | Unsupported syntax, missing digits, prose or unbalanced parentheses |
| `INVALID_CALLING_CODE` | Explicit global prefix is absent from the pinned calling-code index |
| `COUNTRY_REQUIRED` | National input lacks context, or a local tel URI lacks phone-context |
| `COUNTRY_NOT_LOADED` | A necessary country/plan module was not supplied |
| `AMBIGUOUS_COUNTRY` | Multiple peer regions remain; details list candidates |
| `INVALID_EXTENSION` | Extension is empty, not decimal digits, or exceeds 20 digits |
| `INVALID_TEL_URI` | Malformed/duplicated parameters, invalid URI subscriber syntax or forbidden global-number context |
| `UNSUPPORTED_URI_PARAMETER` | Parameter such as `isub` has no implemented semantics |
| `UNSUPPORTED_PHONE_CONTEXT` | Valid local scope has no explicit application mapping |
| `TOO_SHORT` / `TOO_LONG` | Known supported lengths or global maximum definitely fail |
| `INVALID_LENGTH` | Length is inside the overall range but not in the supported set |
| `INVALID_NUMBER_PATTERN` | Complete available allocation patterns reject the digits |
| `VALIDATION_RULES_UNAVAILABLE` | Required full length, type or numbering-plan rules are absent |
| `COUNTRY_NOT_ALLOWED` / `NUMBER_TYPE_NOT_ALLOWED` | Application policy rejects the region or every matching type |
| `AMBIGUOUS_NUMBER_TYPE` | Type policy cannot decide between allowed and disallowed matches |
| `NON_CANONICAL_INPUT` | Original spelling fails the explicit canonical-input policy |

Normalization codes are `WHITESPACE_TRIMMED`, `UNICODE_DIGITS_NORMALIZED`,
`SEPARATORS_REMOVED`, `INTERNATIONAL_PREFIX_REMOVED`,
`NATIONAL_PREFIX_REMOVED`, `NATIONAL_PREFIX_TRANSFORMED` and
`PHONE_CONTEXT_RESOLVED`. None of these implies validity. There are no generic
catch-and-ignore blocks that turn internal failures into phone input failures.

## Regression evidence

Reviewed on **2026-11-26**. These historical reports motivate independent public
contract tests; they are not claims that every version of another library has
the same behavior.

| Source and observed state | Finding and regression |
| --- | --- |
| [Issue 456](https://github.com/catamphetamine/libphonenumber-js/issues/456), open | Reports throwing on `abc` under an import/UI integration; root cause is not conclusively established. Explicit result union and identical throwing/nonthrowing findings avoid import-dependent ambiguity here. |
| [Issue 478](https://github.com/catamphetamine/libphonenumber-js/issues/478), closed | Reporter confirms `/max` resolved short Polish validity behavior; full-rule strict validation rejects `+48222333`. Data coverage never changes the selected profile silently here. |
| [Issue 458](https://github.com/catamphetamine/libphonenumber-js/issues/458), open | Reports country-metadata generator trouble without a reproducible cause. Country modules require no user generator step. |
| [Issue 225](https://github.com/catamphetamine/libphonenumber-js/issues/225), closed | Parsing/reformatting restores deleted brackets. Operation-aware backspace removes a semantic digit and makes progress. |
| [Issue 439](https://github.com/catamphetamine/libphonenumber-js/issues/439), closed | UI integration resets the caret. Edits map the old selection through semantic token positions. |
| [Issue 460](https://github.com/catamphetamine/libphonenumber-js/issues/460), open | Requests original matched spelling for text replacement. Every hit retains exact UTF-16 source offsets and `raw`. |
| [PR 498](https://github.com/catamphetamine/libphonenumber-js/pull/498), open | Anchored global regex `.test()` leaks `lastIndex`. Core regexes use no global/sticky state; mapped and unmapped contexts are tested repeatedly. |

Phone-context handling follows the scope distinction in
[RFC 3966 section 5.1.5](https://www.rfc-editor.org/rfc/rfc3966#section-5.1.5),
instead of treating every numeric scope as a dialable prefix.
