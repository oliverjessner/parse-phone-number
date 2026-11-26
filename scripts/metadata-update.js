import { readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { checksum, transform } from './metadata-lib.js';

const args = process.argv.slice(2);
const version = args[args.indexOf('--version') + 1];
if (!args.includes('--version') || !/^v\d+\.\d+\.\d+$/.test(version)) {
  throw new Error('Explicit pinned version required: npm run metadata:update -- --version v9.0.44');
}
const root = new URL('../', import.meta.url);
const oldLock = JSON.parse(await readFile(new URL('metadata/source.json', root), 'utf8'));
const oldSource = await readFile(new URL('metadata/upstream/PhoneNumberMetadata.xml', root), 'utf8');
if (checksum(oldSource) !== oldLock.checksum) throw new Error('Existing source checksum mismatch');
async function get(url, json = false) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000), headers: { 'User-Agent': 'parse-phone-number-metadata-maintenance', Accept: json ? 'application/vnd.github+json' : 'text/plain' } });
  if (!response.ok) throw new Error(`Download failed (${response.status}): ${url}`);
  return json ? response.json() : response.text();
}
const api = 'https://api.github.com/repos/google/libphonenumber';
const tag = await get(`${api}/git/ref/tags/${version}`, true);
let object = tag.object;
while (object.type === 'tag') object = (await get(`${api}/git/tags/${object.sha}`, true)).object;
if (object.type !== 'commit' || !/^[a-f0-9]{40}$/.test(object.sha)) throw new Error('Tag did not resolve to a concrete commit');
const commit = await get(`${api}/git/commits/${object.sha}`, true);
const base = `https://raw.githubusercontent.com/google/libphonenumber/${object.sha}`;
const [source, license] = await Promise.all([get(`${base}/resources/PhoneNumberMetadata.xml`), get(`${base}/LICENSE`)]);
const generatedAt = new Date().toISOString();
const lock = { ...oldLock, version, commit: object.sha, sourceDate: commit.committer.date, generatedAt, checksum: checksum(source) };
const previous = new Map(transform(oldSource, oldLock).map((record) => [record.id, record]));
const next = transform(source, lock);
const added = [], removed = [], changed = [];
for (const record of next) {
  const old = previous.get(record.id);
  if (!old) added.push(record.id);
  else {
    const fields = Object.keys(record).filter((field) => field !== 'provenance' && JSON.stringify(record[field]) !== JSON.stringify(old[field]));
    if (fields.length) changed.push({ id: record.id, fields });
    previous.delete(record.id);
  }
}
removed.push(...previous.keys());
const summary = { from: oldLock.version, to: version, fromChecksum: oldLock.checksum, toChecksum: lock.checksum, generatedAt, added, removed, changed };
// All downloads and schema/example checks finish before changing tracked files.
await writeFile(new URL('metadata/upstream/PhoneNumberMetadata.xml', root), source);
await writeFile(new URL('metadata/upstream/LICENSE', root), license);
await writeFile(new URL('metadata/source.json', root), `${JSON.stringify(lock, null, 2)}\n`);
await writeFile(new URL('metadata/changes.json', root), `${JSON.stringify(summary, null, 2)}\n`);
const result = spawnSync(process.execPath, [new URL('metadata-generate.js', import.meta.url).pathname], { stdio: 'inherit' });
if (result.error) throw result.error;
if (result.status !== 0) process.exitCode = result.status ?? 1;
console.log(JSON.stringify(summary, null, 2));
