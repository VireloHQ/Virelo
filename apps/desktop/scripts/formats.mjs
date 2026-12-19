import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { join, basename, extname } from 'node:path';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const matrix = [
  ['h264.mp4', 'libx264', '-preset', 'ultrafast'],
  ['hevc.mkv', 'libx265', '-preset', 'ultrafast', '-x265-params', 'log-level=error:pools=2'],
  ['vp9.webm', 'libvpx-vp9', '-speed', '8', '-deadline', 'realtime'],
  ['av1.mkv', 'libaom-av1', '-cpu-used', '8', '-usage', 'realtime'],
  ['mpeg4.avi', 'mpeg4'],
  ['prores.mov', 'prores_ks', '-pix_fmt', 'yuv422p10le'],
  ['mpeg2.ts', 'mpeg2video'],
  ['wmv2.wmv', 'wmv2'],
  ['sorenson.flv', 'flv'],
  ['4K-60-av.mp4', 'libx264', '-preset', 'ultrafast', '-crf', '24']
];

export async function formats(page, desktop, exe, env) {
  const root = join(desktop, '.audit', 'formats');
  await mkdir(root, { recursive: true });
  const inputs = [];
  for (const [file, encoder, ...flags] of matrix) {
    const path = join(root, file),
      large = file.startsWith('4K');
    if (!existsSync(path)) {
      execFileSync(
        'ffmpeg',
        [
          '-loglevel',
          'error',
          '-nostdin',
          '-f',
          'lavfi',
          '-i',
          large ? 'testsrc2=s=3840x2160:r=60' : 'testsrc2=s=320x180:r=24',
          // Include a real audio clock for the high-rate clip. The debug
          // player sends it to a null sink, including on GPU-less runners.
          ...(large ? ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-c:a', 'aac'] : ['-an']),
          '-t',
          large ? '6' : '5',
          '-c:v',
          encoder,
          ...flags,
          '-threads',
          '4',
          path
        ],
        { windowsHide: true, timeout: 180000 }
      );
    }
    inputs.push(path);
  }
  const result = [];
  const loadStart = performance.now();
  const reopen = spawn(exe, inputs, { cwd: root, windowsHide: true, env, stdio: 'ignore' });
  const ended = once(reopen, 'exit');
  for (const [index, path] of inputs.entries()) {
    const title = basename(path, extname(path));
    const start = index ? performance.now() : loadStart;
    if (index) await page.keyboard.press('n');
    await page.waitForFunction(
      expected => {
        const header = document.querySelector('.theater .screen>header strong');
        return (
          document.querySelector('.theater[data-player-ready=true]') &&
          header?.textContent === expected &&
          Number(document.querySelector('.player-seek')?.value) > 0.05
        );
      },
      title,
      { timeout: 18000 }
    );
    // Leave the info panel open between clips so an output resize does not
    // interrupt frame timing on a slow software renderer.
    if (!index) await page.keyboard.press('i');
    const info = page.locator('.player-panel dl dd');
    await page.waitForFunction(() => !!document.querySelectorAll('.player-panel dl dd')[2]?.textContent);
    const elapsedMs = Math.round(performance.now() - start);
    const format = await info.nth(0).textContent(),
      codec = await info.nth(2).textContent();
    const hwdec = await info.nth(6).textContent();
    if (title.startsWith('4K')) {
      // Track output reconfiguration separately from uninterrupted playback.
      // These are observations for the current GPU, not a portable threshold.
      assert.match(await info.nth(3).textContent(), /3840 × 2160/);
      assert.match(await info.nth(4).textContent(), /60\.00 fps/);
      const waitForPosition = seconds => page.waitForFunction(
        target => Number(document.querySelector('.player-seek')?.value) >= target, seconds,
        {timeout: hwdec === 'no' ? 120000 : 18000}
      );
      await waitForPosition(1);
      const atOneSecond = Number(await info.nth(7).textContent());
      await waitForPosition(5);
      const atFiveSeconds = Number(await info.nth(7).textContent());
      console.log('4K60 frames dropped', { atOneSecond, nextFourSeconds: atFiveSeconds - atOneSecond });
    }
    const dropped = Number(await info.nth(7).textContent());
    const nativeMs = Number(await page.locator('.theater').getAttribute('data-latency'));
    assert(codec && format, 'native codec and format reported');
    console.log('Decoded', JSON.stringify({ title, format, codec, hwdec, dropped, nativeMs, elapsedMs }));
    result.push(nativeMs);
  }
  await page.keyboard.press('Escape');
  assert.equal((await ended)[0], 0, 'file associations route to the running instance');
  result.sort((a, b) => a - b);
  console.log(
    'PASS',
    result.length,
    'native formats. Median decoder readiness in ms',
    (result[Math.floor(result.length / 2)] + result[Math.floor((result.length - 1) / 2)]) / 2
  );
  await page.keyboard.press('Escape');
}
