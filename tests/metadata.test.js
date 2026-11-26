import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import all from '../data/all.js';
import callingCodes from '../data/calling-codes.js';
import provenance from '../data/provenance.js';
import { checksum, readXml, parseLengths, transform, validateRecord } from '../scripts/metadata-lib.js';

const manifest = JSON.parse(await readFile(new URL('../metadata/manifest.json', import.meta.url), 'utf8'));
const source = await readFile(new URL('../metadata/upstream/PhoneNumberMetadata.xml', import.meta.url), 'utf8');

test('all supported upstream territories and nongeographic plans are included', () => {
  assert.equal(all.length, 254);
  assert.equal(all.filter((record) => record.country).length, 245);
  assert.equal(all.filter((record) => !record.country).length, 9);
  assert.equal(new Set(all.map((record) => record.id)).size, all.length);
  assert.deepEqual(manifest.numberingPlans, all.map((record) => record.id));
  assert.deepEqual(new Set(callingCodes), new Set(all.map((record) => record.callingCode)));
  assert(all.some((record) => record.id === '001-800' && !record.country));
});

test('source snapshot is pinned by checksum and reproduces all runtime data', () => {
  assert.equal(checksum(source), provenance.checksum);
  assert.equal(manifest.checksum, provenance.checksum);
  assert.deepEqual(transform(source, provenance), all);
});

test('every type example matches both type and general rules with a possible length', () => {
  let examples = 0;
  for (const record of all) {
    validateRecord(record);
    assert.equal(record.coverage.validation, 'full');
    assert.equal(record.coverage.types, 'full');
    for (const type of Object.values(record.types)) {
      if (!type.example) continue;
      examples++;
      assert(new RegExp(`^(?:${record.general.pattern})$`).test(type.example), record.id);
      assert(new RegExp(`^(?:${type.pattern})$`).test(type.example), record.id);
      assert(type.possibleLengths.includes(type.example.length), record.id);
      assert(record.general.possibleLengths.includes(type.example.length), record.id);
    }
  }
  assert.equal(examples, manifest.examples);
  assert.equal(examples, 1140);
});

test('partial country modules contain all peers for shared calling codes', () => {
  for (const record of all) {
    const peers = all.filter((peer) => peer.callingCode === record.callingCode);
    assert.deepEqual(record.callingCodeRegions.map((peer) => peer.id), peers.map((peer) => peer.id));
    for (const peer of record.callingCodeRegions) {
      assert(peer.generalPattern);
      assert(peer.typesPattern);
      assert(peer.possibleLengths.length);
    }
  }
  const canada = all.find((record) => record.id === 'CA');
  assert.equal(canada.formatSource, 'US');
  assert.equal(canada.callingCodeRegions.length, 25);
});

test('restricted XML reader decodes attributes and rejects malformed elements', () => {
  assert.equal(readXml('<a value="x&amp;y">a&lt;b</a>').children[0].attrs.value, 'x&y');
  assert.throws(() => readXml('<a></b>'), /Mismatched/);
  assert.throws(() => readXml('<a>'), /Unclosed/);
  assert.deepEqual(parseLengths('5,[7-9],12'), [5, 7, 8, 9, 12]);
  assert.throws(() => parseLengths('garbage'));
});

test('pretty-printed XML regex attributes are normalized before runtime compilation', () => {
  for (const record of all) {
    for (const pattern of [record.internationalPrefix, record.nationalPrefixForParsing, record.leadingDigits, ...record.formats.map((format) => format.pattern)]) {
      if (pattern) assert(!/\s/.test(pattern), record.id);
    }
  }
  const argentina = all.find((record) => record.id === 'AR');
  assert(new RegExp(`^(?:${argentina.nationalPrefixForParsing})`).test('0111523456789'));
  const brazil = all.find((record) => record.id === 'BR');
  assert(new RegExp(`^(?:${brazil.nationalPrefixForParsing})`).test('02111961234567'));
});
