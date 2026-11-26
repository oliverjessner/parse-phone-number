import { readFile, writeFile, mkdir, readdir, unlink } from 'node:fs/promises';
import { transform, checksum } from './metadata-lib.js';

const root = new URL('../', import.meta.url);
const check = process.argv.includes('--check');
const lock = JSON.parse(await readFile(new URL('metadata/source.json', root), 'utf8'));
const source = await readFile(new URL('metadata/upstream/PhoneNumberMetadata.xml', root), 'utf8');
if (checksum(source) !== lock.checksum) throw new Error('Source checksum mismatch: refusing unpinned metadata');
const provenance = { source: lock.source, version: lock.version, commit: lock.commit, sourceDate: lock.sourceDate, generatedAt: lock.generatedAt, schemaVersion: lock.schemaVersion, checksum: lock.checksum };
const records = transform(source, provenance);
const files = new Map();
const header = '// Generated from Google libphonenumber metadata. Apache-2.0; see THIRD_PARTY_NOTICES.md.\n// Run npm run metadata:generate; do not edit.\n';
files.set('data/provenance.js', `${header}export default Object.freeze(${JSON.stringify(provenance)});\n`);
files.set('data/calling-codes.js', `${header}export default Object.freeze(${JSON.stringify([...new Set(records.map((record) => record.callingCode))].sort((a, b) => Number(a) - Number(b)))});\n`);
for (const record of records) {
  const { provenance: _, ...metadata } = record;
  files.set(`countries/${record.id}.js`, `${header}import provenance from '../data/provenance.js';\nexport default ${JSON.stringify(metadata).replace(/}$/, ',provenance}')};\n`);
  files.set(`countries/${record.id}.d.ts`, "import type { CountryMetadata } from '../src/index.js';\ndeclare const metadata: CountryMetadata;\nexport default metadata;\n");
}
files.set('data/all.js', `${header}${records.map((record, i) => `import c${i} from '../countries/${record.id}.js';`).join('\n')}\nexport default Object.freeze([${records.map((_, i) => `c${i}`).join(',')}]);\n`);
files.set('metadata/manifest.json', `${JSON.stringify({ ...provenance, sourceUrl: `${lock.repository}/blob/${lock.commit}/${lock.sourcePath}`, countries: records.flatMap((record) => record.country ? [record.country] : []), numberingPlans: records.map((record) => record.id), callingCodes: [...new Set(records.map((record) => record.callingCode))].sort((a, b) => Number(a) - Number(b)), recordCount: records.length, examples: records.reduce((total, record) => total + Object.values(record.types).filter((type) => type.example).length, 0) }, null, 2)}\n`);
for (const [name, contents] of files) {
  const url = new URL(name, root);
  if (check) {
    let actual;
    try { actual = await readFile(url, 'utf8'); } catch (error) { if (error.code === 'ENOENT') throw new Error(`Missing generated file: ${name}`); throw error; }
    if (actual !== contents) throw new Error(`Generated metadata differs: ${name}`);
  } else {
    await mkdir(new URL('./', url), { recursive: true });
    await writeFile(url, contents);
  }
}
if (!check) {
  for (const name of await readdir(new URL('countries/', root))) {
    if (/^(?:[A-Z]{2}|001-\d{3})\.(?:js|d\.ts)$/.test(name) && !files.has(`countries/${name}`)) await unlink(new URL(`countries/${name}`, root));
  }
}
console.log(`${check ? 'Verified' : 'Generated'} ${records.length} plans, ${records.filter((record) => record.country).length} regions, ${files.size} files; ${lock.version}; sha256 ${lock.checksum}`);
