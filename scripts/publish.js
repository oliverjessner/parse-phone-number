import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);

function publishOptions(input) {
  const options = [];
  for (let index = 0; index < input.length; index++) {
    const argument = input[index];
    if (argument === '--dry-run') {
      options.push(argument);
      continue;
    }
    const match = /^(--tag|--otp)(?:=(.*))?$/u.exec(argument);
    if (!match) throw new Error('Supported options: --dry-run, --tag <tag>, --otp <code>.');
    const value = match[2] ?? input[++index];
    if (!value || value.startsWith('-')) throw new Error(`${match[1]} requires a value.`);
    options.push(match[1], value);
  }
  return options;
}

function npm(command) {
  // npm run provides its CLI path, avoiding shell quoting and npm.cmd issues.
  const cli = process.env.npm_execpath;
  if (!cli && process.platform === 'win32') throw new Error('Run this script with npm run publish:npm.');
  const result = spawnSync(cli ? process.execPath : 'npm', cli ? [cli, ...command] : command, {
    cwd: root,
    stdio: 'inherit',
    shell: false,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.exitCode = result.status ?? 1;
    // Do not include command arguments: they can contain a one-time password.
    throw new Error(result.signal ? `npm stopped by ${result.signal}.` : 'npm failed; publishing stopped.');
  }
}

async function main() {
  if (args.includes('--help')) {
    console.log('Usage: npm run publish:npm -- [--dry-run] [--tag next] [--otp <code>]');
    console.log('Runs tests, metadata verification and installed-package checks, then publishes the verified tarball to npm.');
    return;
  }
  const options = publishOptions(args);
  for (const [label, command] of [
    ['Running tests', ['test']],
    ['Verifying metadata', ['run', 'metadata:check']],
    ['Building and verifying the npm package', ['run', 'package:verify']],
  ]) {
    console.log(`\n${label}…`);
    npm(command);
  }

  const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const report = JSON.parse(await readFile(path.join(root, 'reports/package.json'), 'utf8'));
  if (manifest.private || report.name !== manifest.name || report.version !== manifest.version ||
      typeof report.filename !== 'string' || path.basename(report.filename) !== report.filename || !report.filename.endsWith('.tgz')) {
    throw new Error('Package identity does not match the verified artifact.');
  }
  for (const check of ['cleanInstall', 'publicExports', 'typeDeclarations', 'internalDocumentationLinks']) {
    if (report.checks?.[check] !== 'passed') throw new Error(`Package check has not passed: ${check}.`);
  }
  const tarball = await readFile(path.join(root, 'artifacts', report.filename));
  if (createHash('sha256').update(tarball).digest('hex') !== report.sha256) {
    throw new Error('The tarball differs from the verified package.');
  }

  // Publish a private snapshot of the checked bytes, even if another process
  // rebuilds artifacts/ while npm waits for authentication.
  const temporary = await mkdtemp(path.join(tmpdir(), 'parse-phone-number-publish-'));
  try {
    const artifact = path.join(temporary, report.filename);
    await writeFile(artifact, tarball, { flag: 'wx' });
    console.log(`\n${options.includes('--dry-run') ? 'Dry-run for' : 'Running npm publish for'} ${report.name}@${report.version} to https://registry.npmjs.org/`);
    npm(['publish', artifact, '--access', 'public', '--registry', 'https://registry.npmjs.org/', '--ignore-scripts', ...options]);
    // npm can also inherit dry-run from .npmrc or the environment. Its output
    // states whether it published; do not claim a registry write from exit 0.
    console.log(options.includes('--dry-run') ? '\nDry-run finished; nothing was published.' : '\nnpm publish finished successfully; see the npm output above.');
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode ||= 1;
}
