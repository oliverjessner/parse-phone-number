import { createHash } from 'node:crypto';

export const TYPE_NAMES = Object.freeze([
  'fixedLine', 'mobile', 'pager', 'tollFree', 'premiumRate',
  'sharedCost', 'personalNumber', 'voip', 'uan', 'voicemail'
]);

/** Restricted XML reader for the pinned, trusted upstream schema. Never resolves entities or DTDs. */
export function readXml(source) {
  const xml = source.replace(/<!--[\s\S]*?-->/g, '').replace(/<!DOCTYPE[\s\S]*?\]>/, '');
  const root = { name: '#document', attrs: {}, children: [], text: '' };
  const stack = [root];
  for (const token of xml.matchAll(/<[^>]+>|[^<]+/g)) {
    const value = token[0];
    if (value.startsWith('<?') || value.startsWith('<!')) continue;
    if (value.startsWith('</')) {
      const name = value.slice(2, -1).trim();
      if (stack.length === 1 || stack.pop().name !== name) throw new Error(`Mismatched XML element ${name}`);
    } else if (value.startsWith('<')) {
      const match = /^<([A-Za-z][\w]*)([\s\S]*?)(\/?)>$/.exec(value);
      if (!match) throw new Error(`Unsupported XML token ${value.slice(0, 80)}`);
      const attrs = Object.fromEntries([...match[2].matchAll(/([\w]+)\s*=\s*"([^"]*)"/g)].map(([, key, text]) => [key, decode(text)]));
      const node = { name: match[1], attrs, children: [], text: '' };
      stack.at(-1).children.push(node);
      if (!match[3]) stack.push(node);
    } else stack.at(-1).text += decode(value);
  }
  if (stack.length !== 1) throw new Error('Unclosed XML element');
  return root;
}

function decode(value) {
  return value.replace(/&(quot|apos|lt|gt|amp|#\d+|#x[\da-fA-F]+);/g, (_, entity) => {
    if (entity[0] === '#') return String.fromCodePoint(entity[1] === 'x' ? Number.parseInt(entity.slice(2), 16) : Number(entity.slice(1)));
    return { quot: '"', apos: "'", lt: '<', gt: '>', amp: '&' }[entity];
  });
}
const child = (node, name) => node.children.find((item) => item.name === name);
const children = (node, name) => node?.children.filter((item) => item.name === name) ?? [];
const text = (node, name) => child(node, name)?.text.trim();
const regexText = (value) => value?.replace(/\s+/g, '');
const pattern = (node, name = 'nationalNumberPattern') => regexText(text(node, name));
export const checksum = (source) => createHash('sha256').update(source).digest('hex');

export function parseLengths(value = '') {
  if (!value) return [];
  return value.split(',').flatMap((part) => {
    const range = /^\[(\d+)-(\d+)\]$/.exec(part);
    if (range) return Array.from({ length: Number(range[2]) - Number(range[1]) + 1 }, (_, i) => Number(range[1]) + i);
    if (!/^\d+$/.test(part)) throw new Error(`Unsupported possible length ${part}`);
    return [Number(part)];
  });
}

export function transform(source, provenance) {
  const tree = readXml(source);
  const territories = child(child(tree, 'phoneNumberMetadata'), 'territories');
  if (!territories) throw new Error('Missing upstream territories');
  const records = children(territories, 'territory').map((territory) => {
    const attrs = territory.attrs;
    const supported = new Set(['references', 'availableFormats', 'generalDesc', 'noInternationalDialling', ...TYPE_NAMES]);
    for (const node of territory.children) {
      if (!supported.has(node.name)) throw new Error(`Unsupported metadata element ${attrs.id}/${node.name}`);
    }
    const types = {};
    for (const name of TYPE_NAMES) {
      const node = child(territory, name);
      if (!node) continue;
      const lengths = child(node, 'possibleLengths')?.attrs;
      types[name] = compact({ pattern: pattern(node), possibleLengths: parseLengths(lengths?.national), localOnlyLengths: parseLengths(lengths?.localOnly), example: text(node, 'exampleNumber') });
    }
    const formats = children(child(territory, 'availableFormats'), 'numberFormat').map((format) => compact({
      pattern: regexText(format.attrs.pattern),
      leadingDigits: children(format, 'leadingDigits').map((node) => node.text.replace(/\s+/g, '')),
      format: text(format, 'format'),
      nationalPrefixFormattingRule: format.attrs.nationalPrefixFormattingRule ?? attrs.nationalPrefixFormattingRule,
      nationalPrefixOptionalWhenFormatting: (format.attrs.nationalPrefixOptionalWhenFormatting ?? attrs.nationalPrefixOptionalWhenFormatting) === 'true',
      carrierCodeFormattingRule: format.attrs.carrierCodeFormattingRule ?? attrs.carrierCodeFormattingRule,
      internationalFormat: text(format, 'intlFormat')
    }));
    const noIntl = child(territory, 'noInternationalDialling');
    return compact({
      id: attrs.id === '001' ? `001-${attrs.countryCode}` : attrs.id,
      country: attrs.id === '001' ? undefined : attrs.id,
      callingCode: attrs.countryCode,
      internationalPrefix: regexText(attrs.internationalPrefix),
      preferredInternationalPrefix: attrs.preferredInternationalPrefix,
      nationalPrefix: attrs.nationalPrefix,
      nationalPrefixForParsing: regexText(attrs.nationalPrefixForParsing ?? attrs.nationalPrefix),
      nationalPrefixTransformRule: attrs.nationalPrefixTransformRule,
      preferredExtnPrefix: attrs.preferredExtnPrefix,
      leadingDigits: regexText(attrs.leadingDigits),
      mainCountryForCode: attrs.mainCountryForCode === 'true',
      general: { pattern: pattern(child(territory, 'generalDesc')), possibleLengths: union(Object.values(types).flatMap((type) => type.possibleLengths)), localOnlyLengths: union(Object.values(types).flatMap((type) => type.localOnlyLengths)) },
      types, formats,
      noInternationalDialling: noIntl ? { pattern: pattern(noIntl), possibleLengths: parseLengths(child(noIntl, 'possibleLengths')?.attrs.national) } : undefined,
      coverage: { validation: 'full', types: 'full' },
      provenance
    });
  });
  const byCallingCode = Map.groupBy(records, (record) => record.callingCode);
  for (const group of byCallingCode.values()) {
    const main = group.find((record) => record.mainCountryForCode) ?? group[0];
    for (const record of group) {
      if (!record.formats.length && main.formats.length) {
        record.formats = main.formats.map((format) => ({ ...format }));
        record.formatSource = main.id;
      }
      record.callingCodeRegions = group.map((peer) => compact({
        id: peer.id, country: peer.country, leadingDigits: peer.leadingDigits,
        generalPattern: peer.general.pattern,
        typesPattern: Object.values(peer.types).map((type) => `(?:${type.pattern})`).join('|'),
        possibleLengths: peer.general.possibleLengths,
        mainCountryForCode: peer.mainCountryForCode
      }));
    }
  }
  records.sort((a, b) => a.id.localeCompare(b.id, 'en'));
  for (const record of records) validateRecord(record);
  return records;
}
const compact = (record) => Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));
const union = (values) => [...new Set(values)].sort((a, b) => a - b);

export function validateRecord(record) {
  if (!/^(?:[A-Z]{2}|001-\d{3})$/.test(record.id)) throw new Error(`Invalid plan ID: ${record.id}`);
  if (!/^[1-9]\d{0,2}$/.test(record.callingCode)) throw new Error(`Invalid calling code: ${record.id}`);
  if (!record.general.pattern || !record.general.possibleLengths.length) throw new Error(`Missing full general metadata: ${record.id}`);
  const full = (value) => new RegExp(`^(?:${value})$`);
  full(record.general.pattern);
  for (const [name, type] of Object.entries(record.types)) {
    if (!type.pattern || !type.possibleLengths.length) throw new Error(`Missing type metadata: ${record.id}/${name}`);
    const regex = full(type.pattern);
    if (type.example && (!regex.test(type.example) || !full(record.general.pattern).test(type.example) || !type.possibleLengths.includes(type.example.length))) throw new Error(`Invalid upstream example ${record.id}/${name}: ${type.example}`);
  }
  for (const format of record.formats) {
    full(format.pattern);
    for (const leading of format.leadingDigits) new RegExp(`^(?:${leading})`);
  }
}
