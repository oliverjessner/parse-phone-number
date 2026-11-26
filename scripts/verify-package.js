import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const packageName = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')).name;
const temporary = await mkdtemp(path.join(tmpdir(), 'parse-phone-number-package-'));
const artifacts = path.join(root, 'artifacts');
await mkdir(artifacts, { recursive: true });
await mkdir(path.join(root, 'reports'), { recursive: true });
const run = (command, args, cwd) => execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

try {
  const [packed] = JSON.parse(run('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', artifacts], root));
  const tarball = path.join(artifacts, packed.filename);
  await writeFile(path.join(temporary, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--omit=dev', tarball], temporary);
  const installedRoot = path.join(temporary, 'node_modules', ...packageName.split('/'));
  const manifest = JSON.parse(await readFile(path.join(installedRoot, 'package.json'), 'utf8'));
  assert.equal(manifest.name, packageName, 'installed package identity must match the checkout');
  for (const key of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
    assert.equal(Object.keys(manifest[key] ?? {}).length, 0, `${key} must be empty`);
  }
  for (const key of ['preinstall', 'install', 'postinstall', 'prepare']) assert.equal(manifest.scripts?.[key], undefined, `${key} must not be required`);
  assert.equal(manifest.type, 'module');
  assert.equal(manifest.sideEffects, false);
  let internalLinkCount = 0;
  for (const entry of packed.files.filter(entry => entry.path.endsWith('.md'))) {
    const filename = path.join(installedRoot, entry.path);
    const markdown = await readFile(filename, 'utf8');
    for (const match of markdown.matchAll(/\[[^\]]*\]\(([^\s)]+)\)/gu)) {
      const href = match[1].replace(/^<|>$/gu, '');
      if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/iu.test(href)) continue;
      const [relative, fragment] = href.split('#');
      const target = relative ? path.resolve(path.dirname(filename), decodeURIComponent(relative)) : filename;
      assert.ok(target === installedRoot || target.startsWith(installedRoot + path.sep), `documentation link escapes package: ${entry.path} -> ${href}`);
      assert.ok((await stat(target)).isFile(), `broken documentation link: ${entry.path} -> ${href}`);
      if (fragment && target.endsWith('.md')) {
        const document = await readFile(target, 'utf8');
        const slugs = Array.from(document.matchAll(/^#{1,6}\s+(.+)$/gmu), heading => heading[1].toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, '').trim().replace(/ /gu, '-'));
        assert.ok(slugs.includes(decodeURIComponent(fragment)), `broken documentation anchor: ${entry.path} -> ${href}`);
      }
      internalLinkCount++;
    }
  }
  const countryIds = (await readdir(path.join(installedRoot, 'countries'))).filter(filename => filename.endsWith('.js')).map(filename => filename.slice(0, -3));
  assert.ok(countryIds.length > 240, 'the package must include the complete country and non-geographic plan coverage');
  for (const id of countryIds) assert.ok((await readFile(path.join(installedRoot, 'countries', id + '.d.ts'), 'utf8')).includes('export'), `${id} must have declarations`);
  const consumer = `
    import assert from 'node:assert/strict';
    import { createPhoneParser, PhoneParseError } from ${JSON.stringify(packageName)};
    import AT from ${JSON.stringify(`${packageName}/countries/AT`)};
    import DE from ${JSON.stringify(`${packageName}/countries/DE`)};
    import CH from ${JSON.stringify(`${packageName}/countries/CH`)};
    import { parsePhoneNumber, parsePhoneNumberOrThrow, validatePhoneNumber, formatPhoneNumber, phoneParser } from ${JSON.stringify(`${packageName}/all`)};
    import { editPhoneInput, createPhoneInput } from ${JSON.stringify(`${packageName}/input`)};
    import { extractPhoneNumbers, iteratePhoneNumbers } from ${JSON.stringify(`${packageName}/extract`)};
    const phone = createPhoneParser({countries: [AT, DE, CH]});
    const example = '+' + AT.callingCode + AT.types.fixedLine.example;
    const parsed = phone.parse(example);
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed, parsePhoneNumber(example));
    assert.equal(phone.validate(example).status, 'valid');
    assert.equal(validatePhoneNumber(example).status, 'valid');
    assert.equal(formatPhoneNumber(parsed.value, {format: 'E.164'}), example);
    assert.equal(parsePhoneNumberOrThrow(example).number, example);
    assert.equal(phoneParser.parse(example).ok, true);
    assert.throws(() => phone.parseOrThrow('abc'), PhoneParseError);
    assert.equal(typeof createPhoneInput(phone).edit, 'function');
    const edit = editPhoneInput(phone, {value: '', selectionStart: 0, selectionEnd: 0}, {inputType: 'insertText', data: example});
    assert.equal(typeof edit.value, 'string');
    const text = 'Call ' + example + ' please.';
    const matches = extractPhoneNumbers(text, {parser: phone});
    assert.equal(matches.length, 1);
    assert.equal(text.slice(matches[0].start, matches[0].end), matches[0].raw);
    assert.equal([...iteratePhoneNumbers(text, {parser: phone})].length, 1);
    const countryIds = ${JSON.stringify(countryIds)};
    for (const id of countryIds) {
      const { default: country } = await import(${JSON.stringify(`${packageName}/countries/`)} + id);
      assert.equal(country.id, id);
      assert.match(country.callingCode, /^\\d{1,3}$/u);
    }
    console.log(JSON.stringify({example, countrySubpaths: countryIds.length, exports: ['root', 'all', 'input', 'extract', 'countries/*']}));
  `;
  await writeFile(path.join(temporary, 'consumer.js'), consumer);
  const consumerResult = JSON.parse(run(process.execPath, ['consumer.js'], temporary));
  await copyFile(path.join(root, 'tests/types/consumer.ts'), path.join(temporary, 'consumer.ts'));
  const tsc = path.join(root, 'node_modules/typescript/bin/tsc');
  run(process.execPath, [tsc, '--strict', '--noEmit', '--module', 'nodenext', '--moduleResolution', 'nodenext', '--target', 'esnext', '--lib', 'esnext,dom', 'consumer.ts'], temporary);
  const dependencies = JSON.parse(run('npm', ['ls', '--omit=dev', '--all', '--json'], temporary));
  assert.deepEqual(Object.keys(dependencies.dependencies[packageName].dependencies ?? {}), []);
  const report = {
    generatedAt: new Date().toISOString(), node: process.version, npm: run('npm', ['--version'], root).trim(),
    name: manifest.name, version: manifest.version, filename: packed.filename,
    tarballBytes: packed.size, unpackedBytes: packed.unpackedSize, entryCount: packed.entryCount,
    sha256: createHash('sha256').update(await readFile(tarball)).digest('hex'),
    checks: { cleanInstall: 'passed', publicExports: 'passed', typeDeclarations: 'passed', internalDocumentationLinks:'passed', internalLinkCount, runtimeDependencies: 'none', installScripts: 'none' },
    consumer: consumerResult,
  };
  await writeFile(path.join(root, 'reports/package.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
} finally {
  await rm(temporary, { recursive: true, force: true });
}
