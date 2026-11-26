/** Framework-independent beforeinput editing; imports no metadata or DOM APIs. */
import { normalizeDigits } from './normalize.js';

const DIGITS = /[0-9０-９٠-٩۰-۹०-९]/u;
const SEPARATOR = /[\s()./\-\u2010-\u2015\u2212]/u;

function splitPartial(value) {
  const normalized = normalizeDigits(value);
  const match = /(?:;ext=|\bext(?:ension)?\.?\s*|[x#])\s*([0-9]*)$/iu.exec(normalized);
  const main = match ? normalized.slice(0, match.index) : normalized;
  const extension = match?.[1];
  const valid = /^\s*\+?[0-9\s()./\-\u2010-\u2015\u2212]*$/u.test(main) && !/[\r\n\u2028\u2029]/u.test(main);
  const number = main.replace(/[\s()./\-\u2010-\u2015\u2212]/gu, '');
  return { number, extension, valid, normalized: number + (match ? `;ext=${extension}` : '') };
}

function tokenCount(value, end) {
  return [...value.slice(0, end)].filter(character => DIGITS.test(character) || character === '+').length;
}

function positionForTokens(value, count) {
  if (count === 0) return 0;
  let seen = 0;
  for (let index = 0; index < value.length; index++) {
    if (DIGITS.test(value[index]) || value[index] === '+') {
      if (++seen === count) return index + 1;
    }
  }
  return value.length;
}

function applyOperation(state, operation) {
  const { value } = state;
  let start = state.selectionStart;
  let end = state.selectionEnd;
  const type = operation.inputType;
  if (type === 'format' || type === 'countryChange' || type === 'compositionEnd') {
    return { value, selectionStart: start, selectionEnd: end };
  }
  if (type.startsWith('delete')) {
    if (start === end && type === 'deleteContentBackward' && start > 0) {
      // Skip generated punctuation, then delete the previous actual input
      // character. This makes a backspace at a bracket or space make progress.
      start--;
      while (start > 0 && SEPARATOR.test(value[start])) start--;
      // At an opening bracket there is no preceding digit to remove. Delete
      // the first following digit rather than re-inserting the same bracket
      // forever at the same caret position.
      if (start === 0 && SEPARATOR.test(value[start])) {
        while (end < value.length && SEPARATOR.test(value[end])) end++;
        if (end < value.length) end++;
      }
    } else if (start === end && type === 'deleteContentForward' && end < value.length) {
      while (end < value.length && SEPARATOR.test(value[end])) end++;
      if (end < value.length) end++;
    } else if (start === end && type === 'deleteByCut') {
      return { value, selectionStart: start, selectionEnd: end };
    }
    return { value: value.slice(0, start) + value.slice(end), selectionStart: start, selectionEnd: start };
  }
  if (type.startsWith('insert')) {
    const data = operation.data ?? '';
    const position = start + data.length;
    return {
      value: value.slice(0, start) + data + value.slice(end),
      selectionStart: position,
      selectionEnd: position,
    };
  }
  throw new TypeError(`Unsupported inputType: ${type}`);
}

function matches(pattern, value) {
  return new RegExp(`^(?:${pattern})$`, 'u').test(value);
}

function leadingMatches(patterns, value) {
  return !patterns?.length || new RegExp(`^(?:${patterns.at(-1)})`, 'u').test(value);
}

function applyNationalPrefix(template, metadata, format) {
  const rule = format.nationalPrefixFormattingRule;
  if (!rule) return template;
  const firstGroup = template.match(/\$\d/u)?.[0];
  if (!firstGroup) return template;
  return template.replace(firstGroup, rule.replaceAll('$NP', metadata.nationalPrefix ?? '').replaceAll('$FG', firstGroup));
}

function partialNationalFormat(digits, metadata, international) {
  if (!metadata || !digits) return digits;
  let national = digits;
  let prefix = '';
  const trunk = metadata.nationalPrefix;
  // Never inject a trunk prefix. Only move it into the format when it was
  // supplied by the user; significant zeros such as Italy's remain untouched.
  if (!international && trunk && /^\d+$/u.test(trunk) && digits.startsWith(trunk)) {
    prefix = trunk;
    national = digits.slice(trunk.length);
  }
  if (!national) return digits;
  for (const format of metadata.formats ?? []) {
    if (!leadingMatches(format.leadingDigits, national)) continue;
    const pattern = new RegExp(`^(?:${format.pattern})$`, 'u');
    // Padding is used solely to discover metadata grouping boundaries. Every
    // output is checked against the actual entered digits before being used.
    for (let length = national.length; length <= 17; length++) {
      const candidate = national.padEnd(length, '0');
      if (!pattern.test(candidate)) continue;
      let template = international ? format.internationalFormat ?? format.format : format.format;
      if (!template || template === 'NA') continue;
      if (!international && prefix) template = applyNationalPrefix(template, metadata, format);
      let full = candidate.replace(pattern, template);
      // A few upstream formats omit the prefix rule; preserve an entered trunk.
      if (prefix && full.replace(/\D/gu, '').startsWith(prefix + national) === false) full = prefix + full;
      const entered = prefix + national;
      let count = 0;
      let cut = 0;
      for (let index = 0; index < full.length; index++) {
        if (/[0-9]/u.test(full[index])) count++;
        if (count === entered.length) { cut = index + 1; break; }
      }
      const formatted = full.slice(0, cut);
      if (formatted.replace(/\D/gu, '') === digits) return formatted;
    }
  }
  return digits;
}

function metadataForPartial(parser, number, defaultCountry) {
  if (!number.startsWith('+')) return defaultCountry ? parser.getCountryMetadata(defaultCountry) : undefined;
  const available = parser.getMetadataInfo().supportedNumberingPlans ?? parser.getMetadataInfo().supportedCountries;
  const matches = available.map(id => parser.getCountryMetadata(id)).filter(metadata =>
    metadata && number.slice(1).startsWith(metadata.callingCode));
  if (!matches.length) return undefined;
  const longestCode = Math.max(...matches.map(metadata => metadata.callingCode.length));
  const candidates = matches.filter(metadata => metadata.callingCode.length === longestCode);
  if (candidates.length === 1) return candidates[0];
  const national = number.slice(1 + longestCode);
  const identified = candidates.filter(metadata => metadata.leadingDigits &&
    new RegExp(`^(?:${metadata.leadingDigits})`, 'u').test(national));
  return identified.length === 1 ? identified[0] : undefined;
}

function checkArguments(parser, state, operation, options) {
  if (!parser || typeof parser.parse !== 'function' || typeof parser.getCountryMetadata !== 'function') {
    throw new TypeError('parser must be a phone parser');
  }
  if (typeof state?.value !== 'string') throw new TypeError('state.value must be a string');
  if (state.value.length > 1_024) throw new RangeError('Input value exceeds 1,024 UTF-16 units');
  if (!Number.isInteger(state.selectionStart) || !Number.isInteger(state.selectionEnd) ||
      state.selectionStart < 0 || state.selectionEnd < state.selectionStart || state.selectionEnd > state.value.length) {
    throw new RangeError('Selection must be an ordered range inside state.value');
  }
  if (typeof operation?.inputType !== 'string') throw new TypeError('operation.inputType must be a string');
  if (operation.data != null && typeof operation.data !== 'string') throw new TypeError('operation.data must be a string or null');
  if ((operation.data?.length ?? 0) > 1_024) throw new RangeError('Inserted data exceeds 1,024 UTF-16 units');
  if (options.mode !== undefined && !['national', 'international'].includes(options.mode)) throw new TypeError('mode must be national or international');
}

/**
 * Apply one beforeinput operation to the previous value and UTF-16 selection.
 * During IME composition the edited display is returned untouched.
 * @param {import('./index.js').PhoneParser} parser
 * @param {import('./input.js').PhoneInputState} state
 * @param {import('./input.js').PhoneInputOperation} operation
 * @param {import('./input.js').PhoneInputOptions} [options]
 * @returns {import('./input.js').PhoneInputResult}
 */
export function editPhoneInput(parser, state, operation, options = {}) {
  checkArguments(parser, state, operation, options);
  const edited = applyOperation(state, operation);
  if (edited.value.length > 1_024) throw new RangeError('Edited value exceeds 1,024 UTF-16 units');
  const partial = splitPartial(edited.value);
  const base = { ...edited, normalized: partial.normalized, state: 'incomplete', composing: !!operation.isComposing };
  if (operation.isComposing) return base;
  if (!partial.number && partial.extension === undefined) return { ...base, value: '', selectionStart: 0, selectionEnd: 0, state: 'empty' };
  if (!partial.valid || partial.number.length > 24 || (partial.extension?.length ?? 0) > 20) return { ...base, state: 'invalid' };
  const parseInput = partial.number + (partial.extension ? `;ext=${partial.extension}` : '');
  const result = parser.parse(parseInput, { defaultCountry: options.defaultCountry });
  const validation = parser.validate(parseInput, { defaultCountry: options.defaultCountry, profile: 'possible' });
  const complete = result.ok && validation.status === 'valid' && partial.extension !== '';
  let value;
  if (complete) {
    value = parser.format(result.value, { format: options.mode ?? (partial.number.startsWith('+') ? 'international' : 'national') });
    // A national display may add a prefix for an international source. Guard
    // the semantic digit sequence: formatting must never synthesize digits.
    if (splitPartial(value).number.replace(/^\+/u, '') !== partial.number.replace(/^\+/u, '')) value = undefined;
  }
  if (!value) {
    const metadata = metadataForPartial(parser, partial.number, options.defaultCountry);
    if (partial.number.startsWith('+') && metadata) {
      const prefix = `+${metadata.callingCode}`;
      const digits = partial.number.slice(prefix.length);
      value = prefix + (digits ? ` ${partialNationalFormat(digits, metadata, true)}` : '');
    } else {
      value = partialNationalFormat(partial.number, metadata, false);
    }
    if (partial.extension !== undefined) value += ` ext. ${partial.extension}`;
  }
  const startTokens = tokenCount(edited.value, edited.selectionStart);
  const endTokens = tokenCount(edited.value, edited.selectionEnd);
  // A caret at the previous end stays at the new end, including extension
  // markers; edits in the middle stay attached to the same semantic digit.
  const start = edited.selectionStart === edited.value.length ? value.length : positionForTokens(value, startTokens);
  const end = edited.selectionEnd === edited.value.length ? value.length : positionForTokens(value, endTokens);
  const invalid = validation.status === 'invalid' && Object.values(validation.checks).some(check =>
    check.reasons.some(reason => ['TOO_LONG', 'INVALID_EXTENSION', 'INVALID_INPUT_TYPE', 'NOT_A_PHONE_NUMBER'].includes(typeof reason === 'string' ? reason : reason.code)));
  return { value, selectionStart: start, selectionEnd: end, normalized: partial.normalized,
    state: complete ? 'complete' : invalid ? 'invalid' : 'incomplete', composing: false };
}

/** Bind editing to an isolated parser instance. */
export function createPhoneInput(parser) {
  if (typeof parser?.parse !== 'function') throw new TypeError('parser must be a phone parser');
  return Object.freeze({ edit: (state, operation, options) => editPhoneInput(parser, state, operation, options) });
}
