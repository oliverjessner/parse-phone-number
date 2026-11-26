import test from 'node:test';
import assert from 'node:assert/strict';
import { createPhoneParser } from '../src/index.js';
import { phoneParser as worldwide } from '../src/all.js';
import AT from '../countries/AT.js';
import US from '../countries/US.js';

const austrian = createPhoneParser({ countries: [AT] });

test('a universal E.164 length failure remains invalid when the country is unavailable or ambiguous', () => {
  const input = '+121355512345678901234';
  for (const phone of [austrian, worldwide]) {
    const validation = phone.validate(input);
    assert.equal(validation.status, 'invalid');
    assert.equal(validation.checks.length.status, 'invalid');
    assert(validation.checks.length.reasons.some((reason) => reason.code === 'TOO_LONG'));
  }
});

test('a complete general pattern can prove invalidity even without type rules', () => {
  const reduced = structuredClone(AT);
  reduced.types = {};
  reduced.coverage.types = 'none';
  const phone = createPhoneParser({ countries: [reduced] });
  const invalid = phone.validate('+43012345678');
  assert.equal(invalid.checks.length.status, 'valid');
  assert.equal(invalid.checks.numberingPlan.status, 'invalid');
  assert.equal(invalid.status, 'invalid');
  // When the full general pattern accepts a number, absent type rules prevent success.
  assert.equal(phone.validate('+43664123456').status, 'unknown');
});

test('complete shared country rules can prove a common pattern failure', () => {
  const invalid = worldwide.validate('+19999999999');
  assert.equal(invalid.status, 'invalid');
  assert.equal(invalid.checks.numberingPlan.status, 'invalid');
  assert(invalid.checks.numberingPlan.reasons.some((reason) => reason.code === 'INVALID_NUMBER_PATTERN'));
  const short = worldwide.validate('+12');
  assert.equal(short.status, 'invalid');
  assert.equal(short.checks.length.status, 'invalid');
  assert(short.checks.length.reasons.some((reason) => reason.code === 'TOO_SHORT'));
  // Shared service allocations stay unknown when the missing fact is country identity.
  assert.equal(worldwide.validate('+18002345678').status, 'unknown');
});

test('a country policy excludes every ambiguous candidate without inventing an identity', () => {
  const validation = worldwide.validate('+18002345678', { allowedCountries: ['AT'] });
  assert.equal(validation.status, 'invalid');
  assert.equal(validation.checks.policy.status, 'invalid');
  assert(validation.checks.policy.reasons.some((reason) => reason.code === 'COUNTRY_NOT_ALLOWED'));
});

test('malformed metadata throws at construction instead of invalidating ordinary user input', () => {
  for (const mutate of [
    (metadata) => { metadata.general.possibleLengths = ['9']; },
    (metadata) => { metadata.general.pattern = 5; },
    (metadata) => { metadata.types.mobile = { possibleLengths: [9] }; },
    (metadata) => { metadata.coverage.validation = 'FULL'; },
    (metadata) => { metadata.nationalPrefixForParsing = 5; },
  ]) {
    const malformed = structuredClone(AT);
    mutate(malformed);
    assert.throws(() => createPhoneParser({ countries: [malformed] }), TypeError);
  }
});

test('phone-context needs an explicitly configured interpretation, never an inferred prefix', () => {
  const unmapped = createPhoneParser({ countries: [US, AT] });
  for (const input of [
    'tel:5551234;phone-context=+1-213',
    'tel:7042;phone-context=example.com',
    // RFC 3966 permits a complete assigned number as a context identifying an organization.
    // Concatenating 42 here would manufacture +4366412345642 without a known dial plan.
    'tel:42;phone-context=+43-664-123456',
  ]) {
    const parsed = unmapped.parse(input);
    assert.equal(parsed.ok, false);
    assert.equal(parsed.error.code, 'UNSUPPORTED_PHONE_CONTEXT');
    assert.equal(unmapped.validate(input).status, 'unknown');
  }
});

test('explicit context mapping is isolated, immutable and repeatable', () => {
  const phoneContexts = { '+1-213': '+1213' };
  const mapped = createPhoneParser({ countries: [US], phoneContexts });
  const input = 'tel:5551234;phone-context=+1-213;ext=42';
  const expected = mapped.parse(input);
  assert(expected.ok);
  assert.equal(expected.value.number, '+12135551234');
  assert.equal(expected.value.extension, '42');
  assert.equal(mapped.validate(input).status, 'valid');
  phoneContexts['+1-213'] = '+43';
  for (let i = 0; i < 50; i++) assert.deepEqual(mapped.parse(input), expected);
  assert.equal(createPhoneParser({ countries: [US] }).parse(input).error.code, 'UNSUPPORTED_PHONE_CONTEXT');
});

test('malformed URI contexts and global subscribers with context are invalid regardless of support', () => {
  for (const input of [
    'tel:664123456;phone-context=+',
    'tel:664123456;phone-context=+43abc',
    'tel:+43664123456;phone-context=example.com',
    'tel:+43664123456;phone-context=+43',
  ]) {
    const parsed = austrian.parse(input);
    assert.equal(parsed.ok, false);
    assert.equal(parsed.error.code, 'INVALID_TEL_URI');
    assert.equal(austrian.validate(input).status, 'invalid');
  }
});

test('validation preserves parsed source normalization as well as original input', () => {
  const input = '+４３６６４１２３４５６';
  const parsed = austrian.parseOrThrow(input);
  assert(parsed.normalization.some((step) => step.code === 'UNICODE_DIGITS_NORMALIZED'));
  const validation = austrian.validate(parsed);
  assert.equal(validation.status, 'valid');
  assert.equal(validation.value.originalInput, input);
  assert.deepEqual(validation.value.normalization, parsed.normalization);
});

test('certain canonical and empty country-policy failures do not depend on loaded metadata', () => {
  const noncanonical = austrian.validate('+1 8002345678', { requireCanonical: true });
  assert.equal(noncanonical.status, 'invalid');
  assert.equal(noncanonical.checks.policy.status, 'invalid');
  assert(noncanonical.checks.policy.reasons.some((reason) => reason.code === 'NON_CANONICAL_INPUT'));
  const excluded = austrian.validate('+18002345678', { allowedCountries: [] });
  assert.equal(excluded.status, 'invalid');
  assert.equal(excluded.checks.policy.status, 'invalid');
});

test('unmapped context names never read inherited object properties', () => {
  const mapped = createPhoneParser({ countries: [US], phoneContexts: { '+1-213': '+1213' } });
  for (const context of ['toString', 'constructor', 'hasOwnProperty']) {
    const result = mapped.parse(`tel:5551234;phone-context=${context}`);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'UNSUPPORTED_PHONE_CONTEXT');
  }
  assert.throws(() => createPhoneParser({ countries: [US], phoneContexts: { 'example.com': 43 } }), TypeError);
});
