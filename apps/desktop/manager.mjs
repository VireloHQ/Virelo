// The trusted native host launches this adapter on demand. All control
// actions use the CLI's existing, authenticated, profile-scoped IPC.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { isIP } from 'node:net';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { controlProfile, sendControl } from '../server/dist/server-control.js';
import {
  readServerSettings,
  writeServerSettings,
  validateServerSettings
} from '../server/dist/server-settings.js';
import { runningServer, waitForStop } from '../server/dist/server-process.js';
import { terminalBrowserUrl, ensureRestartPortAvailable } from '../server/dist/terminal-server.js';
import { networkUrls } from '../server/dist/network-urls.js';
import { TerminalLog } from '../server/dist/terminal-log.js';
import { VIRELO_VERSION } from '../server/dist/version.js';
import { assertSupportedNode } from '../server/dist/runtime.js';

const cli = fileURLToPath(new URL('../server/dist/cli.js', import.meta.url));
const run = promisify(execFile);
function interfaces() {
  const hosts = new Map();
  for (const [name, records] of Object.entries(networkInterfaces())) {
    for (const { address, internal, scopeid } of records ?? []) {
      if (!internal && !scopeid && isIP(address) && !address.includes('%')) hosts.set(address, name);
    }
  }
  return [...hosts].map(([address, name]) => ({ address, name }));
}
const identity = status => (status ? status.pid + '-' + status.startedAt : '');
function fail(code) {
  throw new Error(code);
}
async function execute(data, args) {
  try {
    return (
      await run(process.execPath, [cli, ...args, '--data', data], {
        windowsHide: true,
        timeout: 55000,
        maxBuffer: 65536,
        encoding: 'utf8'
      })
    ).stdout;
  } catch (error) {
    if (/EADDRINUSE|port is already in use/.test(error.stderr)) fail('port-in-use');
    if (/Administrator not found/.test(error.stderr)) fail('no-admin');
    fail('server-action-failed');
  }
}
function address(status) {
  if (!isIP(status.host)) fail('unsupported-host');
  return terminalBrowserUrl(status);
}

export async function manage(data, request) {
  assertSupportedNode();
  if (!isAbsolute(data) || !request || typeof request.action !== 'string') fail('invalid-action');
  const { action } = request;
  if (action === 'status' && !existsSync(data))
    return { version: VIRELO_VERSION, current: null, configured: null };
  const profile = await controlProfile(data);
  const current = await runningServer(profile);
  const configured = await readServerSettings(profile.dataDir);
  const snapshot = async () => {
    const state = await runningServer(profile);
    if (!state) return { version: VIRELO_VERSION, current: null, configured };
    const libraryReply = await sendControl(profile, { action: 'libraries' });
    return {
      version: VIRELO_VERSION,
      configured,
      current: {
        identity: identity(state),
        version: state.version,
        pid: state.pid,
        startedAt: state.startedAt,
        host: state.host,
        port: state.port,
        url: address(state),
        managed: !!state.restartSupported,
        addresses: networkUrls(state.host, state.port),
        interfaces: interfaces(),
        scanRunning: state.scanRunning,
        libraries: libraryReply?.ok ? (libraryReply.libraries ?? []) : []
      }
    };
  };
  if (action === 'status') return snapshot();
  if ((request.identity ?? '') !== identity(current)) fail('server-changed');
  if (action === 'logs') {
    const log = new TerminalLog(join(profile.controlDir, 'server.log'));
    await log.update();
    return { entries: log.entries.slice(-400) };
  }
  if (action === 'reset') {
    if (current) fail('stop-first');
    const name = request.username;
    if (typeof name !== 'string' || name.length > 128 || !name.trim() || /[\x00-\x1f]/.test(name))
      fail('invalid-name');
    const output = await execute(data, ['--reset-password=' + name.trim()]);
    const password = output.match(/^Temporary password: ([a-zA-Z0-9_-]+)$/m)?.[1];
    if (!password) fail('server-action-failed');
    return { password };
  }
  if (action === 'start' || action === 'restart' || action === 'configure') {
    // The CLI also accepts a single local interface. Never resolve an
    // arbitrary hostname from a webview or save a potentially stale NIC.
    const specific = action === 'restart' && interfaces().some(nic => nic.address === request.host);
    const settings = validateServerSettings({
      host: specific ? '127.0.0.1' : request.host,
      port: request.port
    });
    if (specific) settings.host = request.host;
    if (!['127.0.0.1', '::1'].includes(settings.host) && request.allowNetwork !== true)
      fail('permission-required');
    if (!['127.0.0.1', '::1'].includes(settings.host) && action !== 'restart') fail('local-first');
    if (action === 'configure') {
      await writeServerSettings(data, settings);
      return snapshot().then(status => ({ ...status, configured: settings }));
    }
    if (action === 'start' && current) fail('already-running');
    if (action === 'restart' && !current?.restartSupported) fail('externally-managed');
    try {
      await ensureRestartPortAvailable(settings.host, settings.port, current?.port ?? -1);
    } catch {
      fail('port-in-use');
    }
    await execute(data, [
      ...(action === 'restart' ? ['restart'] : []),
      '--background',
      '--no-open',
      '--no-tui',
      '--host=' + settings.host,
      '--port=' + settings.port
    ]);
    const after = await snapshot();
    if (
      !after.current ||
      after.current.host !== settings.host ||
      (settings.port && after.current.port !== settings.port)
    )
      fail('server-changed');
    return after;
  }
  if (!current) fail('not-running');
  if (action === 'stop') {
    if (!current.restartSupported && !request.owned) fail('externally-managed');
    const reply = await sendControl(profile, { action: 'stop' });
    if (!reply?.ok) fail('server-action-failed');
    await waitForStop(profile);
  } else if (action === 'scan' || action === 'addMedia') {
    if (action === 'addMedia' && (!request.path || !isAbsolute(request.path))) fail('invalid-action');
    const reply = await sendControl(profile, action === 'scan' ? { action } : { action, path: request.path });
    if (!reply?.ok) fail('server-action-failed');
  } else fail('invalid-action');
  return snapshot();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    let input = '';
    for await (const chunk of process.stdin.setEncoding('utf8')) {
      input += chunk;
      if (input.length > 65536) fail('invalid-action');
    }
    const result = await manage(process.argv[2], JSON.parse(input));
    process.stdout.write(JSON.stringify({ ok: true, result }));
  } catch (error) {
    // stderr may include server paths or sensitive output. Do not forward it.
    const code = /^[a-z-]{2,50}$/.test(error.message) ? error.message : 'server-action-failed';
    process.stdout.write(JSON.stringify({ ok: false, code }));
  }
}
