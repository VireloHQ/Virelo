import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const workflow = (await readFile(new URL('../../../.github/workflows/ci.yml', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
const jobs = new Map(workflow.split(/^jobs:\n/m)[1].split(/^  (?=[\w-]+:)/m).filter(Boolean)
  .map(section => [section.slice(0, section.indexOf(':')), section]));
const suites = {
  'media-regressions': ['media-package-accounts', 'media-playback', 'media-library'],
  'web-regressions': ['web-playback', 'web-library', 'web-compatibility'],
};
const shards = Object.values(suites).flat();

function job(name) {
  const section = jobs.get(name);
  assert.ok(section, `Missing ${name} job`);
  return section;
}

function rawSteps(section) {
  return section.split(/^      - /m).slice(1);
}

// Resolve aliases in step lists so each shard is tested with its actual setup.
const anchors = new Map([...jobs.values()].flatMap(rawSteps).flatMap(step => {
  const definition = step.match(/^&([\w-]+)\n([\s\S]*)$/);
  return definition ? [[definition[1], definition[2]]] : [];
}));

function steps(name) {
  return rawSteps(job(name)).map(step => {
    const alias = step.match(/^\*([\w-]+)\s*$/);
    if (!alias) return step.replace(/^&[\w-]+\n/, '');
    const definition = anchors.get(alias[1]);
    assert.ok(definition, `${name}: missing step anchor ${alias[1]}`);
    return definition;
  });
}

function ffmpegStep(name) {
  const installs = steps(name).filter(step => /^(?: {8})?name: Install FFmpeg$/m.test(step));
  assert.equal(installs.length, 1, `${name}: expected one FFmpeg installation`);
  return installs[0];
}

test('all regression shards use the same bounded FFmpeg setup and verify both tools', () => {
  const installs = shards.map(ffmpegStep);
  const [install] = installs;
  for (const step of installs) assert.equal(step, install);
  assert.match(install, /^        timeout-minutes: 8$/m);
  for (const command of ['update', 'install']) {
    const line = install.split('\n').find(line => line.includes('apt-get ' + command));
    // Match hosted x64 runner bounds so a stalled URI yields to the next mirror promptly.
    assert.ok(line?.includes('Acquire::Retries=1') && line.includes('Acquire::http::Timeout=15') && line.includes('Acquire::https::Timeout=15'));
  }
  assert.match(install, /ffmpeg -version/);
  assert.match(install, /ffprobe -version/);
});

test('CI prioritizes the existing official archive without removing fallbacks or signature checks', () => {
  const mirror = "sudo sed -i 's#^https://archive\\.ubuntu\\.com/ubuntu/.*#https://archive.ubuntu.com/ubuntu/\\tpriority:0#' /etc/apt/apt-mirrors.txt";
  for (const name of shards) {
    assert.ok(ffmpegStep(name).includes(mirror), `${name}: official archive priority`);
  }
  assert.doesNotMatch(workflow, /(?:sources\.list|ubuntu\.sources|allow-unauthenticated|trusted=yes|mirrors\.kernel\.org)/);
});

test('all regression shards install Chromium and retain the full timeout for setup and audits', () => {
  for (const name of shards) {
    assert.match(job(name), /^    timeout-minutes: 20$/m);
    const installs = steps(name).filter(step => /^(?: {8})?run: npx playwright install --with-deps chromium$/m.test(step));
    assert.equal(installs.length, 1, `${name}: expected one Chromium installation`);
  }
});

test('both regression gates fail if any shard is unsuccessful', () => {
  for (const [name, required] of Object.entries(suites)) {
    const section = job(name);
    const dependencies = section.match(/^    needs: \[([^\n]+)\]$/m)?.[1].split(/,\s*/);
    assert.deepEqual(dependencies, required, `${name}: all shards must be dependencies`);
    assert.match(section, /^    if: \$\{\{ always\(\) \}\}$/m);
    assert.doesNotMatch(section, /^\s+continue-on-error:/m);
    const checks = steps(name);
    assert.equal(checks.length, 1, name);
    assert.ok(checks[0].includes("SHARD_RESULTS: ${{ join(needs.*.result, ' ') }}"), name);
    assert.ok(checks[0].includes(`run: test "$SHARD_RESULTS" = 'success success success'`), name);
  }
});
