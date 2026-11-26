import { cpus, platform, release, totalmem, arch } from 'node:os';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { phoneParser } from '../src/all.js';
import countries from '../data/all.js';
import { extractPhoneNumbers } from '../src/extract.js';
import { editPhoneInput } from '../src/input.js';

const warmup = Number(process.env.BENCH_WARMUP ?? 1000);
const iterations = Number(process.env.BENCH_ITERATIONS ?? 5000);
const repeats = Number(process.env.BENCH_REPEATS ?? 5);
for (const [key, value] of Object.entries({warmup, iterations, repeats})) {
  if (!Number.isSafeInteger(value) || value < 1) throw new RangeError(`${key} must be a positive integer`);
}
const selectedCountries = ['AT', 'DE', 'CH', 'IT', 'FR', 'US', 'CA', 'GB', 'BR', 'JP', 'IN', 'AU', 'NZ', 'ZA', 'AR', 'MX'];
const dataset = [];
for (const country of countries.filter(country => selectedCountries.includes(country.id))) {
  for (const [type, rules] of Object.entries(country.types)) {
    if (!rules.example) continue;
    const input = '+' + country.callingCode + rules.example;
    const parsed = phoneParser.parse(input);
    if (parsed.ok && phoneParser.validate(parsed.value).status === 'valid') dataset.push({ input, country: country.id, type, parsed: parsed.value });
    if (dataset.filter(item => item.country === country.id).length >= 3) break;
  }
}
if (dataset.length < 20) throw new Error('At least 20 independently valid upstream examples are required');
const nationalDataset = dataset.map(item => ({input: phoneParser.format(item.parsed, {format:'national'}), country: item.country}));
const extractionTexts = Array.from({length: 6}, (_, i) => `Published example ${i}: ${dataset[i * 2].input}; other example: ${dataset[i * 2 + 1].input}. Reference ID: ABC-123456.`);
let checksum = 0;
const scenarios = {
  parseInternational: i => { checksum += Number(phoneParser.parse(dataset[i % dataset.length].input).ok); },
  parseNational: i => { const item = nationalDataset[i % nationalDataset.length]; checksum += Number(phoneParser.parse(item.input, {defaultCountry:item.country}).ok); },
  validateStrict: i => { checksum += Number(phoneParser.validate(dataset[i % dataset.length].input, {profile:'strict'}).status === 'valid'); },
  validatePossible: i => { checksum += Number(phoneParser.validate(dataset[i % dataset.length].input, {profile:'possible'}).status === 'valid'); },
  formatInternational: i => { checksum += phoneParser.format(dataset[i % dataset.length].parsed, {format:'international'}).length; },
  extractTwoNumbers: i => { checksum += extractPhoneNumbers(extractionTexts[i % extractionTexts.length], {parser:phoneParser}).length; },
  repeatedParse: () => { checksum += Number(phoneParser.parse(dataset[0].input).ok); },
  inputPaste: i => { checksum += editPhoneInput(phoneParser, {value:'',selectionStart:0,selectionEnd:0}, {inputType:'insertFromPaste',data:dataset[i % dataset.length].input}).value.length; },
};
const results = {};
for (const [name, operation] of Object.entries(scenarios)) {
  for (let i = 0; i < warmup; i++) operation(i);
  const milliseconds = [];
  for (let repeat = 0; repeat < repeats; repeat++) {
    const start = performance.now();
    for (let i = 0; i < iterations; i++) operation(i + repeat * iterations);
    milliseconds.push(performance.now() - start);
  }
  const sorted = [...milliseconds].sort((a,b) => a-b);
  const median = sorted[Math.floor(sorted.length / 2)];
  results[name] = { milliseconds, medianMilliseconds: median, operationsPerSecond: iterations / (median / 1000), microsecondsPerOperation: median * 1000 / iterations };
}
const sourceHashes = Object.fromEntries(await Promise.all(['index','normalize','input','extract'].map(async name =>
  [`src/${name}.js`,createHash('sha256').update(await readFile(new URL(`../src/${name}.js`,import.meta.url))).digest('hex')])));
const report = { generatedAt: new Date().toISOString(), node:process.version, v8:process.versions.v8,sourceHashes,metadata:phoneParser.getMetadataInfo().snapshots,
  hardware:{os:platform(), release:release(), arch:arch(), cpu:cpus()[0]?.model, logicalCpus:cpus().length, totalMemoryBytes:totalmem()},
  method:{warmupPerScenario:warmup, iterationsPerRepeat:iterations, repeats, statistic:'median of elapsed repeat times', caches:'No memoized parse results; repeated input scenario reported separately.'},
  dataset:dataset.map(({parsed,...item})=>item), extractionTexts, results, checksum,
};
const reports = fileURLToPath(new URL('../reports/', import.meta.url));
await mkdir(reports, {recursive:true});
await writeFile(path.join(reports,'benchmarks.json'), JSON.stringify(report,null,2)+'\n');
console.table(Object.fromEntries(Object.entries(results).map(([name,result])=>[name,{opsPerSecond:Math.round(result.operationsPerSecond),microsecondsPerOperation:result.microsecondsPerOperation.toFixed(2)}])));
