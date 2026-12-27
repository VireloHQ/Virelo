import test from 'node:test';
import assert from 'node:assert/strict';
import { currentPosition, resumeQueueItem, time } from '../web/src/model.ts';
import { tvVolume } from '../web/src/tv-volume.ts';
import { queueDestination } from '../../../packages/core/src/utils/playback-repeat.ts';
import { previousVideoAction } from '../../../packages/core/src/utils/playback-previous.ts';
test('Live TV accepts only bounded volume and mute from the other origin', () => {
  assert.deepEqual(tvVolume({ volume: 0.01, muted: false, extra: 1 }), { volume: 0.01, muted: false });
  for (const value of [null, {}, {volume: 1}, {volume: NaN, muted: true}, {volume: -1, muted: true},
    {volume: 2, muted: true}, {volume: 0.5, muted: 'false'}]) assert.equal(tvVolume(value), undefined);
});

test('queue changes use the latest local preference or the server override', t => {
  let saved;
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => key === 'virelo.desktop.resume-queue' ? saved : null
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  assert.equal(resumeQueueItem(), false);
  saved = 'yes';
  assert.equal(resumeQueueItem(), true);
  assert.equal(resumeQueueItem(false), false);
  saved = 'no';
  assert.equal(resumeQueueItem(), false);
  assert.equal(resumeQueueItem(true), true);
});

test('desktop follows the Virelo resume, repeat and previous-track rules', () => {
  assert.equal(currentPosition({ duration: 100, position: 91 }), 91);
  assert.equal(currentPosition({ duration: 100, position: 92 }), 0);
  assert.equal(previousVideoAction(4, true), 'restart');
  assert.equal(previousVideoAction(1, true), 'previous');
  assert.equal(queueDestination(1, 2, 1, 'queue', true), 0);
  assert.equal(queueDestination(1, 2, 1, 'off', true), null);
  assert.equal(queueDestination(0, 2, 1, 'one', true), null);
  assert.equal(time(3812.45), '1:03:32');
});
