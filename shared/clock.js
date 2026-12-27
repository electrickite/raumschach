/**
 * Time controls.
 *
 * A time control is either { initial, increment } (a bank of seconds per player)
 * or { perMove } (seconds for each move). Neither player's clock runs until both
 * have made their first move, so nobody loses time while waiting for a friend.
 */
import { opposite } from './variant.js';

const UNTIMED_MOVES = 2;

/**
 * Remaining milliseconds for each player at time `now`, or null for an untimed game.
 * `moveTimes` holds the timestamp of every move so far.
 */
export function remainingTime(timeControl, moveTimes, now) {
  if (!timeControl) return null;
  const { initial, increment = 0, perMove } = timeControl;
  const full = (perMove ?? initial) * 1000;
  const remaining = { white: full, black: full };
  const count = moveTimes.length;
  const turn = count % 2 === 0 ? 'white' : 'black';

  if (perMove === undefined) {
    for (let ply = UNTIMED_MOVES; ply < count; ply++) {
      const color = ply % 2 === 0 ? 'white' : 'black';
      remaining[color] += increment * 1000 - (moveTimes[ply] - moveTimes[ply - 1]);
    }
  }
  if (count >= UNTIMED_MOVES) remaining[turn] -= now - moveTimes[count - 1];
  return remaining;
}

/** When the player to move runs out of time, as a timestamp, or null if no clock is running. */
export function deadline(timeControl, moveTimes) {
  if (!timeControl || moveTimes.length < UNTIMED_MOVES) return null;
  const last = moveTimes.at(-1);
  const turn = moveTimes.length % 2 === 0 ? 'white' : 'black';
  return last + remainingTime(timeControl, moveTimes, last)[turn];
}

export const timeoutWinner = (moveTimes) => opposite(moveTimes.length % 2 === 0 ? 'white' : 'black');
