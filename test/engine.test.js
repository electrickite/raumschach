/** Tests for move generation, check, mate and draws, using the examples in the rules. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cellName, parseCell } from '../shared/coords.js';
import { hasLegalMove, isDeadMaterial, isInCheck, legalMoves, legalMovesFrom } from '../shared/engine.js';
import { canClaimRepetition, createTimeline, encodeMove, extendTimeline } from '../shared/game.js';
import { MATE_IN_SEVEN_PLIES, place, sorted, standard, targets } from './helpers.js';

// Kings are placed where they neither block nor are attacked by the piece under test.
test('unicorn on Cc3 matches the rules example', () => {
  assert.deepEqual(
    targets(place('white', 'U@Cc3', 'K@Ab1', 'k@Eb4'), 'Cc3'),
    sorted('Dd4 Ee5 Bb2 Aa1 Db2 Ea1 Bd4 Ae5 Ee1 Dd2 Bb4 Aa5 Ea5 Db4 Bd2 Ae1'),
  );
});

test('bishop on Dc4 matches the rules example', () => {
  assert.deepEqual(
    targets(place('white', 'B@Dc4', 'K@Aa1', 'k@Ae1'), 'Dc4'),
    sorted('Da2 Db3 Dd5 De2 Dd3 Db5 Eb4 Ed4 Cb4 Cd4 Ba4 Be4 Ec3 Ec5 Cc3 Cc5 Bc2 Ac1'),
  );
});

test('rook on Cc3 moves along file, rank and column', () => {
  assert.deepEqual(
    targets(place('white', 'R@Cc3', 'K@Aa1', 'k@Ae1'), 'Cc3'),
    sorted('Cc1 Cc2 Cc4 Cc5 Ca3 Cb3 Cd3 Ce3 Ac3 Bc3 Dc3 Ec3'),
  );
});

test('knight controls 24 cells from the centre and leaps over pieces', () => {
  assert.equal(targets(place('white', 'N@Cc3', 'K@Aa1', 'k@Ae1'), 'Cc3').length, 24);
  const start = createTimeline(standard).entries[0].position;
  assert.deepEqual(targets(start, 'Ab1'), sorted('Aa3 Ac3 Bb3 Ca1 Cb2 Cc1'));
});

test('queen on Cc3 combines rook, bishop and unicorn', () => {
  assert.equal(targets(place('white', 'Q@Cc3', 'K@Ab1', 'k@Eb4'), 'Cc3').length, 12 + 24 + 16);
});

test('king in the centre has 26 moves', () => {
  assert.equal(targets(place('white', 'K@Cc3', 'k@Aa1'), 'Cc3').length, 26 - 1);
});

test('pawn moves and captures match the rules example', () => {
  const kings = ['K@Aa1', 'k@Ee1'];
  assert.deepEqual(targets(place('white', 'P@Ac2', ...kings), 'Ac2'), sorted('Ac3 Bc2'));
  const enemies = ['Ab3', 'Ad3', 'Bb2', 'Bd2', 'Bc3'];
  assert.deepEqual(
    targets(place('white', 'P@Ac2', ...enemies.map((cell) => `p@${cell}`), 'K@Ae5', 'k@Ee1'), 'Ac2'),
    sorted('Ac3 Bc2 Ab3 Ad3 Bb2 Bd2 Bc3'),
  );
});

test('pawns cannot capture straight ahead, and black pawns move down and back', () => {
  assert.deepEqual(targets(place('white', 'P@Ac2', 'p@Ac3', 'n@Bc2', 'K@Aa1', 'k@Ee1'), 'Ac2'), []);
  assert.deepEqual(targets(place('black', 'p@Dc4', 'K@Aa1', 'k@Ee1'), 'Dc4'), sorted('Dc3 Cc4'));
});

test('promotion happens only on the enemy king\'s starting rank', () => {
  const promote = (cell) =>
    legalMovesFrom(standard, place('white', `P@${cell}`, 'K@Aa1', 'k@Ae1'), parseCell(standard.board, cell));
  assert.deepEqual(promote('Ec4').map((move) => move.promotion), ['Q', 'R', 'B', 'N', 'U']);
  assert.deepEqual(promote('Dc5').map((move) => move.promotion), ['Q', 'R', 'B', 'N', 'U']);
  assert.deepEqual(promote('Cc5').map((move) => move.promotion), [null]);
});

test('a pinned piece may not expose its king', () => {
  const position = place('white', 'K@Aa1', 'R@Aa2', 'r@Aa5', 'k@Ee5');
  assert.deepEqual(targets(position, 'Aa2'), sorted('Aa3 Aa4 Aa5'));
});

test('check must be answered', () => {
  const position = place('white', 'K@Aa1', 'B@Ac2', 'r@Aa5', 'k@Ee5');
  assert.ok(isInCheck(standard, position, 'white'));
  assert.deepEqual(targets(position, 'Ac2'), sorted('Aa4'));
});

test('checkmate and stalemate are told apart', () => {
  const mate = place('black', 'k@Aa1', 'Q@Ab2', 'K@Bc2');
  assert.ok(isInCheck(standard, mate, 'black'));
  assert.ok(!hasLegalMove(standard, mate));

  const stalemate = place('black', 'k@Aa1', 'K@Ce4', 'Q@Eb1', 'Q@Ba3');
  assert.ok(!isInCheck(standard, stalemate, 'black'));
  assert.ok(!hasLegalMove(standard, stalemate));
});

test('a full game ends in checkmate', () => {
  const timeline = createTimeline(standard, MATE_IN_SEVEN_PLIES);
  assert.deepEqual(timeline.outcome, { result: '1-0', reason: 'checkmate' });
  assert.match(timeline.entries.at(-1).notation, /#$/);
  assert.equal(timeline.entries[2].notation, 'U\u2009Db5-Bd3');
  assert.throws(() => extendTimeline(standard, timeline, 'Ec5-Ec4'), /already over/);
});

test('starting position is symmetrical and legal', () => {
  const start = createTimeline(standard);
  const count = (turn) => legalMoves(standard, { ...start.entries[0].position, turn }).length;
  assert.equal(count('white'), count('black'));
  assert.equal(start.outcome, null);
  assert.equal(start.entries[0].position.cells.filter(Boolean).length, 40);
});

test('dead material is recognised for either colour', () => {
  assert.ok(isDeadMaterial(standard, place('white', 'K@Aa1', 'k@Ee5')));
  assert.ok(isDeadMaterial(standard, place('white', 'K@Aa1', 'k@Ee5', 'n@Cc3')));
  assert.ok(!isDeadMaterial(standard, place('white', 'K@Aa1', 'k@Ee5', 'P@Cc3')));
  assert.ok(!isDeadMaterial(standard, place('white', 'K@Aa1', 'k@Ee5', 'Q@Cc3')));
});

test('threefold repetition can be claimed', () => {
  const cycle = ['Ab1-Ac3', 'Eb5-Ec3', 'Ac3-Ab1', 'Ec3-Eb5'];
  const once = createTimeline(standard, cycle);
  assert.ok(!canClaimRepetition(standard, once));
  assert.ok(canClaimRepetition(standard, createTimeline(standard, [...cycle, ...cycle])));
});

test('illegal, out-of-turn and malformed moves are rejected', () => {
  const start = createTimeline(standard);
  for (const text of ['Ac2-Ac4', 'Ec4-Ec3', 'Ac2-Ac3=Q', 'nonsense', 'Zc2-Ac3']) {
    assert.throws(() => extendTimeline(standard, start, text), { name: 'IllegalMoveError' });
  }
});

test('random games replay to the same position', () => {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let game = 0; game < 5; game++) {
    let timeline = createTimeline(standard);
    const moves = [];
    while (!timeline.outcome && moves.length < 60) {
      const options = legalMoves(standard, timeline.entries.at(-1).position);
      const text = encodeMove(standard, options[Math.floor(random() * options.length)]);
      moves.push(text);
      timeline = extendTimeline(standard, timeline, text);
    }
    const replayed = createTimeline(standard, moves);
    assert.equal(replayed.entries.at(-1).key, timeline.entries.at(-1).key);
    assert.deepEqual(replayed.outcome, timeline.outcome);
  }
});

test('cell names round trip', () => {
  for (let index = 0; index < standard.board.size; index++) {
    assert.equal(parseCell(standard.board, cellName(standard.board, index)), index);
  }
});
