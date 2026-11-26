# Editing and extracting phone numbers

The `input` and `extract` entry points contain no country metadata. Pass the
same isolated parser used by the rest of your application. Both algorithms run
offline and have no access to the DOM or network.

## Editing API

```js
import { createPhoneParser } from '@oliverj/parse-phone-number'
import AT from '@oliverj/parse-phone-number/countries/AT'
import { createPhoneInput, editPhoneInput } from '@oliverj/parse-phone-number/input'

const parser = createPhoneParser({ countries: [AT] })
const input = createPhoneInput(parser)
const next = input.edit(
  { value: '0664 123456', selectionStart: 5, selectionEnd: 8 },
  { inputType: 'insertText', data: '789' },
  { defaultCountry: 'AT', mode: 'national' }
)
// next.normalized === '0664789456'
// next.value is formatted; next.selectionStart/selectionEnd follow the edit.

// The stateless equivalent accepts the parser as its first argument:
const same = editPhoneInput(parser,
  { value: '', selectionStart: 0, selectionEnd: 0 },
  { inputType: 'insertFromPaste', data: '+43 664 123456 x12' }
)
// same.normalized === '+43664123456;ext=12'
```

Selections are ordered, inclusive-start/exclusive-end **UTF-16 offsets**, using
the same convention as an HTML input's `selectionStart` and `selectionEnd`.
Supply the value and selection **before** an edit; do not pass an already
modified value with the same insertion operation.

The result contains `value`, `selectionStart`, `selectionEnd`, `normalized`,
`state`, and `composing`. The normalized partial number retains an entered plus
and all entered digits, including national prefixes; an extension is appended
as `;ext=12`. An extension marker awaiting digits produces `;ext=`.

| State | Meaning |
| --- | --- |
| `empty` | No number or extension has been entered. |
| `incomplete` | More input or country context is needed. This includes a pending extension marker. |
| `complete` | Parsing succeeds and the `possible` validation profile succeeds. |
| `invalid` | Unsupported characters, an excessive length, or a structurally invalid extension are present. |

`complete` does not mean that strict numbering-plan rules match. Run
`parser.validate(value)` when you need that separate result. Short numbers stay
incomplete; the helper never invents missing digits.

`mode: 'national' | 'international'` is a grouping preference bounded by digit
preservation. An explicit international representation stays international; a
national input does not acquire a calling code merely because the mode changes.
To intentionally change a complete number's representation, call
`parser.format(parsed, { format: 'national' })` or `international`, and explicitly
replace the field value. Some incomplete digit sequences have no unambiguous
metadata grouping yet and are displayed without separators.

Insertion input types beginning with `insert` replace the selection with
`data` (null/omitted data means an empty string). `deleteContentBackward`,
`deleteContentForward`, and `deleteByCut` implement character/selection edits.
Other `delete` input types delete a selection; implementing word deletion or
an undo stack belongs to the application. Unsupported operation categories
throw `TypeError`. The following explicit operations only reformat the current
value and preserve the semantic selection:

- `format`: apply grouping to the supplied current value.
- `countryChange`: re-evaluate the current value with the new `defaultCountry`.
- `compositionEnd`: format the final native IME value after composition ends.

Backspace and Delete skip generated separators to delete an actual digit. At an
opening bracket with no preceding digit, Backspace deletes the first following
digit, so the same bracket is not reinserted forever. Mid-string edits map the
selection by entered digits rather than moving it to the end.

With `isComposing: true`, the helper applies the supplied edit and returns its
display untouched. A DOM adapter should usually leave ongoing IME composition
to the browser, then use `compositionEnd`. Input values and inserted text are
limited to 1,024 UTF-16 units; exceeding the bound throws `RangeError`.

## A real Vanilla JavaScript input

The [local playground](../playground/index.html) uses these public APIs. This
minimal adapter can also be used in an application with an import map or a
bundler:

```html
<label>Phone <input id="phone" type="tel" autocomplete="tel"></label>
<label>Country <select id="country"><option>AT</option><option>DE</option></select></label>
<output id="state"></output>
<script type="module">
  import { createPhoneParser } from '@oliverj/parse-phone-number'
  import AT from '@oliverj/parse-phone-number/countries/AT'
  import DE from '@oliverj/parse-phone-number/countries/DE'
  import { createPhoneInput } from '@oliverj/parse-phone-number/input'

  const parser = createPhoneParser({ countries: [AT, DE] })
  const helper = createPhoneInput(parser)
  const field = document.querySelector('#phone')
  const country = document.querySelector('#country')
  const state = document.querySelector('#state')
  let composing = false
  let paste = ''
  const supported = new Set([
    'insertText', 'insertFromPaste', 'insertReplacementText',
    'deleteContentBackward', 'deleteContentForward', 'deleteByCut'
  ])
  function apply(operation) {
    const result = helper.edit({
      value: field.value,
      selectionStart: field.selectionStart,
      selectionEnd: field.selectionEnd
    }, operation, { defaultCountry: country.value })
    field.value = result.value
    field.setSelectionRange(result.selectionStart, result.selectionEnd)
    state.textContent = result.state
  }
  field.addEventListener('paste', event => {
    paste = event.clipboardData?.getData('text/plain') ?? ''
  })
  field.addEventListener('beforeinput', event => {
    if (composing || event.isComposing || !event.cancelable ||
        !supported.has(event.inputType)) return
    event.preventDefault()
    apply({ inputType: event.inputType,
      data: event.inputType === 'insertFromPaste' ? paste : event.data })
    paste = ''
  })
  field.addEventListener('compositionstart', () => { composing = true })
  field.addEventListener('compositionend', () => {
    composing = false
    apply({ inputType: 'compositionEnd' })
  })
  // Fallback for native, non-cancelable edits, including browser undo/redo.
  field.addEventListener('input', () => {
    if (!composing) apply({ inputType: 'format' })
  })
  country.addEventListener('change', () => apply({ inputType: 'countryChange' }))
</script>
```

The algorithm does not implement a browser undo stack. Applications requiring
transactional undo should retain their own sequence of field states.

## Extraction API

```js
import { createPhoneParser } from '@oliverj/parse-phone-number'
import AT from '@oliverj/parse-phone-number/countries/AT'
import DE from '@oliverj/parse-phone-number/countries/DE'
import { extractPhoneNumbers, iteratePhoneNumbers } from '@oliverj/parse-phone-number/extract'

const parser = createPhoneParser({ countries: [AT, DE] })
const text = '😀 Call (+43 664 123456 ext. 42), or +49 30 123456.'
const matches = extractPhoneNumbers(text, { parser })
for (const match of matches) {
  console.assert(text.slice(match.start, match.end) === match.raw)
  console.log(match.parsed.number, match.parsed.extension)
}
```

Every hit contains `{ raw, start, end, parsed, validation }`. `parsed` is the
parser's successful `PhoneNumber`, and `validation` is its validation result.
The default acceptance profile is `strict`. Use `leniency: 'possible'` to accept
only length-plausible candidates without requiring a complete pattern match.
That choice increases false positives; the selected validation profile remains
visible in every result.

Offsets refer to the **unchanged original text**, measured in UTF-16 code units.
They are not Unicode code-point or grapheme indexes. Emoji preceding a hit and
Unicode digit normalization do not change the slicing invariant. Parentheses
around a sentence's entire international number are excluded from `raw`, while
balanced parentheses within a number remain part of it.

National candidates require an explicit `defaultCountry`. The scanner accepts
ASCII, Arabic-Indic, Extended Arabic-Indic, Devanagari, and fullwidth digits;
spaces, tabs, NBSP, narrow NBSP, parentheses, dots, slashes, ASCII hyphens, Unicode
hyphens U+2010–U+2015, and minus U+2212; and `ext`, `extension`, `x`, or `#`
extensions. Commas, semicolons, line breaks, and another plus sign terminate a
numeric run. A date-shaped candidate such as `2026-11-26` or `26/11/2026` is
excluded by default. `excludeDates: false` explicitly disables that heuristic.
This lexical rule can also exclude a real number with that exact grouping.

By default, a candidate adjacent to Unicode letters, numeric characters, or an
underscore is rejected. `boundary: 'loose'` permits that adjacency explicitly.
A doubled plus remains malformed. The scanner does not guess where one long
space-separated run of digits should be split into different telephone numbers.
No algorithm can reliably distinguish every numeric account ID, date, or product
code from a matching phone-number plan without additional context.

## Rejected candidates and bounded processing

```js
const rejected = []
const matches = extractPhoneNumbers('Date 2026-11-26; short +43 1.', {
  parser,
  defaultCountry: 'DE',
  diagnostics: true,
  onRejected(candidate) { rejected.push(candidate) }
})
// candidate: { raw, start, end, reasons: string[] }
// Reasons include core error/check codes, DATE_LIKE_CANDIDATE,
// ADJACENT_IDENTIFIER, MALFORMED_PREFIX, and CANDIDATE_TOO_LONG.
```

`diagnostics: true` enables `onRejected`; accepted results keep the same array
shape. A callback supplied without diagnostics enabled is not called. The
library never logs candidate text automatically. Callback exceptions propagate
as application errors.

The synchronous generator processes candidates as the consumer requests hits:

```js
const controller = new AbortController()
let count = 0
for (const match of iteratePhoneNumbers(text, {
  parser,
  signal: controller.signal,
  maxTextLength: 1_000_000,
  maxCandidates: 10_000
})) {
  console.log(match.raw)
  if (++count === 5) break
}
```

`break`/`return` stops further scanning. An aborted signal throws an error named `AbortError`
before scanning or at the next candidate boundary. As a synchronous API it does
not yield to the browser event loop automatically; consume chunks in separate
tasks, or use a worker, when the UI must remain responsive during large jobs.

Default limits are 1,000,000 UTF-16 units for source text and 10,000 scanned
candidates (accepted **and** rejected). Exceeding either bound throws
`RangeError`; no truncated complete result is returned. Each candidate is also
limited to 256 UTF-16 units; a longer candidate is rejected with a diagnostic.
Limits must be positive safe integers. Split larger inputs at paragraph
boundaries and add each chunk's original starting offset to the returned
positions; do not normalize the chunks before extraction.
