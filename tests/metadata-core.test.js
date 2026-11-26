import test from 'node:test';
import assert from 'node:assert/strict';
import all from '../data/all.js';
import { createPhoneParser } from '../src/index.js';
import { phoneParser as phone } from '../src/all.js';

const examples = all.flatMap((country) => Object.entries(country.types)
  .filter(([, type]) => type.example)
  .map(([type, rule]) => ({ country, type, national: rule.example, number: `+${country.callingCode}${rule.example}` })));

test('all 1,140 upstream examples parse and validate, or explicitly report shared-plan ambiguity', () => {
  let unambiguous = 0, ambiguous = 0;
  for (const example of examples) {
    const result = phone.parse(example.number);
    if (!result.ok) {
      assert.equal(result.error.code, 'AMBIGUOUS_COUNTRY', `${example.country.id}/${example.type}`);
      assert(result.error.details.candidates.length > 1);
      assert.equal(phone.validate(example.number).status, 'unknown');
      ambiguous++;
      continue;
    }
    assert.equal(result.value.number, example.number);
    assert.equal(phone.validate(result.value).status, 'valid', `${example.country.id}/${example.type}`);
    assert(result.value.type.types.includes(example.type), `${example.country.id}/${example.type}`);
    unambiguous++;
  }
  assert.equal(unambiguous + ambiguous, 1140);
  assert.equal(unambiguous, 1035);
  assert.equal(ambiguous, 105);
});

test('all upstream examples recover from national and international display formatting', () => {
  for (const example of examples) {
    const result = phone.parse(example.number);
    if (!result.ok) {
      assert.equal(result.error.code, 'AMBIGUOUS_COUNTRY');
      continue;
    }
    for (const format of ['national', 'international']) {
      const display = phone.format(result.value, { format });
      const recovered = phone.parse(display, { defaultCountry: example.country.id });
      assert(recovered.ok, `${example.country.id}/${example.type}: ${display}: ${recovered.error?.code}`);
      assert.equal(recovered.value.number, example.number, `${example.country.id}/${example.type}: ${display}`);
    }
  }
});

test('national context resolves every upstream example, including shared service ranges', () => {
  for (const example of examples) {
    const result = phone.parse(example.national, { defaultCountry: example.country.id });
    assert(result.ok, `${example.country.id}/${example.type}: ${result.error?.code}`);
    assert.equal(result.value.number, example.number, `${example.country.id}/${example.type}`);
    assert.equal(result.value.numberingPlan, example.country.id, `${example.country.id}/${example.type}`);
    assert.equal(phone.validate(result.value).status, 'valid', `${example.country.id}/${example.type}`);
    const national = phone.format(result.value, { format: 'national' });
    const recovered = phone.parse(national, { defaultCountry: example.country.id });
    assert(recovered.ok, `${example.country.id}/${example.type}: ${national}: ${recovered.error?.code}`);
    assert.equal(recovered.value.number, example.number, `${example.country.id}/${example.type}: ${national}`);
  }
});

test('documented prefix transformations roundtrip without guessing digits', () => {
  // Inputs are domestic forms of the upstream type example, using its explicit transform rule.
  for (const [country, input, expected] of [
    ['AR', '011 15-2345-6789', '+5491123456789'],
    ['BR', '021 11 96123-4567', '+5511961234567'],
    ['AG', '4601234', '+12684601234'],
    ['GG', '256789', '+441481256789'],
    ['SM', '886377', '+3780549886377'],
  ]) {
    const result = phone.parse(input, { defaultCountry: country });
    assert(result.ok, `${country}: ${result.error?.code}`);
    assert.equal(result.value.number, expected, country);
    assert.equal(phone.validate(result.value).status, 'valid', country);
    assert(result.diagnostics.some((diagnostic) => diagnostic.code === 'NATIONAL_PREFIX_TRANSFORMED'), country);
  }
});

test('partial shared-code parsers identify unloaded geographic peers and retain shared ambiguity', () => {
  const us = all.find((country) => country.id === 'US');
  const ca = all.find((country) => country.id === 'CA');
  const justUS = createPhoneParser({ countries: [us] });
  const justCA = createPhoneParser({ countries: [ca] });
  const canadaNumber = `+1${ca.types.fixedLine.example}`;
  const usNumber = `+1${us.types.fixedLine.example}`;
  assert.equal(justUS.parse(canadaNumber).error.code, 'COUNTRY_NOT_LOADED');
  assert.equal(justCA.parse(usNumber).error.code, 'COUNTRY_NOT_LOADED');
  assert.equal(justUS.parse(`+1${us.types.tollFree.example}`).error.code, 'AMBIGUOUS_COUNTRY');
  assert.equal(justCA.parse(`+1${ca.types.tollFree.example}`).error.code, 'AMBIGUOUS_COUNTRY');
  assert.equal(phone.parse(`+1${us.types.tollFree.example}`, { defaultCountry: 'US' }).error.code, 'AMBIGUOUS_COUNTRY');
});
