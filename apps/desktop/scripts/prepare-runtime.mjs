// Build with the server release lock. Nothing is fetched when Virelo starts.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  access,
  readFile,
  mkdir,
  writeFile,
  copyFile,
  cp,
  readdir,
  chmod,
  rename,
  rm,
  realpath
} from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { join, resolve, relative, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { createWriteStream } from 'node:fs';
import assert from 'node:assert/strict';
import { npm } from '../../server/scripts/pack-release.mjs';
const desktop = fileURLToPath(new URL('../', import.meta.url));
const server = resolve(desktop, '../server');
const build = join(desktop, '.runtime'),
  bundle = join(build, 'bundle'),
  downloads = join(build, 'downloads');
const bin = join(bundle, 'bin'),
  mpv = join(bundle, 'mpv'),
  licenses = join(bundle, 'licenses');
const windows = process.platform === 'win32',
  mac = process.platform === 'darwin';
const nodeVersion = '22.23.4';
function run(program, args, options = {}) {
  return execFileSync(program, args, { windowsHide: true, encoding: 'utf8', timeout: 180000, ...options });
}
async function sha256(path) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash);
  return hash.digest('hex');
}
async function download(url, digest) {
  const file = join(downloads, basename(url));
  if ((await sha256(file).catch(() => null)) === digest) return file;
  const temporary = file + '.part';
  console.log('Fetching', basename(url));
  const response = await fetch(url, { signal: AbortSignal.timeout(240000) });
  if (!response.ok) throw Error('Cannot fetch ' + url + ' (' + response.status + ')');
  await pipeline(response.body, createWriteStream(temporary));
  assert.equal(await sha256(temporary), digest, 'unexpected digest for ' + url);
  await rename(temporary, file);
  return file;
}
async function prepareWindows() {
  assert.equal(process.arch, 'x64');
  const sdk = join(build, 'mpv');
  await mkdir(sdk, { recursive: true });
  const engine = await download(
    'https://github.com/shinchiro/mpv-winbuild-cmake/releases/download/20261210/mpv-dev-x86_64-20261210-git-afd386480c.7z',
    '9f7cb0c52e4e1297aa5ab2e33fe59273b81646a8d93b9361042d8d4c875d3af5'
  );
  run('7z', ['x', '-y', '-o' + sdk, engine, 'libmpv-2.dll']);
  await copyFile(join(sdk, 'libmpv-2.dll'), join(mpv, 'libmpv-2.dll'));
  if (process.argv.includes('--engine-only')) return;
  const ffmpeg = await download(
    'https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-full_build-shared.7z',
    '6bc6f09cd4379ed914489728044c1e0115861a9d47f7a1c07d71b8bec02708d7'
  );
  run('7z', ['e', '-y', '-r', '-o' + bin, ffmpeg, 'ffmpeg.exe', 'ffprobe.exe', '*.dll']);
  run('7z', ['e', '-y', '-r', '-o' + licenses, ffmpeg, 'LICENSE', 'README.txt']);
  const node = await download(
    'https://nodejs.org/dist/v' + nodeVersion + '/win-x64/node.exe',
    'dccc52de28d8df2ee22d2062424f8c563070d95d8ad70c54c4bf01d590dec14f'
  );
  await copyFile(node, join(bin, 'node.exe'));
  await access(join(licenses, 'LICENSE'));
  console.log(run(join(bin, 'ffmpeg.exe'), ['-version']).split('\n')[0]);
  console.log(run(join(bin, 'ffprobe.exe'), ['-version']).split('\n')[0]);
}
async function prepareUnix() {
  const hashes = {
    'darwin-arm64': 'c9e1dbc748b33ed2d14f42445191ecaf14c56259c7a9a26d0042c49ec2b66428',
    'darwin-x64': 'efcc2b0db6f94bf53eddb038fe2b370277a042bd29e4f19b8f8e23598795b819',
    'linux-x64': '1805bcd35e6815559bd2eb97db438d3fdb0eb3a5e6a977b7c1badca76337e9ce'
  };
  const target = process.platform + '-' + process.arch;
  assert(hashes[target], 'no pinned Node runtime for ' + target);
  const dir = 'node-v' + nodeVersion + '-' + target;
  const tar = await download(
    'https://nodejs.org/dist/v' + nodeVersion + '/' + dir + (mac ? '.tar.gz' : '.tar.xz'),
    hashes[target]
  );
  run('tar', ['-xf', tar, '-C', build, dir + '/bin/node']);
  await copyFile(join(build, dir, 'bin/node'), join(bin, 'node'));
  await chmod(join(bin, 'node'), 0o755);
  if (target === 'darwin-x64') {
    // Homebrew no longer publishes Intel bottles for the full mpv dependency tree.
    const headers = await download(
      'https://codeload.github.com/mpv-player/mpv/tar.gz/refs/tags/v0.42.0',
      'bcfebbfa2b65a6d88dc97ea18117831072373e38b5785a2afb874ed4df5070dd'
    );
    run('tar', ['-xf', headers, '-C', build, 'mpv-0.42.0/include/mpv']);
    const libs = await download(
      'https://github.com/media-kit/libmpv-darwin-build/releases/download/v0.7.3/libmpv-libs_v0.7.3_macos-amd64-video-full.tar.gz',
      'a80df4079e8a15db2237993bd4787fdd87ecb1e3c36de5dd832f4e4385f77704'
    );
    run('tar', ['-xf', libs, '-C', mpv, '--strip-components', '1']);
    await rename(join(mpv, 'libmpv.dylib'), join(mpv, 'libmpv.2.dylib'));
    for (const name of await readdir(mpv)) {
      const path = join(mpv, name);
      await chmod(path, 0o755);
      const deps = run('otool', ['-L', path]).split('\n').slice(2);
      for (const line of deps) {
        const dep = line.trim().split(' (')[0];
        if (!dep.startsWith('@rpath/')) continue;
        await access(join(mpv, basename(dep)));
        run('install_name_tool', ['-change', dep, '@loader_path/' + basename(dep), path]);
      }
      run('codesign', ['--force', '--sign', '-', path]);
    }
    const tools = await download(
      'https://github.com/jellyfin/jellyfin-ffmpeg/releases/download/v8.1.3-2/jellyfin-ffmpeg_8.1.3-2_portable_mac64-gpl.tar.xz',
      'd394180f1155f84857544a48a99869f5741ccc50c5a1f73d2797429a2b326448'
    );
    run('tar', ['-xf', tools, '-C', bin, 'ffmpeg', 'ffprobe']);
  } else if (mac) {
    const prefix = name => run('brew', ['--prefix', name]).trim();
    const lib = join(mpv, 'libmpv.2.dylib');
    await copyFile(join(prefix('mpv'), 'lib/libmpv.2.dylib'), lib);
    const targets = [lib];
    for (const tool of ['ffmpeg', 'ffprobe']) {
      await copyFile(join(prefix('ffmpeg'), 'bin', tool), join(bin, tool));
      targets.push(join(bin, tool));
    }
    for (const file of targets) await chmod(file, 0o755);
    run('dylibbundler', [
      '-of',
      '-b',
      ...targets.flatMap(f => ['-x', f]),
      '-d',
      mpv,
      '-p',
      '@loader_path/../mpv/'
    ]);
    for (const file of [...(await readdir(mpv)).map(f => join(mpv, f)), ...targets.slice(1)]) {
      const dependencies = run('otool', ['-L', file]).split('\n').slice(1);
      assert(
        !dependencies.some(
          line => /^\s*\/(opt|usr\/local)\//.test(line) && !line.includes('libmpv.2.dylib (')
        ),
        'unbundled library in ' + file
      );
      run('codesign', ['--force', '--sign', '-', file]);
    }
  }
}
async function stageServer() {
  npm(['run', 'build', '-w', 'virelo']);
  const output = join(bundle, 'server');
  const manifest = JSON.parse(await readFile(join(server, 'package.json'), 'utf8'));
  const lock = JSON.parse(await readFile(join(server, 'release-lock.json'), 'utf8'));
  assert.deepEqual(lock.packages[''].dependencies, manifest.dependencies);
  assert.equal(lock.version, manifest.version);
  const { overrides } = JSON.parse(await readFile(resolve(server, '../../package.json'), 'utf8'));
  await mkdir(output, { recursive: true });
  await mkdir(join(bundle, 'desktop'), { recursive: true });
  await copyFile(join(desktop, 'manager.mjs'), join(bundle, 'desktop/manager.mjs'));
  await writeFile(
    join(output, 'package.json'),
    JSON.stringify(
      {
        name: manifest.name,
        version: manifest.version,
        private: true,
        type: 'module',
        license: manifest.license,
        dependencies: manifest.dependencies,
        overrides
      },
      null,
      2
    )
  );
  await copyFile(join(server, 'release-lock.json'), join(output, 'package-lock.json'));
  await cp(join(server, 'dist'), join(output, 'dist'), { recursive: true });
  for (const name of ['LICENSE', 'LICENSES', 'PRIVACY.md', 'SECURITY.md'])
    await cp(join(server, name), join(output, name), { recursive: true });
  npm(['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--no-bin-links'], output);
  const report = JSON.parse(npm(['audit', '--omit=dev', '--json'], output));
  assert.equal(report.metadata.vulnerabilities.total, 0, 'production dependency audit failed');
  const node = join(bin, windows ? 'node.exe' : 'node');
  const version = run(node, [join(output, 'dist/cli.js'), '--version']).trim();
  assert(version.includes(manifest.version), 'unexpected CLI version');
  console.log('Virelo server', manifest.version, 'on', run(node, ['--version']).trim());
}
await mkdir(downloads, { recursive: true });
if (!process.argv.includes('--engine-only')) {
  // This staging tree is dedicated to generated dependencies. Never follow
  // an output junction to a different checkout.
  assert.equal(relative(await realpath(desktop), await realpath(build)), '.runtime');
  assert.equal(relative(build, bundle), 'bundle');
  await rm(bundle, { force: true, recursive: true });
}
for (const folder of [bin, mpv, licenses]) await mkdir(folder, { recursive: true });
if (windows) await prepareWindows();
else if (!process.argv.includes('--engine-only')) await prepareUnix();
if (!process.argv.includes('--engine-only')) {
  await stageServer();
  await copyFile(resolve(desktop, '../../LICENSE'), join(licenses, 'Virelo-AGPL-3.0.txt'));
  await copyFile(join(desktop, 'THIRD_PARTY.md'), join(licenses, 'THIRD_PARTY.md'));
  for (const [name, url] of [
    ['Node.txt', 'https://raw.githubusercontent.com/nodejs/node/v' + nodeVersion + '/LICENSE'],
    ['mpv-GPL.txt', 'https://raw.githubusercontent.com/mpv-player/mpv/v0.42.0/LICENSE.GPL'],
    ['mpv-LGPL.txt', 'https://raw.githubusercontent.com/mpv-player/mpv/v0.42.0/LICENSE.LGPL']
  ]) {
    const response = await fetch(url);
    if (!response.ok) throw Error('Missing notice ' + name);
    await writeFile(join(licenses, name), await response.text());
  }
  console.log('Runtime ready in', bundle);
}
