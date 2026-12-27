import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, copyFile, mkdir, mkdtemp, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir, tmpdir, userInfo } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as wait } from 'node:timers/promises';

assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted', 'Requires a disposable GitHub runner');
assert.equal(process.env.GITHUB_ACTIONS, 'true');
const target = { linux: { x64: 'linux-x64' }, darwin: { arm64: 'macos-arm64', x64: 'macos-x64' } }[process.platform]?.[process.arch];
assert.ok(target && target === process.env.UPDATE_TARGET, 'Candidate must match the runner');
const linux = process.platform === 'linux';
const ext = linux ? 'deb' : 'dmg';
const { identifier, version: sourceVersion } = JSON.parse(await readFile('src-tauri/tauri.conf.json', 'utf8'));
assert.match(identifier, /^dev\.virelo\.desktop$/);
const prior = '0.1.1'; // Last public package. Use its installation and add the updater to the test process.
const assets = resolve(process.env.UPDATE_ASSETS);
const [candidateName] = (await readdir(assets)).filter(file => file.endsWith('-' + target + '.' + ext));
const version = candidateName?.match(/^Virelo-(\d+\.\d+\.\d+)-/)?.[1];
assert.ok(version === sourceVersion || version === prior, 'Use the current candidate or a rehearsal of the published package');
const bootstrapVersion = version === prior ? '0.1.0' : prior;
const name = (v) => 'Virelo-' + v + '-' + target + '.' + ext;
const manifest = Buffer.from(process.env.UPDATE_MANIFEST ?? '', 'base64');
const signature = Buffer.from(process.env.UPDATE_SIGNATURE ?? '', 'base64');
assert.ok(manifest.length > 0 && manifest.length <= 65536 && signature.length > 0 && signature.length <= 65536);
const candidate = join(assets, name(version));
// LaunchServices reports the resolved path on macOS (/private/var rather than /var).
const root = await realpath(await mkdtemp(join(tmpdir(), 'virelo-upgrade-')));
const archive = join(root, name(prior));
const releasePath = '/download/desktop-v' + version + '/';
const requests = new Set();
let approved = false;
const command = (file, args, options = {}) => execFileSync(file, args, { encoding: 'utf8', timeout: 120000, ...options });
function run(file, args, options) {
  return new Promise((done, fail) => {
    const child = spawn(file, args, { stdio: 'inherit', ...options });
    child.once('error', fail);
    child.once('exit', status => status === 0 ? done() : fail(new Error(file + ' exited ' + status)));
  });
}
async function digest(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
function hashIn(bytes, file) {
  const lines = bytes.toString('utf8').split(/\r?\n/);
  const match = lines.find(line => line.endsWith('  ' + file));
  assert.match(match ?? '', /^[a-f0-9]{64}  /);
  return match.slice(0, 64);
}

const env = { ...process.env, TMPDIR: root };
if (linux) Object.assign(env, {
  XDG_CONFIG_HOME: join(root, 'config'), XDG_DATA_HOME: join(root, 'data'),
  XDG_CACHE_HOME: join(root, 'cache'), LIBGL_ALWAYS_SOFTWARE: '1', WEBKIT_DISABLE_DMABUF_RENDERER: '1'
});
const profile = linux ? join(env.XDG_DATA_HOME, identifier) : join(homedir(), 'Library', 'Application Support', identifier);
const database = join(profile, 'desktop.sqlite');
const bundle = join(root, 'Virelo.app');
const exe = linux ? '/usr/bin/virelo-desktop' : join(bundle, 'Contents', 'MacOS', 'virelo-desktop');
const rule = '/etc/polkit-1/rules.d/40-virelo-staged-upgrade.rules';
let installed = false;
let packageId;
let client;
let mount;
const seed = 'Keep this queued playlist';
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://127.0.0.1').pathname;
  if (path === '/releases') {
    // Wait for the old app to open its database. Seed it before advertising the update.
    const db = new DatabaseSync(database);
    try {
      if (!db.prepare('SELECT id FROM playlists WHERE name=?').get(seed))
        db.prepare('INSERT INTO playlists(name) VALUES(?)').run(seed);
    } finally { db.close(); }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify([{ tag_name: 'desktop-v' + version, draft: false, prerelease: false }]));
    return;
  }
  if (path === '/approved' && req.method === 'POST') {
    approved = true;
    res.end('ok');
    return;
  }
  if (!path.startsWith(releasePath)) { res.writeHead(404).end(); return; }
  if (!approved) { res.writeHead(403).end(); return; }
  const file = path.slice(releasePath.length);
  if (file === 'SHA256SUMS.txt') { requests.add(file); res.end(manifest); }
  else if (file === 'SHA256SUMS.txt.p7s') { requests.add(file); res.end(signature); }
  else if (file === name(version)) {
    requests.add(file);
    const stream = createReadStream(candidate);
    stream.once('error', error => res.destroy(error));
    res.once('close', () => stream.destroy());
    stream.pipe(res);
  } else res.writeHead(404).end();
});
function processes() {
  return command('ps', ['-axww', '-o', 'pid=,command=']).split('\n').flatMap(line => {
    const match = line.trim().match(/^(\d+)\s+(.+)$/);
    const path = match?.[2].split(' ', 1)[0];
    if (!path) return [];
    const resolved = path.startsWith('/var/') && !linux ? '/private' + path : path;
    return resolved === exe ? [Number(match[1])] : [];
  });
}
async function prepareBootstrap(origin) {
  const patch = async (path, update) => {
    const original = await readFile(path, 'utf8');
    const changed = update(original);
    assert.notEqual(changed, original, path);
    await writeFile(path, changed);
  };
  // Only the unshipped bootstrap process points to localhost. The installed
  // candidate is the untouched artifact from the release CI run.
  await patch('src-tauri/src/update.rs', source => source
    .replace('https://api.github.com/repos/VireloHQ/Virelo/releases', origin + '/releases')
    .replace('https://github.com/VireloHQ/Virelo/releases/download/', origin + '/download/')
    .replace('approved_update(&win, tag))', 'approved_update(&win, tag).inspect_err(|err| eprintln!("Upgrade audit: {err}")))'));
  await patch('src-tauri/src/main.rs', source => source.replace('.invoke_handler(main_only', [
    '.on_page_load(|webview, page| {',
    '    if webview.label() == "main" && page.event() == tauri::webview::PageLoadEvent::Finished {',
    '        let _ = webview.eval(include_str!("staged-update-audit.js"));',
    '    }',
    '})',
    '.invoke_handler(main_only'
  ].join('\n')));
  const js = [
    '(() => {',
    '  const invoke = window.__TAURI_INTERNALS__.invoke;',
    '  let phase = 0;',
    '  const timer = setInterval(async () => {',
    '    if (phase === 0 && document.querySelector(".update-available")) {',
    '      phase = 1;',
    '      invoke("install_desktop_update", {tag:' + JSON.stringify('desktop-v' + version) + '}).catch(console.error);',
    '    } else if (phase === 1 && document.querySelector(".virelo-confirm-dialog")) {',
    '      const [prompt] = await invoke("pending_confirmations");',
    '      if (prompt?.action !== "update") return;',
    '      phase = 2;',
    '      clearInterval(timer);',
    '      await invoke("record_audit_approval");',
    '      await invoke("answer_confirmation", {id:prompt.id, approve:true});',
    '    }',
    '  }, 200);',
    '})();'
  ].join('\n');
  await writeFile('src-tauri/src/staged-update-audit.js', js);
  await patch('src-tauri/src/main.rs', source => source
    .replace('fn main() {', [
      '#[tauri::command]',
      'async fn record_audit_approval() -> Result<()> {',
      '    reqwest::Client::new().post(' + JSON.stringify(origin + '/approved') + ').send().await',
      '        .and_then(reqwest::Response::error_for_status).map(|_| ()).map_err(|e| e.to_string())',
      '}',
      'fn main() {'
    ].join('\n'))
    .replace('update::install_desktop_update,', 'update::install_desktop_update,\n            record_audit_approval,'));
  await patch('package.json', source => source.replace('"version": "' + sourceVersion + '"', '"version": "' + bootstrapVersion + '"'));
  await run('npm', ['run', 'build'], { env });
  const config = JSON.stringify({ version: bootstrapVersion });
  await run('cargo', ['build', '--locked', '--features', 'custom-protocol', '--manifest-path', 'src-tauri/Cargo.toml'],
    { env: { ...env, TAURI_CONFIG: config } });
  return resolve(process.env.CARGO_TARGET_DIR ?? 'src-tauri/target', 'debug', 'virelo-desktop');
}

try {
  assert.equal(await digest(candidate), hashIn(manifest, name(version)), 'CI artifact matches the staged manifest');
  await access(profile).then(() => assert.fail('The runner already has a Virelo profile'), error => assert.equal(error.code, 'ENOENT'));
  await run('curl', ['--fail', '--silent', '--show-error', '--location', '--retry', '3', '--max-time', '180',
    '--output', archive, 'https://github.com/VireloHQ/Virelo/releases/download/desktop-v' + prior + '/' + name(prior)]);
  const priorManifest = await readFile('tests/fixtures/desktop-0.1.1.sums');
  assert.equal(await digest(archive), hashIn(priorManifest, name(prior)), 'Public baseline matches its published digest');
  await new Promise((done, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', done); });
  const bootstrap = await prepareBootstrap('http://127.0.0.1:' + server.address().port);
  if (linux) {
    packageId = command('dpkg-deb', ['-f', archive, 'Package']).trim();
    assert.match(packageId, /^virelo$/i);
    assert.throws(() => command('dpkg-query', ['-W', packageId], { stdio: 'pipe' }), 'Package must be absent before test');
    await run('sudo', ['/usr/bin/dpkg', '--install', archive]);
    installed = true;
    await run('sudo', ['/usr/bin/install', '-m755', bootstrap, exe]);
    const prefix = '/usr/bin/dpkg --install ' + join(root, 'virelo-update-');
    const policy = [
      'polkit.addRule(function(action, subject) {',
      '  if (subject.user !== ' + JSON.stringify(userInfo().username) + ' || action.id !== "org.freedesktop.policykit.exec") return;',
      '  var command = action.lookup("command_line") || "";',
      '  if (action.lookup("program") === "/usr/bin/dpkg" && command.indexOf(' + JSON.stringify(prefix) + ') === 0 &&',
      '      command.slice(-' + (name(version).length + 1) + ') === ' + JSON.stringify('/' + name(version)) + ') return polkit.Result.YES;',
      '});'
    ].join('\n');
    const policyFile = join(root, 'upgrade.rules');
    await writeFile(policyFile, policy);
    await run('sudo', ['/usr/bin/install', '-m644', policyFile, rule]);
  } else {
    mount = join(root, 'old-disk');
    await mkdir(mount);
    await run('/usr/bin/hdiutil', ['attach', '-readonly', '-nobrowse', '-mountpoint', mount, archive]);
    await run('/usr/bin/ditto', [join(mount, 'Virelo.app'), bundle]);
    await run('/usr/bin/hdiutil', ['detach', mount]);
    mount = undefined;
    await copyFile(bootstrap, exe);
    await run('/usr/bin/codesign', ['--force', '--sign', '-', bundle]);
  }
  const priorBinary = await digest(exe);
  client = spawn(exe, [], { cwd: root, env, stdio: 'inherit' });
  let status;
  client.once('exit', (code, signal) => { status = { code, signal }; });
  client.once('error', error => { status = { error }; });
  for (let i = 0; i < 180 && !status; i++) await wait(1000);
  assert.deepEqual(status, { code: 0, signal: null }, 'The previous app should exit after applying the signed update');
  assert.ok(approved, 'The app requested confirmation');
  assert.deepEqual([...requests], ['SHA256SUMS.txt', 'SHA256SUMS.txt.p7s', name(version)]);
  assert.notEqual(await digest(exe), priorBinary, 'The installer replaced the previous executable');
  if (linux) assert.equal(command('dpkg-query', ['-W', '-f=${Version}', packageId]).trim(), version);
  else {
    assert.equal(command('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleShortVersionString', join(bundle, 'Contents', 'Info.plist')]).trim(), version);
    await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle]);
  }
  for (let i = 0; i < 25 && processes().length === 0; i++) await wait(1000);
  const [restarted] = processes();
  if (!restarted && !linux) {
    try {
      console.error(command('/usr/bin/log', ['show', '--last', '2m', '--style', 'compact',
        '--predicate', 'eventMessage CONTAINS "Virelo.app" AND (process == "launchservicesd" OR process == "runningboardd")']))
    } catch { /* Preserve the original assertion if logs are unavailable. */ }
  }
  assert.ok(restarted && restarted !== client.pid, 'The app started the installed build');
  await wait(3000);
  assert.ok(processes().includes(restarted), 'The updated process stays running');
  const db = new DatabaseSync(database, { readOnly: true });
  try { assert.ok(db.prepare('SELECT id FROM playlists WHERE name=?').get(seed), 'Saved library data survived'); }
  finally { db.close(); }
  console.log('PASS ' + target + ': signed ' + version + ' candidate installs and restarts through Virelo, retaining the old profile');
} finally {
  client?.kill();
  for (const pid of processes()) process.kill(pid);
  if (mount) command('/usr/bin/hdiutil', ['detach', mount], { stdio: 'inherit' });
  if (installed) {
    command('sudo', ['/usr/bin/rm', '-f', rule]);
    command('sudo', ['/usr/bin/dpkg', '--remove', packageId], { stdio: 'inherit' });
  }
  server.close();
}
