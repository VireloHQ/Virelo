import test from 'node:test';
import assert from 'node:assert/strict';
import { currentPosition, time } from '../web/src/model.ts';
import { queueDestination } from '../../../packages/core/src/utils/playback-repeat.ts';
import { previousVideoAction } from '../../../packages/core/src/utils/playback-previous.ts';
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
