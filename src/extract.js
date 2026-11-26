/**
 * Offline phone-number extraction. Offsets are UTF-16 string offsets into the
 * unchanged source; normalization is performed only by the supplied parser.
 * This module deliberately has no import of country data.
 */
import { normalizeDigits } from './normalize.js';

const DIGIT = '0-9０-９٠-٩۰-۹०-९';
const LETTER_OR_DIGIT = /[\p{L}\p{N}_]/u;
const DEFAULT_MAX_TEXT_LENGTH = 1_000_000;
const DEFAULT_MAX_CANDIDATES = 10_000;

function abortIfRequested(signal) {
  if (signal?.aborted) {
    const error = new Error('Phone-number extraction was aborted.', { cause: signal.reason });
    error.name = 'AbortError';
    throw error;
  }
}

function checkOptions(text, options) {
  if (typeof text !== 'string') throw new TypeError('text must be a string');
  if (!options || typeof options.parser?.parse !== 'function' || typeof options.parser?.validate !== 'function') {
    throw new TypeError('options.parser must be a phone parser');
  }
  for (const key of ['maxTextLength', 'maxCandidates']) {
    if (options[key] !== undefined && (!Number.isSafeInteger(options[key]) || options[key] < 1)) {
      throw new RangeError(`${key} must be a positive safe integer`);
    }
  }
  if (text.length > (options.maxTextLength ?? DEFAULT_MAX_TEXT_LENGTH)) {
    throw new RangeError('Text exceeds maxTextLength; split at a paragraph boundary and retain each chunk offset.');
  }
  if (options.leniency !== undefined && !['strict', 'possible'].includes(options.leniency)) {
    throw new TypeError('leniency must be strict or possible');
  }
  if (options.boundary !== undefined && !['strict', 'loose'].includes(options.boundary)) {
    throw new TypeError('boundary must be strict or loose');
  }
  if (options.onRejected !== undefined && typeof options.onRejected !== 'function') {
    throw new TypeError('onRejected must be a function');
  }
}

function reject(options, raw, start, end, reasons) {
  if (options.diagnostics) options.onRejected?.({ raw, start, end, reasons });
}

function previousCodePoint(text, offset) {
  if (offset === 0) return '';
  const previous = text.charCodeAt(offset - 1);
  const start = previous >= 0xdc00 && previous <= 0xdfff && offset > 1 ? offset - 2 : offset - 1;
  return String.fromCodePoint(text.codePointAt(start));
}

function trimUnmatchedClosingBracket(value) {
  let open = [...value].filter(character => character === '(').length;
  let closed = [...value].filter(character => character === ')').length;
  while (closed > open && value.endsWith(')')) {
    value = value.slice(0, -1);
    closed--;
  }
  return value;
}

function looksLikeDate(value) {
  const normalized = normalizeDigits(value).replace(/[\u2010-\u2015\u2212]/gu, '-');
  // Calendar-shaped identifiers are common false positives in variable-length
  // plans. This is a lexical exclusion, not a claim of calendar validity.
  return /^(?:[12]\d{3}([./-])(?:0?[1-9]|1[0-2])\1(?:0?[1-9]|[12]\d|3[01])|(?:0?[1-9]|[12]\d|3[01])([./-])(?:0?[1-9]|1[0-2])\2[12]\d{3})$/u.test(normalized);
}

/**
 * Yield accepted candidates incrementally. Stop iteration with break/return,
 * or abort the supplied signal between next() calls. No result cache is kept.
 * @param {string} text Original text.
 * @param {import('./extract.js').ExtractionOptions} options Extraction options.
 * @returns {Generator<import('./extract.js').PhoneMatch>}
 */
export function* iteratePhoneNumbers(text, options) {
  checkOptions(text, options);
  abortIfRequested(options.signal);
  // New RegExp per iterator: no shared lastIndex state. A plus sign always
  // starts a new candidate, while commas/newlines terminate the current one.
  const candidatePattern = new RegExp(
    `(?:\\+|\\()?[${DIGIT}](?:[${DIGIT} \\t\\u00a0\\u202f()./\\-\\u2010-\\u2015\\u2212]*[${DIGIT}])?\\)?` +
    `(?:[ \\t]*(?:ext\\.?|extension|x|#)[ \\t]*[${DIGIT}]{1,20})?`,
    'giu',
  );
  let candidates = 0;
  for (const match of text.matchAll(candidatePattern)) {
    abortIfRequested(options.signal);
    if (++candidates > (options.maxCandidates ?? DEFAULT_MAX_CANDIDATES)) {
      throw new RangeError('Candidate count exceeds maxCandidates');
    }
    const raw = trimUnmatchedClosingBracket(match[0]);
    const start = match.index;
    const end = start + raw.length;
    if (raw.length > 256) {
      reject(options, raw, start, end, ['CANDIDATE_TOO_LONG']);
      continue;
    }
    const left = previousCodePoint(text, start);
    const right = end < text.length ? String.fromCodePoint(text.codePointAt(end)) : '';
    if (left === '+') {
      reject(options, raw, start, end, ['MALFORMED_PREFIX']);
      continue;
    }
    if (options.boundary !== 'loose' && (LETTER_OR_DIGIT.test(left) || LETTER_OR_DIGIT.test(right))) {
      reject(options, raw, start, end, ['ADJACENT_IDENTIFIER']);
      continue;
    }
    if (options.excludeDates !== false && looksLikeDate(raw)) {
      reject(options, raw, start, end, ['DATE_LIKE_CANDIDATE']);
      continue;
    }
    if (!raw.startsWith('+') && !options.defaultCountry) {
      reject(options, raw, start, end, ['COUNTRY_REQUIRED']);
      continue;
    }
    const parsed = options.parser.parse(raw, { defaultCountry: options.defaultCountry });
    if (!parsed.ok) {
      reject(options, raw, start, end, [parsed.error.code]);
      continue;
    }
    const validation = options.parser.validate(raw, {
      defaultCountry: options.defaultCountry,
      profile: options.leniency ?? 'strict',
    });
    if (validation.status !== 'valid') {
      const reasons = Object.values(validation.checks).flatMap(check => check.reasons.map(reason => typeof reason === 'string' ? reason : reason.code));
      reject(options, raw, start, end, reasons.length ? reasons : ['VALIDATION_RULES_UNAVAILABLE']);
      continue;
    }
    yield { raw, start, end, parsed: parsed.value, validation };
  }
}

/** Collect the incremental iterator into an array. */
export function extractPhoneNumbers(text, options) {
  return [...iteratePhoneNumbers(text, options)];
}
