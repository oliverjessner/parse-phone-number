import callingCodes from '../data/calling-codes.js';
import { deepFreeze, normalizeDigits } from './normalize.js';

/** The only exception produced by parseOrThrow for ordinary input failures. */
export class PhoneParseError extends Error {
  constructor(error, diagnostics = []) {
    super(error.code);
    this.name = 'PhoneParseError';
    this.code = error.code;
    this.details = error.details;
    this.diagnostics = diagnostics;
  }
}

const fail = (code, details = {}, diagnostics = []) => ({ ok: false, error: { code, details }, diagnostics });
const check = (status, reasons = []) => ({ status, reasons });
const reason = (code, details = {}) => ({ code, details });
const unavailable = new Set(['COUNTRY_NOT_LOADED', 'UNSUPPORTED_NUMBERING_PLAN', 'COUNTRY_REQUIRED', 'AMBIGUOUS_COUNTRY', 'UNSUPPORTED_PHONE_CONTEXT']);
const formats = new Set(['national', 'international', 'E.164', 'tel']);

function lexical(input, phoneContexts) {
  if (typeof input !== 'string') return fail('INVALID_INPUT_TYPE', { expected: 'string' });
  if (!input.trim()) return fail('EMPTY_INPUT');
  if (input.length > 512) return fail('INPUT_TOO_LONG', { maximum: 512 });
  const diagnostics = [];
  let value = input.trim();
  if (value !== input) diagnostics.push(reason('WHITESPACE_TRIMMED'));
  const normalized = normalizeDigits(value);
  if (normalized !== value) diagnostics.push(reason('UNICODE_DIGITS_NORMALIZED'));
  value = normalized;
  let extension;
  if (/^tel:/iu.test(value)) {
    if (/\s/u.test(value)) return fail('INVALID_TEL_URI', { cause: 'whitespace' }, diagnostics);
    const [subscriber, ...parameters] = value.slice(4).split(';');
    if (!/^\+?[0-9().-]+$/u.test(subscriber)) return fail('INVALID_TEL_URI', { cause: 'subscriber syntax' }, diagnostics);
    value = subscriber;
    const params = new Map();
    for (const parameter of parameters) {
      const eq = parameter.indexOf('=');
      const key = parameter.slice(0, eq).toLowerCase();
      if (eq < 1 || params.has(key)) return fail('INVALID_TEL_URI', {}, diagnostics);
      params.set(key, parameter.slice(eq + 1));
    }
    for (const key of params.keys()) {
      if (!['ext', 'phone-context'].includes(key)) return fail('UNSUPPORTED_URI_PARAMETER', { parameter: key }, diagnostics);
    }
    extension = params.get('ext');
    const context = params.get('phone-context');
    if (context !== undefined) {
      if (value.startsWith('+')) return fail('INVALID_TEL_URI', { parameter: 'phone-context' }, diagnostics);
      const globalContext = /^\+[0-9().-]+$/u.test(context) && /[0-9]/u.test(context);
      const domainContext = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*[a-z](?:[a-z0-9-]*[a-z0-9])?\.?$/iu.test(context);
      if (!globalContext && !domainContext) return fail('INVALID_TEL_URI', { parameter: 'phone-context' }, diagnostics);
      // RFC 3966 contexts identify a scope, not necessarily a dialable prefix.
      // Resolve only an explicit application mapping; never infer global digits.
      const prefix = phoneContexts?.get(context);
      if (!prefix) return fail('UNSUPPORTED_PHONE_CONTEXT', { context }, diagnostics);
      value = prefix + value;
      diagnostics.push(reason('PHONE_CONTEXT_RESOLVED', { context }));
    } else if (!value.startsWith('+')) {
      return fail('COUNTRY_REQUIRED', { parameter: 'phone-context' }, diagnostics);
    }
  } else {
    const ext = /\s*(?:ext(?:ension)?\.?\s*:?|x|#|;ext=)\s*(.*)$/iu.exec(value);
    if (ext) {
      extension = ext[1];
      value = value.slice(0, ext.index);
    }
  }
  if (extension !== undefined && !/^[0-9]{1,20}$/u.test(extension)) return fail('INVALID_EXTENSION', { maximum: 20 }, diagnostics);
  if (!/^\+?[0-9\s()./\-\u2010-\u2015\u2212]+$/u.test(value) || /[\r\n]/u.test(value)) return fail('NOT_A_PHONE_NUMBER', {}, diagnostics);
  let depth = 0;
  for (const char of value) {
    if (char === '(' && ++depth > 1) return fail('NOT_A_PHONE_NUMBER', { cause: 'parentheses' }, diagnostics);
    if (char === ')' && --depth < 0) return fail('NOT_A_PHONE_NUMBER', { cause: 'parentheses' }, diagnostics);
  }
  if (depth) return fail('NOT_A_PHONE_NUMBER', { cause: 'parentheses' }, diagnostics);
  const compact = value.replace(/[\s()./\-\u2010-\u2015\u2212]/gu, '');
  if (!/[0-9]/u.test(compact)) return fail('NOT_A_PHONE_NUMBER', {}, diagnostics);
  if (compact !== value) diagnostics.push(reason('SEPARATORS_REMOVED'));
  return { ok: true, compact, extension, diagnostics };
}

/** Bind immutable country metadata once. No country registry or global caches.
 * @param {{countries: import('./index.js').CountryMetadata[]}} configuration
 * @returns {import('./index.js').PhoneParser}
 */
export function createPhoneParser({ countries, phoneContexts = {} } = { countries: [] }) {
  if (!Array.isArray(countries)) throw new TypeError('countries must be an array of country metadata');
  if (!phoneContexts || typeof phoneContexts !== 'object' || Array.isArray(phoneContexts)) throw new TypeError('phoneContexts must map contexts to explicit global prefixes');
  const contexts = new Map(Object.entries(phoneContexts));
  for (const [context, prefix] of contexts) {
    if (!context || typeof prefix !== 'string' || !/^\+[1-9][0-9]{0,14}$/u.test(prefix)) throw new TypeError('phoneContexts values must be explicit global digit prefixes');
  }
  const byId = new Map();
  const byCode = new Map();
  const expressions = new Map();
  function regex(pattern, full = true) {
    const key = `${full}:${pattern}`;
    return expressions.getOrInsertComputed(key, () => new RegExp(full ? `^(?:${pattern})$` : `^(?:${pattern})`, 'u'));
  }
  const matches = (pattern, digits, full = true) => Boolean(pattern) && regex(pattern, full).test(digits);
  for (const source of countries) {
    if (!source || typeof source.id !== 'string' || !/^[1-9][0-9]{0,2}$/u.test(source.callingCode) || !source.general || !Array.isArray(source.general.possibleLengths)) {
      throw new TypeError('Invalid country metadata');
    }
    const validLengths = lengths => Array.isArray(lengths) && lengths.every(length => Number.isInteger(length) && length > 0 && length <= 17);
    if (!validLengths(source.general.possibleLengths) ||
      !['full', 'partial', 'none'].includes(source.coverage?.validation) || !['full', 'partial', 'none'].includes(source.coverage?.types)) throw new TypeError('Invalid metadata lengths or coverage');
    if (!source.types || typeof source.types !== 'object' || Array.isArray(source.types) || !Array.isArray(source.formats) || !Array.isArray(source.callingCodeRegions)) throw new TypeError('Invalid metadata rules');
    for (const key of ['nationalPrefix', 'nationalPrefixForParsing', 'nationalPrefixTransformRule', 'internationalPrefix', 'leadingDigits']) {
      if (source[key] !== undefined && typeof source[key] !== 'string') throw new TypeError(`Metadata ${key} must be a string`);
    }
    for (const rule of [source.general, ...Object.values(source.types ?? {})]) {
      if (rule.pattern !== undefined && typeof rule.pattern !== 'string') throw new TypeError('Metadata patterns must be strings');
      if (!validLengths(rule.possibleLengths) || (rule.localOnlyLengths !== undefined && !validLengths(rule.localOnlyLengths))) throw new TypeError('Metadata lengths must be integer arrays');
      if (source.coverage.types === 'full' && rule !== source.general && !rule.pattern) throw new TypeError('Full type rules require a pattern');
    }
    if (source.coverage.validation === 'full' && !source.general.pattern) throw new TypeError('Full validation requires a general pattern');
    if (byId.has(source.id)) throw new TypeError(`Duplicate numbering plan: ${source.id}`);
    const data = deepFreeze(structuredClone(source));
    for (const pattern of [data.general.pattern, data.leadingDigits, data.nationalPrefixForParsing, data.internationalPrefix,
      ...Object.values(data.types ?? {}).map(type => type.pattern),
      ...(data.formats ?? []).flatMap(format => [format.pattern, ...(format.leadingDigits ?? [])]),
      ...(data.callingCodeRegions ?? []).flatMap(region => [region.generalPattern, region.typesPattern, region.leadingDigits])]) {
      if (pattern) { regex(pattern); regex(pattern, false); }
    }
    byId.set(data.id, data);
    byCode.getOrInsertComputed(data.callingCode, () => []).push(data);
  }
  const loaded = [...byId.values()];
  const info = deepFreeze({
    source: loaded[0]?.provenance?.source ?? null,
    version: loaded[0]?.provenance?.version ?? null,
    ...loaded[0]?.provenance,
    supportedCountries: loaded.filter(data => data.country).map(data => data.country),
    countries: loaded.filter(data => data.country).map(data => data.country),
    supportedNumberingPlans: loaded.map(data => data.id),
    snapshots: [...new Map(loaded.map(data => [JSON.stringify(data.provenance), data.provenance])).values()],
    coverage: loaded.map(data => ({ id: data.id, ...data.coverage })),
  });

  function typesFor(data, nationalNumber) {
    if (data.coverage?.types !== 'full') return { status: 'unknown', types: [], reason: 'TYPE_RULES_UNAVAILABLE' };
    const types = Object.entries(data.types ?? {})
      .filter(([, rule]) => (!rule.possibleLengths || rule.possibleLengths.includes(nationalNumber.length)) && matches(rule.pattern, nationalNumber))
      .map(([type]) => type);
    return { status: types.length === 1 ? 'known' : types.length > 1 ? 'ambiguous' : 'unknown', types, ...(!types.length ? { reason: 'NO_TYPE_MATCH' } : {}) };
  }

  function selectCountry(code, digits, nationalContext, diagnostics) {
    const group = byCode.get(code);
    if (!group) return fail('COUNTRY_NOT_LOADED', { callingCode: code }, diagnostics);
    const peers = group[0].callingCodeRegions?.length ? group[0].callingCodeRegions : group.map(data => ({
      id: data.id, country: data.country, leadingDigits: data.leadingDigits, generalPattern: data.general.pattern,
      typesPattern: Object.values(data.types ?? {}).map(type => `(?:${type.pattern})`).join('|'),
    }));
    // A national input has an explicit region context, including shared service ranges.
    const contextual = nationalContext && peers.find(peer => peer.id === nationalContext && matches(peer.typesPattern, digits));
    if (contextual) return { ok: true, data: byId.get(contextual.id) };
    let candidates;
    const leading = peers.filter(peer => matches(peer.leadingDigits, digits, false));
    if (leading.length) candidates = leading;
    else {
      candidates = peers.filter(peer => !peer.leadingDigits && matches(peer.typesPattern, digits));
      if (!candidates.length) candidates = peers.filter(peer => !peer.leadingDigits && matches(peer.generalPattern, digits));
      if (!candidates.length) candidates = peers;
    }
    if (candidates.length > 1 && nationalContext) {
      const contextual = candidates.find(peer => peer.id === nationalContext);
      if (contextual) candidates = [contextual];
    }
    if (candidates.length !== 1) return fail('AMBIGUOUS_COUNTRY', { callingCode: code, candidates: candidates.map(peer => peer.id) }, diagnostics);
    const data = byId.get(candidates[0].id);
    if (!data) return fail('COUNTRY_NOT_LOADED', { callingCode: code, country: candidates[0].country, numberingPlan: candidates[0].id }, diagnostics);
    return { ok: true, data };
  }

  function stripNationalPrefix(digits, data, diagnostics) {
    const prefix = data.nationalPrefixForParsing || data.nationalPrefix;
    if (!prefix) return digits;
    const match = regex(prefix, false).exec(digits);
    if (!match || !match[0]) return digits;
    const transformed = data.nationalPrefixTransformRule && match.at(-1)
      ? digits.replace(regex(prefix, false), data.nationalPrefixTransformRule)
      : digits.slice(match[0].length);
    if (!transformed) return digits;
    const beforeValid = matches(data.general.pattern, digits) && data.general.possibleLengths.includes(digits.length);
    const afterValid = matches(data.general.pattern, transformed) && data.general.possibleLengths.includes(transformed.length);
    if (beforeValid && !afterValid) return digits;
    diagnostics.push(reason(data.nationalPrefixTransformRule && match.at(-1) ? 'NATIONAL_PREFIX_TRANSFORMED' : 'NATIONAL_PREFIX_REMOVED'));
    return transformed;
  }

  function parseInput(input, options = {}, resolvedPlan) {
    const lexicalResult = lexical(input, contexts);
    if (!lexicalResult.ok) return lexicalResult;
    const { diagnostics, extension } = lexicalResult;
    let digits = lexicalResult.compact;
    let context;
    if (options.defaultCountry !== undefined) {
      if (typeof options.defaultCountry !== 'string') throw new TypeError('defaultCountry must be a country or plan ID');
      context = byId.get(options.defaultCountry);
      // An explicit + calling code is independent of an unloaded default country.
      if (!context && !digits.startsWith('+')) return fail('COUNTRY_NOT_LOADED', { country: options.defaultCountry }, diagnostics);
    }
    let international = digits.startsWith('+');
    if (!international && context?.internationalPrefix) {
      const match = regex(context.internationalPrefix, false).exec(digits);
      if (match?.[0]) {
        digits = digits.slice(match[0].length);
        international = true;
        diagnostics.push(reason('INTERNATIONAL_PREFIX_REMOVED'));
      }
    }
    let code;
    if (international) {
      digits = digits.replace(/^\+/u, '');
      code = [1, 2, 3].map(length => digits.slice(0, length)).find(candidate => callingCodes.includes(candidate));
      if (!code) return fail('INVALID_CALLING_CODE', {}, diagnostics);
      digits = digits.slice(code.length);
      if (!digits) return fail('NOT_A_PHONE_NUMBER', { cause: 'missing national number' }, diagnostics);
    } else {
      if (!context) return fail('COUNTRY_REQUIRED', {}, diagnostics);
      code = context.callingCode;
      digits = stripNationalPrefix(digits, context, diagnostics);
    }
    const selection = selectCountry(code, digits, resolvedPlan ?? (international ? undefined : context.id), diagnostics);
    if (!selection.ok) return selection;
    const data = selection.data;
    const value = {
      number: `+${code}${digits}`,
      country: data.country,
      numberingPlan: data.id,
      countryCallingCode: code,
      nationalNumber: digits,
      ...(extension !== undefined ? { extension } : {}),
      originalInput: input,
      normalization: diagnostics.map(item => ({ ...item })),
      type: typesFor(data, digits),
    };
    return { ok: true, value, diagnostics };
  }

  const parse = (input, options) => parseInput(input, options);

  function parseOrThrow(input, options) {
    const result = parse(input, options);
    if (!result.ok) throw new PhoneParseError(result.error, result.diagnostics);
    return result.value;
  }

  function numberResult(input, options) {
    if (typeof input === 'string') return parse(input, options);
    if (!input || typeof input !== 'object' || typeof input.number !== 'string' ||
      typeof input.nationalNumber !== 'string' || typeof input.countryCallingCode !== 'string' ||
      input.number !== `+${input.countryCallingCode}${input.nationalNumber}` ||
      (input.extension !== undefined && (typeof input.extension !== 'string' || !/^[0-9]{1,20}$/u.test(input.extension)))) return fail('INVALID_INPUT_TYPE');
    if (input.numberingPlan !== undefined && (typeof input.numberingPlan !== 'string' || byId.get(input.numberingPlan)?.callingCode !== input.countryCallingCode)) return fail('COUNTRY_NOT_LOADED');
    const result = parseInput(`tel:${input.number}${input.extension !== undefined ? `;ext=${input.extension}` : ''}`, options, input.numberingPlan);
    if (result.ok && typeof input.originalInput === 'string') {
      result.value.originalInput = input.originalInput;
      if (Array.isArray(input.normalization)) {
        const trace = input.normalization.filter(item => item && typeof item.code === 'string' && item.details && typeof item.details === 'object');
        result.diagnostics = trace.map(item => ({ code: item.code, details: { ...item.details } }));
        result.value.normalization = result.diagnostics.map(item => ({ ...item, details: { ...item.details } }));
      }
    }
    return result;
  }

  function validate(input, options = {}) {
    const profile = options.profile ?? 'strict';
    if (!['possible', 'strict'].includes(profile)) throw new TypeError('profile must be possible or strict');
    for (const key of ['allowedCountries', 'allowedTypes']) {
      if (options[key] !== undefined && (!Array.isArray(options[key]) || !options[key].every(item => typeof item === 'string'))) throw new TypeError(`${key} must be a string array`);
    }
    const result = numberResult(input, options);
    const checks = { syntax: check('valid'), length: check('not_checked'), numberingPlan: check('not_checked'), policy: check('not_checked') };
    const metadata = { source: info.source, version: info.version, coverage: info.coverage };
    if (!result.ok) {
      checks.syntax = check(unavailable.has(result.error.code) ? 'unknown' : 'invalid', [result.error]);
      // Failed region resolution cannot erase independent, definite failures.
      const source = lexical(input, contexts);
      if (source.ok && source.compact.startsWith('+') && source.compact.length - 1 > 15) {
        checks.length = check('invalid', [reason('TOO_LONG', { maximumE164: 15 })]);
      }
      if (source.ok && options.requireCanonical && source.compact.startsWith('+') && (input !== source.compact || source.extension !== undefined)) {
        checks.policy = check('invalid', [reason('NON_CANONICAL_INPUT')]);
      }
      if (options.allowedCountries?.length === 0) checks.policy = check('invalid', [...checks.policy.reasons, reason('COUNTRY_NOT_ALLOWED')]);
      if (result.error.code === 'AMBIGUOUS_COUNTRY') {
        const code = result.error.details.callingCode;
        const digits = source.ok ? source.compact.replace(/^\+/u, '').slice(code.length) : '';
        const candidates = result.error.details.candidates.map(id => byId.get(id));
        if (candidates.length && candidates.every(Boolean)) {
          const lengths = [...new Set(candidates.flatMap(data => data.general.possibleLengths))];
          if (checks.length.status !== 'invalid' && lengths.length && !lengths.includes(digits.length)) {
            checks.length = check('invalid', [reason(digits.length < Math.min(...lengths) ? 'TOO_SHORT' : digits.length > Math.max(...lengths) ? 'TOO_LONG' : 'INVALID_LENGTH', { actual: digits.length, possible: lengths })]);
          }
          if (profile === 'strict' && candidates.every(data =>
            data.coverage.validation === 'full' && data.general.pattern &&
            (!matches(data.general.pattern, digits) || (data.coverage.types === 'full' && Object.keys(data.types ?? {}).length && typesFor(data, digits).types.length === 0)))) {
            checks.numberingPlan = check('invalid', [reason('INVALID_NUMBER_PATTERN')]);
          }
          if (options.allowedCountries && candidates.every(data => !options.allowedCountries.includes(data.country))) {
            checks.policy = check('invalid', [reason('COUNTRY_NOT_ALLOWED', { candidates: candidates.map(data => data.country ?? data.id) })]);
          }
        }
      }
      const status = Object.values(checks).some(item => item.status === 'invalid') ? 'invalid' : 'unknown';
      return { status, profile, checks, metadata, diagnostics: result.diagnostics, error: result.error };
    }
    const number = result.value;
    const data = byId.get(number.numberingPlan);
    metadata.source = data.provenance?.source ?? null;
    metadata.version = data.provenance?.version ?? null;
    metadata.coverage = { id: data.id, ...data.coverage };
    const length = number.nationalNumber.length;
    const possible = data.general.possibleLengths;
    if (number.number.length - 1 > 15) checks.length = check('invalid', [reason('TOO_LONG', { maximumE164: 15 })]);
    else if (!possible.length) checks.length = check('unknown', [reason('VALIDATION_RULES_UNAVAILABLE', { check: 'length' })]);
    else if (possible.includes(length)) checks.length = check('valid');
    else checks.length = check('invalid', [reason(length < Math.min(...possible) ? 'TOO_SHORT' : length > Math.max(...possible) ? 'TOO_LONG' : 'INVALID_LENGTH', { actual: length, possible })]);
    if (profile === 'strict') {
      if (data.coverage?.validation === 'full' && data.general.pattern && !matches(data.general.pattern, number.nationalNumber)) {
        checks.numberingPlan = check('invalid', [reason('INVALID_NUMBER_PATTERN')]);
      } else if (data.coverage?.validation !== 'full' || data.coverage?.types !== 'full' || !data.general.pattern || !Object.keys(data.types ?? {}).length) {
        checks.numberingPlan = check('unknown', [reason('VALIDATION_RULES_UNAVAILABLE', { check: 'numberingPlan' })]);
      } else {
        const valid = matches(data.general.pattern, number.nationalNumber) && typesFor(data, number.nationalNumber).types.length > 0;
        checks.numberingPlan = check(valid ? 'valid' : 'invalid', valid ? [] : [reason('INVALID_NUMBER_PATTERN')]);
      }
    }
    const policyReasons = [];
    let policyUnknown = false;
    const hasPolicy = options.allowedCountries !== undefined || options.allowedTypes !== undefined || options.requireCanonical === true;
    if (options.allowedCountries && !options.allowedCountries.includes(number.country)) policyReasons.push(reason('COUNTRY_NOT_ALLOWED', { country: number.country ?? null }));
    if (options.allowedTypes) {
      if (data.coverage?.types !== 'full') {
        policyUnknown = true;
        policyReasons.push(reason('VALIDATION_RULES_UNAVAILABLE', { check: 'type' }));
      } else if (!number.type.types.length || !number.type.types.some(type => options.allowedTypes.includes(type))) {
        policyReasons.push(reason('NUMBER_TYPE_NOT_ALLOWED', { types: number.type.types }));
      } else if (number.type.types.some(type => !options.allowedTypes.includes(type))) {
        policyUnknown = true;
        policyReasons.push(reason('AMBIGUOUS_NUMBER_TYPE', { types: number.type.types }));
      }
    }
    const canonical = number.originalInput === number.number;
    if (options.requireCanonical && !canonical) policyReasons.push(reason('NON_CANONICAL_INPUT'));
    if (hasPolicy) checks.policy = check(policyReasons.some(item => !['VALIDATION_RULES_UNAVAILABLE', 'AMBIGUOUS_NUMBER_TYPE'].includes(item.code)) ? 'invalid' : policyUnknown ? 'unknown' : 'valid', policyReasons);
    const required = [checks.syntax, checks.length, ...(profile === 'strict' ? [checks.numberingPlan] : []), ...(hasPolicy ? [checks.policy] : [])];
    const status = required.some(item => item.status === 'invalid') ? 'invalid' : required.some(item => item.status !== 'valid') ? 'unknown' : 'valid';
    return { status, profile, checks, metadata, value: number, canonicalInput: canonical, diagnostics: result.diagnostics };
  }

  function format(input, options = {}) {
    const style = options.format ?? 'international';
    if (!formats.has(style)) throw new TypeError('Unsupported format');
    const result = numberResult(input, {});
    if (!result.ok) throw new PhoneParseError(result.error, result.diagnostics);
    const number = result.value;
    if (style === 'E.164') return number.number;
    if (style === 'tel') return `tel:${number.number}${number.extension ? `;ext=${number.extension}` : ''}`;
    const data = byId.get(number.numberingPlan);
    const rule = (data.formats ?? []).find(candidate =>
      (!candidate.leadingDigits?.length || matches(candidate.leadingDigits.at(-1), number.nationalNumber, false)) &&
      matches(candidate.pattern, number.nationalNumber) && (style === 'national' || candidate.internationalFormat !== 'NA'));
    let output = number.nationalNumber;
    if (rule) {
      let replacement = style === 'international' ? rule.internationalFormat || rule.format : rule.format;
      if (style === 'national' && rule.nationalPrefixFormattingRule) {
        const prefix = rule.nationalPrefixFormattingRule.replaceAll('$NP', data.nationalPrefix || '').replaceAll('$FG', '$1');
        replacement = replacement.replace('$1', () => prefix);
      }
      output = number.nationalNumber.replace(regex(rule.pattern), replacement);
    }
    if (style === 'international') output = `+${number.countryCallingCode} ${output}`;
    return `${output}${number.extension ? ` ext. ${number.extension}` : ''}`;
  }

  return Object.freeze({ parse, parseOrThrow, validate, format, getMetadataInfo: () => info, getCountryMetadata: id => byId.get(id) });
}
