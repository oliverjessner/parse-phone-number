import test from 'node:test';
import assert from 'node:assert/strict';
import { createPhoneParser, PhoneParseError } from '../src/index.js';
import { phoneParser, parsePhoneNumber, parsePhoneNumberOrThrow, validatePhoneNumber, formatPhoneNumber } from '../src/all.js';
import all from '../data/all.js';
import AT from '../countries/AT.js';
import DE from '../countries/DE.js';
import CH from '../countries/CH.js';
import IT from '../countries/IT.js';
import FR from '../countries/FR.js';
import US from '../countries/US.js';
import CA from '../countries/CA.js';
import nonGeographic from '../countries/001-800.js';

const phone = createPhoneParser({ countries: [AT, DE, CH, IT, FR, US, CA, nonGeographic] });
const example = (data, type = 'mobile') => `+${data.callingCode}${data.types[type].example}`;

test('parse is interpretation, possible is length, strict is full rules', () => {
  const input = '+43100';
  assert.equal(phone.parse(input).ok, true);
  const invalid = phone.validate(input);
  assert.equal(invalid.status, 'invalid');
  assert.equal(invalid.profile, 'strict');
  assert.equal(invalid.checks.length.reasons[0].code, 'TOO_SHORT');
  // 999999999 has a possible Austrian length but fails actual type rules.
  const wrongPattern = '+43999999999';
  assert.equal(phone.validate(wrongPattern, { profile: 'possible' }).status, 'valid');
  assert.equal(phone.validate(wrongPattern).checks.numberingPlan.reasons[0].code, 'INVALID_NUMBER_PATTERN');
});

test('invalid user input never escapes the nonthrowing APIs', () => {
  for (const value of [undefined, null, 43, 0n, Symbol('input'), {}, [], () => {}, '', '  ', 'Call +43 664123456', '+43abc', '+43 (664', '+43 664)']) {
    const result = phone.parse(value);
    assert.equal(result.ok, false);
    assert.notEqual(phone.validate(value).status, 'valid');
    assert.throws(() => phone.parseOrThrow(value), error => error instanceof PhoneParseError && error.code === result.error.code && assert.deepEqual(error.details, result.error.details) === undefined);
  }
});

test('the full convenience entry has precisely the factory contract', () => {
  const factory = createPhoneParser({ countries: all });
  for (const input of [example(AT), example(DE), '+43100', '+999123456', 'tel:5551234;phone-context=+1213', 'x']) {
    assert.deepEqual(parsePhoneNumber(input), factory.parse(input));
    assert.deepEqual(validatePhoneNumber(input), factory.validate(input));
  }
  const parsed = parsePhoneNumberOrThrow(example(AT));
  assert.equal(formatPhoneNumber(parsed), factory.format(parsed));
});

test('missing countries and missing rules remain explicit', () => {
  const onlyAT = createPhoneParser({ countries: [AT] });
  assert.equal(onlyAT.parse(example(DE)).error.code, 'COUNTRY_NOT_LOADED');
  assert.equal(onlyAT.validate(example(DE)).status, 'unknown');
  assert.equal(onlyAT.parse('+999123').error.code, 'INVALID_CALLING_CODE');
  assert.equal(createPhoneParser().parse(example(AT)).error.code, 'COUNTRY_NOT_LOADED');
  const reduced = structuredClone(AT);
  reduced.types = {};
  reduced.coverage.types = 'none';
  reduced.coverage.validation = 'partial';
  const limited = createPhoneParser({ countries: [reduced] });
  assert.equal(limited.parse(example(AT)).value.type.reason, 'TYPE_RULES_UNAVAILABLE');
  assert.equal(limited.validate(example(AT)).status, 'unknown');
  assert.equal(limited.validate(example(AT), { profile: 'possible' }).status, 'valid');
  assert.equal(limited.validate('+431').status, 'invalid');
  const typePolicy = limited.validate(example(AT), { profile: 'possible', allowedTypes: ['mobile'] });
  assert.equal(typePolicy.checks.policy.status, 'unknown');
});

test('application policy and canonical source spelling are separate checks', () => {
  const input = example(AT);
  const policy = phone.validate(input, { allowedCountries: ['DE'], allowedTypes: ['fixedLine'] });
  assert.equal(policy.checks.numberingPlan.status, 'valid');
  assert.equal(policy.checks.policy.status, 'invalid');
  assert.deepEqual(policy.checks.policy.reasons.map(reason => reason.code), ['COUNTRY_NOT_ALLOWED', 'NUMBER_TYPE_NOT_ALLOWED']);
  const formatted = phone.format(phone.parseOrThrow(input));
  assert.equal(phone.validate(formatted).status, 'valid');
  assert.equal(phone.validate(formatted).canonicalInput, false);
  assert.equal(phone.validate(formatted, { requireCanonical: true }).checks.policy.reasons[0].code, 'NON_CANONICAL_INPUT');
  assert.equal(phone.validate(input, { requireCanonical: true }).status, 'valid');
});

test('ambiguous number types do not silently satisfy an exclusive type policy', () => {
  const input = example(US);
  assert.equal(phone.parseOrThrow(input).type.status, 'ambiguous');
  assert.equal(phone.validate(input, { allowedTypes: ['mobile'] }).status, 'unknown');
  assert.equal(phone.validate(input, { allowedTypes: ['mobile', 'fixedLine'] }).status, 'valid');
});

test('national prefixes are plan-specific and Italy retains significant zeros', () => {
  for (const data of [AT, DE, FR]) {
    const digits = data.types.mobile.example;
    const parsed = phone.parseOrThrow(`${data.nationalPrefix}${digits}`, { defaultCountry: data.country });
    assert.equal(parsed.nationalNumber, digits);
    assert.equal(parsed.normalization[0].code, 'NATIONAL_PREFIX_REMOVED');
  }
  const italian = phone.parseOrThrow(IT.types.fixedLine.example, { defaultCountry: 'IT' });
  assert.equal(italian.nationalNumber, IT.types.fixedLine.example);
  assert.equal(italian.nationalNumber[0], '0');
  assert.equal(phone.validate(italian).status, 'valid');
});

test('country context never overrides an explicit calling code and no plus is guessed', () => {
  assert.equal(phone.parseOrThrow(example(AT), { defaultCountry: 'DE' }).country, 'AT');
  assert.equal(phone.parseOrThrow(example(AT), { defaultCountry: 'ZZ' }).country, 'AT');
  assert.equal(phone.parse(AT.types.mobile.example).error.code, 'COUNTRY_REQUIRED');
  assert.equal(phone.parse(example(AT).slice(1)).error.code, 'COUNTRY_REQUIRED');
  assert.equal(phone.parseOrThrow(`00${example(DE).slice(1)}`, { defaultCountry: 'AT' }).country, 'DE');
});

test('partial NANP data resolves unloaded countries rather than misassigning them', () => {
  const onlyUS = createPhoneParser({ countries: [US] });
  assert.equal(onlyUS.parse(example(CA)).error.code, 'COUNTRY_NOT_LOADED');
  assert.equal(onlyUS.parse(example(CA)).error.details.country, 'CA');
  for (const countries of [[US, CA], [CA, US]]) {
    const partial = createPhoneParser({ countries });
    assert.equal(partial.parse(example(US)).value.country, 'US');
    assert.equal(partial.parse(example(CA)).value.country, 'CA');
    assert.equal(partial.parse('+18002345678').error.code, 'AMBIGUOUS_COUNTRY');
  }
});

test('nongeographic plans have no required ISO country', () => {
  const parsed = phone.parseOrThrow(example(nonGeographic, 'tollFree'));
  assert.equal(parsed.country, undefined);
  assert.equal(parsed.numberingPlan, '001-800');
  assert.equal(phone.validate(parsed).status, 'valid');
});

test('all four formats and extensions have stable roundtrips', () => {
  const parsed = phone.parseOrThrow(`${example(AT)} ext. 42`);
  assert.equal(parsed.extension, '42');
  assert.equal(phone.format(parsed, { format: 'E.164' }), example(AT));
  assert.equal(phone.format(parsed, { format: 'tel' }), `tel:${example(AT)};ext=42`);
  for (const format of ['national', 'international', 'tel']) {
    const reparsed = phone.parseOrThrow(phone.format(parsed, { format }), { defaultCountry: 'AT' });
    assert.equal(reparsed.number, parsed.number);
    assert.equal(reparsed.extension, parsed.extension);
  }
  for (const input of [`${example(AT)} x`, `${example(AT)} ext. abc`, `tel:${example(AT)};ext=`, `tel:${example(AT)};ext=1;ext=2`]) assert.equal(phone.parse(input).ok, false);
});

test('phone-context is repeatable and explicit unsupported URI semantics are reported', () => {
  const input = 'tel:5551234;phone-context=+1-213;ext=42';
  const contextual = createPhoneParser({ countries: [US], phoneContexts: { '+1-213': '+1213' } });
  const expected = contextual.parse(input);
  assert.equal(expected.value.number, '+12135551234');
  for (let i = 0; i < 50; i++) assert.deepEqual(contextual.parse(input), expected);
  assert.equal(phone.parse('tel:5551234;phone-context=example.com').error.code, 'UNSUPPORTED_PHONE_CONTEXT');
  assert.equal(phone.parse(`tel:${example(AT)};isub=10`).error.code, 'UNSUPPORTED_URI_PARAMETER');
  assert.equal(phone.parse('tel:5551234').error.code, 'COUNTRY_REQUIRED');
});

test('Unicode digit normalization is controlled, never a generic non-digit strip', () => {
  for (const base of [0x0660, 0x06f0, 0x0966, 0xff10]) {
    const input = example(AT).replace(/[0-9]/gu, char => String.fromCodePoint(base + Number(char)));
    assert.equal(phone.parseOrThrow(input).number, example(AT));
    assert.equal(phone.parse(input).diagnostics[0].code, 'UNICODE_DIGITS_NORMALIZED');
  }
  assert.equal(phone.parse('+４３banana６６４１２３４５６').ok, false);
});

test('short, long and length-gap results reflect the actual available rules', () => {
  assert.equal(phone.validate('+431').checks.length.reasons[0].code, 'TOO_SHORT');
  assert.equal(phone.validate('+436641234567890123').checks.length.reasons[0].code, 'TOO_LONG');
  assert.equal(phoneParser.validate('+48222333').status, 'invalid'); // upstream issue 478
  const gap = structuredClone(AT);
  gap.general.possibleLengths = [4, 6];
  assert.equal(createPhoneParser({ countries: [gap] }).validate('+4312345').checks.length.reasons[0].code, 'INVALID_LENGTH');
});

test('parser instances isolate configuration, metadata and repeated results', () => {
  const before = JSON.stringify(AT);
  const mutable = structuredClone(AT);
  const parser = createPhoneParser({ countries: [mutable] });
  mutable.general.pattern = '0';
  const first = parser.parse(example(AT));
  first.value.nationalNumber = 'changed';
  assert.equal(parser.parseOrThrow(example(AT)).nationalNumber, AT.types.mobile.example);
  assert.equal(parser.validate(example(AT)).status, 'valid');
  assert.throws(() => { parser.getCountryMetadata('AT').general.pattern = '0'; }, TypeError);
  assert.throws(() => { parser.getMetadataInfo().countries.push('ZZ'); }, TypeError);
  assert.equal(JSON.stringify(AT), before);
});

test('configuration and programming errors are visible', () => {
  assert.throws(() => createPhoneParser({ countries: [AT, AT] }), TypeError);
  assert.throws(() => createPhoneParser({ countries: [{}] }), TypeError);
  const badRegex = structuredClone(AT);
  badRegex.general.pattern = '[';
  assert.throws(() => createPhoneParser({ countries: [badRegex] }), SyntaxError);
  assert.throws(() => phone.validate(example(AT), { profile: 'fast' }), TypeError);
  assert.throws(() => phone.validate(example(AT), { allowedTypes: 'mobile' }), TypeError);
  assert.throws(() => phone.format(phone.parseOrThrow(example(AT)), { format: 'csv' }), TypeError);
});
