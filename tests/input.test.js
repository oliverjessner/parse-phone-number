import test from 'node:test';
import assert from 'node:assert/strict';
import { createPhoneParser } from '../src/index.js';
import { createPhoneInput, editPhoneInput } from '../src/input.js';
import AT from '../countries/AT.js';
import DE from '../countries/DE.js';
import US from '../countries/US.js';

const parser = createPhoneParser({ countries: [AT, DE, US] });
const input = createPhoneInput(parser);
const caret = (value, position = value.length) => ({ value, selectionStart: position, selectionEnd: position });

test('pasted upstream example is complete and retains normalized digits', () => {
  const result = input.edit(caret(''), { inputType: 'insertFromPaste', data: '+43 664 123456' });
  assert.equal(result.state, 'complete');
  assert.equal(result.normalized, '+43664123456');
  assert.equal(result.selectionStart, result.value.length);
  assert.equal(parser.parse(result.value).value.number, '+43664123456');
});

test('every prefix of an international example preserves entered digits', () => {
  const source = '+43664123456';
  let result = caret('');
  for (let index = 0; index < source.length; index++) {
    result = input.edit(result, { inputType: 'insertText', data: source[index] });
    assert.equal(result.normalized, source.slice(0, index + 1));
    assert.equal(result.value.replace(/[^\d+]/gu, ''), source.slice(0, index + 1));
  }
  assert.equal(result.state, 'complete');
});

test('backspace after generated brackets deletes the preceding digit', () => {
  const result = input.edit(caret('(201) 555-0123', 5), { inputType: 'deleteContentBackward' }, { defaultCountry: 'US' });
  assert.equal(result.normalized, '205550123');
  assert.ok(result.selectionStart < result.value.length);
  assert.equal(result.value.replace(/\D/gu, ''), '205550123');
});

test('backspace immediately after an opening bracket makes progress', () => {
  const result = input.edit(caret('(201) 555-0123', 1), { inputType: 'deleteContentBackward' }, { defaultCountry: 'US' });
  assert.equal(result.normalized, '015550123');
  assert.notEqual(result.value, '(201) 555-0123');
});

test('forward delete at generated separators deletes next digit', () => {
  const result = input.edit(caret('(201) 555-0123', 4), { inputType: 'deleteContentForward' }, { defaultCountry: 'US' });
  assert.equal(result.normalized, '201550123');
  assert.equal(result.value.replace(/\D/gu, ''), '201550123');
  assert.ok(result.selectionStart < result.value.length);
});

test('middle insertion retains caret near inserted digit', () => {
  const result = input.edit(caret('0664 123456', 7), { inputType: 'insertText', data: '9' }, { defaultCountry: 'AT' });
  assert.equal(result.normalized, '06641293456');
  assert.equal(result.value[result.selectionStart - 1], '9');
  assert.ok(result.selectionStart < result.value.length);
});

test('replacing a selected range updates only selected digits', () => {
  const result = input.edit({ value: '0664 123456', selectionStart: 5, selectionEnd: 8 },
    { inputType: 'insertText', data: '789' }, { defaultCountry: 'AT' });
  assert.equal(result.normalized, '0664789456');
  assert.equal(result.value[result.selectionStart - 1], '9');
});

test('country change and format do not inject digits or reset a middle selection', () => {
  for (const inputType of ['countryChange', 'format', 'compositionEnd']) {
    const result = input.edit(caret('0664 12', 3), { inputType }, { defaultCountry: 'DE' });
    assert.equal(result.normalized, '066412');
    assert.equal(result.value.replace(/\D/gu, ''), '066412');
    assert.equal(result.selectionStart, 3);
  }
});

test('a selected range survives reformatting', () => {
  const result = input.edit({ value: '0664123456', selectionStart: 4, selectionEnd: 7 },
    { inputType: 'format' }, { defaultCountry: 'AT' });
  assert.equal(result.value.slice(0, result.selectionStart).replace(/\D/gu, ''), '0664');
  assert.equal(result.value.slice(0, result.selectionEnd).replace(/\D/gu, ''), '0664123');
});

test('extensions remain separate while editing and can be incomplete', () => {
  const result = input.edit(caret(''), { inputType: 'insertFromPaste', data: '+43 664 123456 x12' });
  assert.equal(result.normalized, '+43664123456;ext=12');
  assert.equal(result.state, 'complete');
  assert.equal(parser.parse(result.value).value.extension, '12');
  const pending = input.edit(caret('+43 664 123456 x'), { inputType: 'format' });
  assert.equal(pending.state, 'incomplete');
  assert.equal(pending.normalized, '+43664123456;ext=');
});

test('IME composition preserves the current display until it ends', () => {
  const result = input.edit(caret('０６'), { inputType: 'insertCompositionText', data: '６４', isComposing: true }, { defaultCountry: 'AT' });
  assert.equal(result.value, '０６６４');
  assert.equal(result.composing, true);
  assert.equal(result.selectionStart, 4);
  const ended = input.edit(result, { inputType: 'compositionEnd' }, { defaultCountry: 'AT' });
  assert.equal(ended.normalized, '0664');
  assert.equal(ended.composing, false);
});

test('controlled Unicode digits match the core and unsupported letters are invalid', () => {
  const result = input.edit(caret(''), { inputType: 'insertFromPaste', data: '+४३ ६६४ १२३४५६' });
  assert.equal(result.normalized, '+43664123456');
  assert.equal(result.state, 'complete');
  const invalid = input.edit(caret(''), { inputType: 'insertText', data: 'hello' });
  assert.equal(invalid.state, 'invalid');
  assert.equal(invalid.value, 'hello');
  assert.equal(input.edit(caret(''), { inputType: 'insertFromPaste', data: '0664\n123456' }, { defaultCountry: 'AT' }).state, 'invalid');
});

test('programmer errors remain visible', () => {
  assert.throws(() => editPhoneInput(parser, { value: '12', selectionStart: 3, selectionEnd: 3 }, { inputType: 'format' }), RangeError);
  assert.throws(() => input.edit(caret('12'), { inputType: 'historyUndo' }), TypeError);
});
