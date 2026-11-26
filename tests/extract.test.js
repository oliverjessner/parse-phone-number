import test from 'node:test';
import assert from 'node:assert/strict';
import { createPhoneParser } from '../src/index.js';
import { extractPhoneNumbers, iteratePhoneNumbers } from '../src/extract.js';
import AT from '../countries/AT.js';
import DE from '../countries/DE.js';
import US from '../countries/US.js';

// These examples are included in the pinned Google metadata snapshot.
const parser = createPhoneParser({ countries: [AT, DE, US] });
const options = { parser };

test('multiple international upstream examples and extensions', () => {
  const text = 'Office +43 664 123456 ext. 42, Berlin +49 30 123456; US +1 (201) 555-0123.';
  const found = extractPhoneNumbers(text, options);
  assert.equal(found.length, 3);
  assert.deepEqual(found.map(match => match.parsed.number), ['+43664123456', '+4930123456', '+12015550123']);
  assert.equal(found[0].parsed.extension, '42');
  for (const match of found) {
    assert.equal(text.slice(match.start, match.end), match.raw);
    assert.equal(match.validation.status, 'valid');
  }
});

test('Unicode normalization keeps UTF-16 original offsets, including astral text', () => {
  const text = '😀 العربية +٤٣ ٦٦٤ ١٢٣٤٥٦, end';
  const [found] = extractPhoneNumbers(text, options);
  assert.equal(found.start, text.indexOf('+'));
  assert.equal(found.raw, '+٤٣ ٦٦٤ ١٢٣٤٥٦');
  assert.equal(text.slice(found.start, found.end), found.raw);
  assert.equal(found.parsed.number, '+43664123456');
});

test('national extraction requires explicit country context', () => {
  assert.equal(extractPhoneNumbers('Call 0664 123456.', options).length, 0);
  const [found] = extractPhoneNumbers('Call 0664 123456.', { ...options, defaultCountry: 'AT' });
  assert.equal(found.parsed.number, '+43664123456');
});

test('controlled Unicode dashes and spacing preserve the raw candidate', () => {
  const text = 'Call +43\u00a0664\u2011123456.';
  const [found] = extractPhoneNumbers(text, options);
  assert.equal(found.raw, '+43\u00a0664\u2011123456');
  assert.equal(found.parsed.number, '+43664123456');
});

test('surrounding prose parentheses are excluded without losing phone parentheses', () => {
  const text = 'Call (+43 664 123456), then (+1 (201) 555-0123).';
  const found = extractPhoneNumbers(text, options);
  assert.equal(found.length, 2);
  assert.equal(found[0].raw, '+43 664 123456');
  assert.equal(found[1].raw, '+1 (201) 555-0123');
  for (const match of found) assert.equal(text.slice(match.start, match.end), match.raw);
});

test('multiline text never combines separate numeric lines', () => {
  const found = extractPhoneNumbers('+43 664 123456\n+49 30 123456\n2026-11-26', { ...options, defaultCountry: 'DE' });
  assert.equal(found.length, 2);
  assert.deepEqual(found.map(match => match.parsed.country), ['AT', 'DE']);
});

test('date-shaped national identifiers are excluded with an explicit opt-out', () => {
  const rejected = [];
  assert.equal(extractPhoneNumbers('Date 2026-11-26.', { ...options, defaultCountry: 'DE', diagnostics: true,
    onRejected: candidate => rejected.push(candidate) }).length, 0);
  assert.deepEqual(rejected[0].reasons, ['DATE_LIKE_CANDIDATE']);
  // Its digit sequence also fits a variable-length German fixed-line range;
  // opt-out demonstrates why extraction cannot prove a text author's intent.
  assert.equal(extractPhoneNumbers('Date 2026-11-26.', { ...options, defaultCountry: 'DE', excludeDates: false }).length, 1);
});

test('a double plus is not silently accepted as a valid embedded number', () => {
  assert.equal(extractPhoneNumbers('++43 664 123456', options).length, 0);
});

test('adjacent identifier characters are conservative by default and opt-in loose', () => {
  const text = 'ID+43664123456tag';
  const rejected = [];
  assert.equal(extractPhoneNumbers(text, { ...options, diagnostics: true, onRejected: candidate => rejected.push(candidate) }).length, 0);
  assert.equal(rejected[0].reasons[0], 'ADJACENT_IDENTIFIER');
  assert.equal(text.slice(rejected[0].start, rejected[0].end), rejected[0].raw);
  assert.equal(extractPhoneNumbers(text, { ...options, boundary: 'loose' }).length, 1);
});

test('diagnostic mode reports invalid length and malformed candidates', () => {
  const rejected = [];
  assert.deepEqual(extractPhoneNumbers('Short +43 1; nonsense +999 12345.', {
    ...options, diagnostics: true, onRejected: candidate => rejected.push(candidate),
  }), []);
  assert.equal(rejected.length, 2);
  assert.ok(rejected[0].reasons.includes('TOO_SHORT'));
  assert.ok(rejected[1].reasons.includes('INVALID_CALLING_CODE'));
});

test('iterator supports early stopping, cancellation and candidate budgets', () => {
  const text = '+43 664 123456, +49 30 123456';
  const iterator = iteratePhoneNumbers(text, options);
  assert.equal(iterator.next().value.parsed.country, 'AT');
  iterator.return();
  assert.equal(iterator.next().done, true);
  const controller = new AbortController();
  const cancellable = iteratePhoneNumbers(text, { ...options, signal: controller.signal });
  assert.equal(cancellable.next().done, false);
  controller.abort('test');
  assert.throws(() => cancellable.next(), { name: 'AbortError' });
  assert.throws(() => extractPhoneNumbers(text, { ...options, maxCandidates: 1 }), RangeError);
  assert.throws(() => extractPhoneNumbers(text, { ...options, maxTextLength: 2 }), RangeError);
  assert.throws(() => extractPhoneNumbers('abc123; +43 664 123456', { ...options, maxCandidates: 1 }), RangeError);
});

test('oversized numeric candidates are rejected as a single bounded candidate', () => {
  const rejected = [];
  const text = '+43 ' + '6'.repeat(257);
  assert.equal(extractPhoneNumbers(text, { ...options, diagnostics: true,
    onRejected: candidate => rejected.push(candidate) }).length, 0);
  assert.equal(rejected.length, 1);
  assert.deepEqual(rejected[0].reasons, ['CANDIDATE_TOO_LONG']);
  assert.equal(text.slice(rejected[0].start, rejected[0].end), rejected[0].raw);
});

test('repeated calls and iterators have no regex state leakage', () => {
  const text = '+43 664 123456';
  const expected = extractPhoneNumbers(text, options);
  for (let index = 0; index < 20; index++) assert.deepEqual(extractPhoneNumbers(text, options), expected);
  const first = iteratePhoneNumbers(text, options);
  const second = iteratePhoneNumbers(text, options);
  assert.deepEqual(first.next(), second.next());
});

test('source type and configuration failures are programmer errors', () => {
  assert.throws(() => extractPhoneNumbers(null, options), TypeError);
  assert.throws(() => extractPhoneNumbers('', {}), TypeError);
  assert.throws(() => extractPhoneNumbers('', { ...options, leniency: 'maybe' }), TypeError);
});
