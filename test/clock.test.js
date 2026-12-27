/** Tests for time control arithmetic. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deadline, remainingTime, timeoutWinner } from '../shared/clock.js';

test('clocks wait until both players have moved', () => {
  const control = { initial: 60, increment: 5 };
  assert.deepEqual(remainingTime(control, [1000], 500000), { white: 60000, black: 60000 });
  assert.equal(deadline(control, [1000]), null);
});

test('thinking time is deducted and the increment added', () => {
  const control = { initial: 60, increment: 5 };
  const times = [0, 1000, 11000];
  assert.deepEqual(remainingTime(control, times, 14000), { white: 55000, black: 57000 });
  assert.equal(deadline(control, times), 11000 + 60000);
  assert.equal(timeoutWinner(times), 'white');
});

test('per-move limits reset every move', () => {
  const control = { perMove: 100 };
  assert.deepEqual(remainingTime(control, [0, 50000, 90000], 100000), { white: 100000, black: 90000 });
  assert.equal(remainingTime(null, [], 0), null);
});
