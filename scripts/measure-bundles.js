import assert from 'node:assert/strict';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { build, version as esbuildVersion } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const outputDirectory = path.join(root, 'reports/bundles');
await mkdir(outputDirectory, { recursive: true });
const entries = {
  core: `export {createPhoneParser, PhoneParseError} from './src/index.js';`,
  AT: `import {createPhoneParser} from './src/index.js'; import AT from './countries/AT.js'; export const phone = createPhoneParser({countries:[AT]});`,
  DACH: `import {createPhoneParser} from './src/index.js'; import AT from './countries/AT.js'; import DE from './countries/DE.js'; import CH from './countries/CH.js'; export const phone = createPhoneParser({countries:[AT,DE,CH]});`,
  all: `export * from './src/all.js';`,
  input: `export * from './src/input.js';`,
  extract: `export * from './src/extract.js';`,
};
const results = {};
for (const [name, contents] of Object.entries(entries)) {
  const result = await build({ stdin: { contents, resolveDir: root, sourcefile: name + '-entry.js' },
    bundle: true, minify: true, format: 'esm', platform: 'browser', target: 'esnext',
    treeShaking: true, metafile: true, write: false, legalComments: 'none' });
  const bundle = result.outputFiles[0].contents;
  const inputs = Object.keys(result.metafile.inputs).filter(input => !input.endsWith('-entry.js'));
  const sourceBytes = (await Promise.all(inputs.map(async input => (await stat(path.join(root, input))).size))).reduce((sum, bytes) => sum + bytes, 0);
  const countryModules = inputs.filter(input => /(^|\/)countries\//u.test(input));
  if (name === 'core' || name === 'input' || name === 'extract') assert.equal(countryModules.length, 0, `${name} must not include countries`);
  if (name === 'AT') assert.deepEqual(countryModules, ['countries/AT.js']);
  if (name === 'DACH') assert.deepEqual([...countryModules].sort(), ['countries/AT.js', 'countries/CH.js', 'countries/DE.js']);
  if (name === 'AT' || name === 'DACH') assert.equal(inputs.includes('data/all.js'), false, 'small bundles must not include worldwide data');
  for (const input of inputs) assert.doesNotMatch(await readFile(path.join(root, input), 'utf8'), /(?:from\s*|import\s*\()['"]node:/u, `${input} imports a Node runtime module`);
  await writeFile(path.join(outputDirectory, `${name}.js`), bundle);
  await writeFile(path.join(outputDirectory, `${name}.meta.json`), JSON.stringify(result.metafile, null, 2) + '\n');
  results[name] = { sourceBytes, bundleBytes: bundle.length, gzipBytes: gzipSync(bundle, { level: 9 }).length,
    brotliBytes: brotliCompressSync(bundle, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length,
    sha256:createHash('sha256').update(bundle).digest('hex'),countryModuleCount: countryModules.length, inputs };
}
const report = { generatedAt: new Date().toISOString(), node: process.version, bundler: `esbuild ${esbuildVersion}`,
  settings: { minified: true, format: 'esm', platform: 'browser', target: 'esnext', gzipLevel: 9, brotliQuality: 11 }, results };
await writeFile(path.join(root, 'reports/sizes.json'), JSON.stringify(report, null, 2) + '\n');
console.table(Object.fromEntries(Object.entries(results).map(([name, {inputs, sha256, ...sizes}]) => [name, sizes])));
