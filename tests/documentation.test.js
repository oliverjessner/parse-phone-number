import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

test('README JavaScript integrations execute against the public exports', async () => {
  const markdown = await readFile(new URL('../README.md', import.meta.url), 'utf8');
  const examples = [...markdown.matchAll(/```js\n([\s\S]*?)```/gu)].map(match => match[1]);
  assert.ok(examples.length >= 8);
  for (const [index, source] of examples.entries()) {
    const prelude = source.includes('const phone =') ? '' : `
      import {createPhoneParser} from '@oliverj/parse-phone-number';
      import AT from '@oliverj/parse-phone-number/countries/AT';
      import DE from '@oliverj/parse-phone-number/countries/DE';
      import CH from '@oliverj/parse-phone-number/countries/CH';
      const phone=createPhoneParser({countries:[AT,DE,CH]});
    `;
    assert.doesNotThrow(() => execFileSync(process.execPath, ['--input-type=module', '--eval', prelude + source], {
      cwd: new URL('../', import.meta.url), stdio: 'pipe', timeout: 10_000,
    }), `README example ${index + 1}`);
  }
});
