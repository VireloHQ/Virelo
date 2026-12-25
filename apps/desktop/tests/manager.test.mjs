import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { manage } from '../manager.mjs';

test(
  'desktop controls only the chosen server and preserves transient folders through a restart',
  { timeout: 120000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'virelo-control-'));
    const data = join(root, 'profile'),
      empty = join(root, 'second'),
      media = join(root, 'temporary');
    const local = { port: 0, host: '127.0.0.1' };
    const status = () => manage(data, { action: 'status' });
    await mkdir(media);
    try {
      assert.equal((await status()).current, null);
      await assert.rejects(access(data));
      await assert.rejects(
        manage(data, { action: 'start', host: '0.0.0.0', port: 0 }),
        /permission-required/
      );
      await assert.rejects(manage(data, { action: 'configure', host: '::', port: 0 }), /permission-required/);
      await assert.rejects(
        manage(data, { action: 'start', host: 'outside', port: 0 }),
        /Host must be localhost or all interfaces/
      );
      const saved = await manage(data, { action: 'configure', ...local });
      assert.deepEqual(saved.configured, local);
      const first = (await manage(data, { action: 'start', ...local })).current;
      assert.equal(first.host, local.host);
      assert.equal(first.managed, true);
      assert.deepEqual(first.libraries, []);
      assert.deepEqual(first.addresses, []);
      for (const nic of first.interfaces) {
        await assert.rejects(
          manage(data, { action: 'restart', identity: first.identity, host: nic.address, port: 0 }),
          /permission-required/
        );
      }
      await assert.rejects(
        manage(data, {
          action: 'start',
          host: '0.0.0.0',
          port: 0,
          allowNetwork: true,
          identity: first.identity
        }),
        /local-first/
      );
      assert.match(first.url, /^http:\/\/127\.0\.0\.1:\d+$/);
      const { identity } = first;
      assert.equal((await manage(empty, { action: 'status' })).current, null);
      await assert.rejects(manage(data, { action: 'stop', identity: 'other' }), /server-changed/);
      await assert.rejects(manage(data, { action: 'reset', identity, username: 'admin' }), /stop-first/);
      const folder = await manage(data, { action: 'addMedia', path: media, identity });
      assert.equal(folder.current.libraries[0].persistent, 0);
      await manage(data, { action: 'scan', identity });
      const response = await fetch(first.url + '/api/auth/setup', {
        method: 'POST',
        headers: { 'X-Virelo-Request': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'owner', password: 'test password' })
      });
      assert.equal(response.status, 200);
      assert.equal((await fetch(first.url + '/api/media')).status, 401);
      const logs = await manage(data, { action: 'logs', identity });
      assert.ok(Array.isArray(logs.entries));
      const second = (await manage(data, { action: 'restart', ...local, identity })).current;
      assert.notEqual(second.identity, identity);
      assert.equal(second.libraries.length, 1);
      await assert.rejects(manage(data, { action: 'stop', identity }), /server-changed/);
      const stopped = await manage(data, { action: 'stop', identity: second.identity });
      assert.equal(stopped.current, null);
      const result = await manage(data, { action: 'reset', username: 'owner' });
      assert.match(result.password, /^[a-zA-Z0-9_-]{27}$/);
      const restarted = (await manage(data, { action: 'start', ...local })).current;
      const login = await fetch(restarted.url + '/api/auth/login', {
        method: 'POST',
        headers: { 'X-Virelo-Request': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'owner', password: result.password })
      });
      assert.equal(login.status, 200);
      assert.equal(restarted.libraries.length, 0);
    } finally {
      const { current } = await status();
      if (current) await manage(data, { action: 'stop', identity: current.identity });
      await rm(root, { recursive: true, force: true });
    }
  }
);
