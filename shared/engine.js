/**
 * Rules engine: move generation, check detection and move application.
 *
 * A position is { cells, turn }. `cells` holds one entry per board index: null or
 * a piece letter, upper case for White and lower case for Black. Positions are
 * never modified; applyMove() returns a new one.
 *
 * A move is { from, to, piece, captured, promotion }, with a separate move for
 * each piece that a promotion could produce.
 */
import { contains, toIndex, toPoint } from './coords.js';
import { COLORS, colorOf, materialKey, opposite } from './variant.js';

export function initialPosition(variant) {
  return { cells: [...variant.setup], turn: 'white' };
}

export const pieceType = (variant, piece) => variant.pieces[piece.toUpperCase()];

/**
 * Calls visit(target) for each cell the piece on `from` can reach, ignoring
 * whether the move would expose its own king. Stops early if visit returns true.
 */
function scan(variant, cells, from, visit, capturesOnly = false) {
  const { board } = variant;
  const piece = cells[from];
  const color = colorOf(piece);
  const start = toPoint(board, from);

  for (const rule of pieceType(variant, piece).moves) {
    if (capturesOnly && !rule.canCapture) continue;
    if (rule.from && !rule.from[color].has(from)) continue;
    for (const [dx, dy, dz] of rule.vectors[color]) {
      let { x, y, z } = start;
      for (let step = 0; step < rule.range; step++) {
        x += dx;
        y += dy;
        z += dz;
        if (!contains(board, x, y, z)) break;
        const target = toIndex(board, x, y, z);
        const occupant = cells[target];
        if (occupant === null) {
          if (rule.canMove && !capturesOnly && visit(target)) return true;
          continue;
        }
        if (rule.canCapture && colorOf(occupant) !== color && visit(target)) return true;
        break;
      }
    }
  }
  return false;
}

function royalCells(variant, cells, color) {
  const result = [];
  cells.forEach((piece, index) => {
    if (piece && colorOf(piece) === color && pieceType(variant, piece).royal) result.push(index);
  });
  return result;
}

/** Royal cells of `color` that are under attack; empty when it is not in check. */
export function checkedCells(variant, position, color) {
  const { cells } = position;
  const royals = royalCells(variant, cells, color);
  const attacked = new Set();
  for (let index = 0; index < cells.length; index++) {
    if (!cells[index] || colorOf(cells[index]) === color) continue;
    scan(variant, cells, index, (target) => {
      if (royals.includes(target)) attacked.add(target);
      return attacked.size === royals.length;
    }, true);
    if (attacked.size === royals.length) break;
  }
  return [...attacked];
}

export const isInCheck = (variant, position, color) => checkedCells(variant, position, color).length > 0;

export function applyMove(position, move) {
  const cells = [...position.cells];
  const color = colorOf(move.piece);
  cells[move.from] = null;
  cells[move.to] = !move.promotion
    ? move.piece
    : color === 'white' ? move.promotion : move.promotion.toLowerCase();
  return { cells, turn: opposite(color) };
}

/**
 * Legal moves of the piece on `from`. The piece's own colour is treated as the
 * side to move, so this also previews the moves of the player who is waiting.
 */
export function legalMovesFrom(variant, position, from) {
  const piece = position.cells[from];
  if (!piece) return [];
  const color = colorOf(piece);
  const { promotion } = pieceType(variant, piece);
  const targets = new Set();
  scan(variant, position.cells, from, (target) => {
    targets.add(target);
  });

  const moves = [];
  for (const to of targets) {
    const move = { from, to, piece, captured: position.cells[to], promotion: null };
    if (isInCheck(variant, applyMove(position, move), color)) continue;
    if (promotion?.zone[color].has(to)) {
      for (const letter of promotion.to) moves.push({ ...move, promotion: letter });
    } else {
      moves.push(move);
    }
  }
  return moves;
}

export function legalMoves(variant, position) {
  return position.cells.flatMap((piece, index) =>
    piece && colorOf(piece) === position.turn ? legalMovesFrom(variant, position, index) : [],
  );
}

export function hasLegalMove(variant, position) {
  return position.cells.some(
    (piece, index) =>
      piece && colorOf(piece) === position.turn && legalMovesFrom(variant, position, index).length > 0,
  );
}

/** True when the variant lists the remaining pieces as unable to give checkmate. */
export function isDeadMaterial(variant, position) {
  const pieces = position.cells.filter((piece) => piece && !pieceType(variant, piece).royal);
  const singleRoyals = COLORS.every((color) => royalCells(variant, position.cells, color).length === 1);
  return singleRoyals && variant.deadMaterial.has(materialKey(pieces));
}

export const positionKey = (position) =>
  position.turn[0] + position.cells.map((piece) => piece ?? '.').join('');
