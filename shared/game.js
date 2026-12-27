/**
 * Game timelines: replaying a list of recorded moves into positions, notation
 * and an outcome. The server uses this to validate moves and the client to show
 * and step through a game.
 *
 * Recorded moves are strings such as "Ac2-Ac3" or "Ed5-Ee5=Q". A timeline is
 * { entries, outcome }; entries[0] is the starting position and entries[n] the
 * position after move n.
 */
import { cellName, parseCell } from './coords.js';
import {
  applyMove,
  checkedCells,
  hasLegalMove,
  initialPosition,
  isDeadMaterial,
  legalMovesFrom,
  positionKey,
} from './engine.js';
import { colorOf, opposite } from './variant.js';

export class IllegalMoveError extends Error {
  constructor(message) {
    super(message);
    this.name = 'IllegalMoveError';
  }
}

/** Stands between the piece letter and the starting cell in notation, as in "N Ab1-Bb3". */
export const THIN_SPACE = '\u2009';

export const winFor = (color) => (color === 'white' ? '1-0' : '0-1');
export const DRAW = '1/2-1/2';

export function encodeMove(variant, move) {
  const { board } = variant;
  const promotion = move.promotion ? `=${move.promotion}` : '';
  return `${cellName(board, move.from)}-${cellName(board, move.to)}${promotion}`;
}

function findMove(variant, position, text) {
  const match = /^([A-Z][a-z]\d+)-([A-Z][a-z]\d+)(?:=([A-Z]))?$/.exec(text);
  if (!match) throw new IllegalMoveError(`"${text}" is not a valid move.`);
  const from = parseCell(variant.board, match[1]);
  const to = parseCell(variant.board, match[2]);
  const piece = position.cells[from];
  if (!piece || colorOf(piece) !== position.turn) {
    throw new IllegalMoveError(`There is no ${position.turn} piece to move on ${match[1]}.`);
  }
  const candidates = legalMovesFrom(variant, position, from).filter((move) => move.to === to);
  const move = candidates.find((candidate) => candidate.promotion === (match[3] ?? null));
  if (move) return move;
  throw new IllegalMoveError(
    candidates.length > 0 ? 'Choose a piece to promote to.' : `${text} is not a legal move.`,
  );
}

function describePosition(variant, position) {
  const checked = checkedCells(variant, position, position.turn);
  let outcome = null;
  if (!hasLegalMove(variant, position)) {
    outcome = checked.length > 0
      ? { result: winFor(opposite(position.turn)), reason: 'checkmate' }
      : { result: DRAW, reason: 'stalemate' };
  } else if (isDeadMaterial(variant, position)) {
    outcome = { result: DRAW, reason: 'dead-position' };
  }
  return { position, checked, outcome };
}

export function createTimeline(variant, moves = []) {
  const start = describePosition(variant, initialPosition(variant));
  let timeline = {
    entries: [{ ...start, move: null, notation: '', repetitions: 1, key: positionKey(start.position) }],
    outcome: start.outcome,
  };
  for (const text of moves) timeline = extendTimeline(variant, timeline, text);
  return timeline;
}

/** Returns a new timeline with one more move, or throws IllegalMoveError. */
export function extendTimeline(variant, timeline, text) {
  if (timeline.outcome) throw new IllegalMoveError('The game is already over.');
  const previous = timeline.entries.at(-1);
  const move = findMove(variant, previous.position, text);
  const next = describePosition(variant, applyMove(previous.position, move));
  const key = positionKey(next.position);
  const entry = {
    ...next,
    move,
    notation: formatMove(variant, move, next),
    key,
    repetitions: 1 + timeline.entries.filter((earlier) => earlier.key === key).length,
  };
  return { entries: [...timeline.entries, entry], outcome: next.outcome };
}

function formatMove(variant, move, { checked, outcome }) {
  const { board, pieces } = variant;
  const letter = move.piece.toUpperCase();
  const prefix = pieces[letter].promotion ? '' : letter + THIN_SPACE;
  const suffix = outcome?.reason === 'checkmate' ? '#' : checked.length > 0 ? '+' : '';
  return (
    prefix +
    cellName(board, move.from) +
    (move.captured ? 'x' : '-') +
    cellName(board, move.to) +
    (move.promotion ? `=${move.promotion}` : '') +
    suffix
  );
}

export const canClaimRepetition = (variant, timeline) =>
  !timeline.outcome && timeline.entries.at(-1).repetitions >= variant.repetitionClaim;
