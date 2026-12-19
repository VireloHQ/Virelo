import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

test('desktop strings have four translations or a shared catalog entry', async () => {
  const src = new URL('../web/src/', import.meta.url);
  const custom = JSON.parse(await readFile(new URL('messages.json', src), 'utf8'));
  const shared = JSON.parse(
    await readFile(new URL('../../../server/web/src/i18n/messages/en.json', src), 'utf8')
  );
  for (const [key, values] of Object.entries(custom)) {
    assert.equal(values.length, 4, key);
    for (const value of values) assert.ok(typeof value === 'string' && value.trim(), key);
  }
  for (const file of await readdir(src)) {
    if (!file.endsWith('.tsx')) continue;
    const code = await readFile(new URL(file, src), 'utf8');
    for (const [, key] of code.matchAll(/\bmsg\('([^'\n]+)'\)/g)) {
      assert.ok(Object.hasOwn(custom, key) || Object.hasOwn(shared, key), file + ' missing ' + key);
    }
  }
});
