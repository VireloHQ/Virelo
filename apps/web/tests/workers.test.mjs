import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const config = JSON.parse(await readFile(new URL('wrangler.jsonc', root), 'utf8'));

test('Workers previews inherit the top-level static build and compatibility settings', async () => {
  const pkg = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
  assert.equal(config.name, pkg.name);
  assert.match(config.compatibility_date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(config.assets.directory, './dist');
  assert.equal(config.main, './worker/metadata.mjs');
  assert.deepEqual(config.previews.durable_objects, config.durable_objects);
  assert.equal(config.durable_objects.bindings[0].class_name, config.migrations[0].new_sqlite_classes[0]);
});

test('Production and Worker Previews declare independent quota bindings', () => {
  const production = config.ratelimits;
  const preview = config.previews.ratelimits;
  assert.deepEqual(preview.map(binding => binding.name),
    ['ROOM_LIMIT', 'METADATA_CLIENT_LIMIT', 'METADATA_LOCATION_LIMIT']);
  assert.deepEqual(preview.map(binding => binding.name), production.map(binding => binding.name));
  assert.equal(new Set([...production, ...preview].map(binding => binding.namespace_id)).size, 6);
  for (const [i, binding] of preview.entries()) {
    assert.equal(binding.simple.period, production[i].simple.period);
    assert.ok(binding.simple.limit <= production[i].simple.limit);
  }
});

test('Workers retain route-specific SPA rewrites, security headers and real custom 404s', async () => {
  assert.equal(config.assets.not_found_handling, '404-page', 'do not rewrite missing assets to the SPA');
  assert.deepEqual(config.assets.run_worker_first, ['/api/metadata/*','/api/rtc/*'], 'static responses must retain _headers');
  const assets = new URL(config.assets.directory + '/', root);
  for (const file of ['_headers', '_redirects', '404.html']) {
    assert.equal(await readFile(new URL(file, assets), 'utf8'),
      await readFile(new URL('web/public/' + file, root), 'utf8'), file);
  }
});
