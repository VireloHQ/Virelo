import { execFile, spawn } from 'node:child_process';
import { lstat, mkdir, mkdtemp, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { CliOptions } from './cli-options.js';
import { acquireStartupLock, sendControl, type ControlProfile, type ServerSnapshot } from './server-control.js';
import { isContainer, runningServer, startDetached, stopDetached, waitForStop } from './server-process.js';
import { VIRELO_VERSION } from './version.js';

const registry = 'https://registry.npmjs.org';
const exec = promisify(execFile);
const installedEntry = fileURLToPath(new URL('./cli.js', import.meta.url));
const stablePattern = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;

function needsUpdate(current: string, latest: string) {
  const core = current.split(/[+-]/, 1)[0];
  if (!stablePattern.test(core) || !stablePattern.test(latest)) throw new Error('Invalid Virelo release version.');
  const have = core.split('.').map(Number);
  const next = latest.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (have[i] !== next[i]) return have[i] < next[i];
  }
  return current.split('+', 1)[0].includes('-');
}

async function latestVersion(): Promise<string> {
  const response = await fetch(registry + '/virelo/latest', {
    signal: AbortSignal.timeout(8000), redirect: 'error', headers: { accept: 'application/json' }
  });
  if (!response.ok) throw new Error('Could not check the npm registry for updates.');
  const entry = await response.json();
  if (!entry || typeof entry !== 'object' || !('name' in entry) || entry.name !== 'virelo' ||
      !('version' in entry) || typeof entry.version !== 'string' || !stablePattern.test(entry.version))
    throw new Error('The npm registry did not return a stable Virelo release.');
  return entry.version;
}

function npm(args: string[], cwd: string) {
  const candidate = process.env.npm_execpath;
  if (candidate && isAbsolute(candidate) && basename(candidate) === 'npm-cli.js')
    return exec(process.execPath, [candidate, ...args], { cwd, timeout: 180000, windowsHide: true });
  if (process.platform === 'win32') {
    const cli = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    return exec(process.execPath, [cli, ...args], { cwd, timeout: 180000, windowsHide: true });
  }
  return exec('npm', args, { cwd, timeout: 180000 });
}

async function privateDirectory(path: string, create = false) {
  if (create) await mkdir(path, { recursive: true, mode: 0o700 });
  const info = await lstat(path);
  if (!info.isDirectory() || info.isSymbolicLink() ||
      (process.getuid && (info.uid !== process.getuid() || (info.mode & 0o022) !== 0))) {
    throw new Error('Unsafe permissions on the Virelo update directory.');
  }
}

async function verifyEntry(entry: string, version: string) {
  const manifest = JSON.parse(await readFile(join(dirname(entry), '..', 'package.json'), 'utf8'));
  if (manifest.name !== 'virelo' || manifest.version !== version || !(await stat(entry)).isFile())
    throw new Error('The installed npm package does not match the Virelo release.');
  return entry;
}

// A profile can use the staged package on future launches from npx or a pinned
// package. Follow only the generated directory name, never a path from JSON.
export async function updatedEntry(profile: ControlProfile): Promise<string | undefined> {
  const cache = join(profile.controlDir, 'npm-updates');
  try {
    await privateDirectory(cache);
    await privateDirectory(profile.controlDir);
    const marker = JSON.parse(await readFile(join(cache,'current.json'), 'utf8'));
    if (typeof marker.directory !== 'string' || !/^release-[a-zA-Z0-9]{6}$/.test(marker.directory) ||
        typeof marker.version !== 'string' || !needsUpdate(VIRELO_VERSION, marker.version)) return;
    const release = join(cache, marker.directory);
    await privateDirectory(release);
    const entry = join(release, 'node_modules', 'virelo', 'dist', 'cli.js');
    const resolved = await realpath(entry);
    if (resolved !== entry && resolved !== await realpath(release) + entry.slice(release.length)) return;
    return await verifyEntry(resolved, marker.version);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

export async function runUpdatedCli(entry: string, argv: string[]): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const processChild = spawn(process.execPath, [entry, ...argv], { stdio: 'inherit' });
    processChild.once('error', reject);
    processChild.once('exit', (code, signal) => {
      process.exitCode = code ?? (signal === 'SIGINT' ? 130 : 1);
      resolve();
    });
  });
}

function sameServer(left: ServerSnapshot | null, right: ServerSnapshot | null) {
  return left?.pid === right?.pid && left?.startedAt === right?.startedAt;
}

export async function updateNpm(options: CliOptions, profile?: ControlProfile, activeEntry?: string) {
  const latest = await latestVersion();
  const before = profile ? await runningServer(profile) : null;
  const current = activeEntry
    ? String(JSON.parse(await readFile(join(dirname(activeEntry), '..', 'package.json'), 'utf8')).version)
    : VIRELO_VERSION;
  const install = needsUpdate(current, latest);
  const restart = before !== null && needsUpdate(before.version, latest);
  if (!install && !restart) {
    console.log(`Virelo is up to date (latest npm release: ${latest}).`);
    return;
  }
  console.log(`Virelo ${latest} is available. Current CLI: ${current}.`);
  if (options.checkUpdate) return;
  if (!profile) throw new Error('A Virelo profile is required for installation.');
  if (isContainer() || before && !before.restartSupported)
    throw new Error('Update this server through its container or service manager.');
  if (before && !restart && before.version !== latest)
    throw new Error('The running server is newer than the public npm release.');
  if (!options.acceptUpdate) {
    if (!process.stdin.isTTY) throw new Error('Use "virelo update --yes" to approve the update in a non-interactive terminal.');
    const prompt = createInterface({ input: process.stdin, output: process.stdout });
    try {
      const answer = await prompt.question(before ? 'Install the update and restart the server? [y/N] ' : 'Install the update? [y/N] ');
      if (!/^y(?:es)?$/i.test(answer.trim())) return;
    } finally { prompt.close(); }
  }

  await privateDirectory(profile.controlDir, true);
  const cache = join(profile.controlDir, 'npm-updates');
  await privateDirectory(cache, true);
  const unlock = await acquireStartupLock({ ...profile, lockDir: join(cache,'updating') });
  try {
    let entry = activeEntry ?? installedEntry;
    let staged: string | undefined;
    if (current !== latest) {
      const release = await mkdtemp(join(cache,'release-'));
      await npm(['install','--prefix',release,'--no-package-lock','--ignore-scripts','--no-audit','--no-fund',
        '--registry='+registry,'virelo@'+latest], release);
      entry = await verifyEntry(join(release,'node_modules','virelo','dist','cli.js'), latest);
      const { stdout: reported } = await exec(process.execPath,[entry,'--version'],{ timeout:10000, windowsHide:true });
      if (reported.trim() !== latest) throw new Error('Could not start the downloaded Virelo CLI.');
      staged = basename(release);
    }

    let restartOptions = options;
    if (!sameServer(before, await runningServer(profile)))
      throw new Error('The running server changed. Check its status and retry.');
    if (before) {
      const libraries = await sendControl(profile, { action: 'libraries' });
      if (!libraries?.ok || !libraries.libraries || !sameServer(before,libraries.status))
        throw new Error('Could not save the running server’s library selection.');
      const mediaPaths = libraries.libraries.filter(folder => !folder.persistent).map(folder => folder.path);
      for (const path of mediaPaths)
        if (!(await stat(path)).isDirectory()) throw new Error('A temporary media folder is unavailable: '+path);
      restartOptions = { ...options, host: before.host, port: before.port, mediaPaths };
      if (!await stopDetached(profile, before)) throw new Error('The server stopped before the update could start.');
      await waitForStop(profile);
    }
    if (staged) {
      const marker = join(cache, staged + '.json');
      await writeFile(marker, JSON.stringify({ directory: staged, version: latest }), { mode: 0o600 });
      await rename(marker,join(cache,'current.json'));
    }
    if (before) {
      const { status } = await startDetached(profile,restartOptions,entry);
      if (status.version !== latest)
        throw new Error('Another server started using the profile. Check its version with "virelo status".');
      console.log(`Virelo ${latest} is running at ${status.url}.`);
    } else {
      console.log(`Virelo ${latest} is ready for this profile.`);
    }
  } finally { await unlock(); }
}
