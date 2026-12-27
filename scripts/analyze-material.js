/**
 * Finds material that can never produce checkmate in a variant, for use in its
 * rules.deadMaterial list. It searches every placement of both kings plus one or
 * two other pieces and prints the combinations for which no checkmate exists.
 *
 * Usage: node scripts/analyze-material.js [path/to/variant.json]
 */
import fs from 'node:fs';
import { contains, toIndex, toPoint } from '../shared/coords.js';
import { hasLegalMove, isInCheck } from '../shared/engine.js';
import { compileVariant } from '../shared/variant.js';

const path = process.argv[2] ?? new URL('../config/default/variants/standard.json', import.meta.url);
const variant = compileVariant(JSON.parse(fs.readFileSync(path, 'utf8')));
const { board, pieces } = variant;
const royal = Object.values(pieces).find((piece) => piece.royal);
// Promotable pieces are skipped: they can turn into something stronger.
const others = Object.values(pieces).filter((piece) => !piece.royal && !piece.promotion);

/** Cells a white piece on `from` attacks on an empty board, an upper bound for any position. */
function reach(piece, from) {
  const cells = new Set();
  const start = toPoint(board, from);
  for (const rule of piece.moves.filter((candidate) => candidate.canCapture)) {
    for (const [dx, dy, dz] of rule.vectors.white) {
      let { x, y, z } = start;
      for (let step = 0; step < rule.range; step++) {
        x += dx;
        y += dy;
        z += dz;
        if (!contains(board, x, y, z)) break;
        cells.add(toIndex(board, x, y, z));
      }
    }
  }
  return cells;
}

const all = [...Array(board.size).keys()];
const reaches = Object.fromEntries(
  [royal, ...others].map((piece) => [piece.letter, all.map((from) => reach(piece, from))]),
);

/** Masks, per attacker cell, of which cells in the black king's zone are attacked. */
function zoneMasks(letter, zone) {
  return Int32Array.from(all, (from) =>
    zone.reduce((mask, cell, bit) => (reaches[letter][from].has(cell) ? mask | (1 << bit) : mask), 0),
  );
}

function isMate(placement) {
  const cells = new Array(board.size).fill(null);
  for (const [cell, letter] of placement) {
    if (cells[cell]) return false;
    cells[cell] = letter;
  }
  const position = { cells, turn: 'black' };
  return (
    !isInCheck(variant, position, 'white') &&
    isInCheck(variant, position, 'black') &&
    !hasLegalMove(variant, position)
  );
}

/** Can White, with `attackers`, mate a black king that may be hemmed in by `blocker`? */
function mateExists(attackers, blocker = null) {
  for (const king of all) {
    const zone = [king, ...reaches[royal.letter][king]];
    const full = 2 ** zone.length - 1;
    const kingMasks = zoneMasks(royal.letter, zone);
    const first = zoneMasks(attackers[0], zone);
    const second = attackers[1]
      ? zoneMasks(attackers[1], zone)
      : blocker
        ? Int32Array.from(all, (cell) => (zone.includes(cell) ? 1 << zone.indexOf(cell) : 0))
        : Int32Array.of(0);
    for (const whiteKing of all) {
      if (kingMasks[whiteKing] & 1 || whiteKing === king) continue;
      for (const a of all) {
        const partial = kingMasks[whiteKing] | first[a];
        for (let b = 0; b < second.length; b++) {
          if ((partial | second[b]) !== full) continue;
          const placement = [
            [king, royal.letter.toLowerCase()],
            [whiteKing, royal.letter],
            [a, attackers[0]],
          ];
          if (attackers[1]) placement.push([b, attackers[1]]);
          if (blocker) placement.push([b, blocker.toLowerCase()]);
          if (isMate(placement)) return true;
        }
      }
    }
  }
  return false;
}

const letters = others.map((piece) => piece.letter);
const weak = letters.filter((letter) => !mateExists([letter]));
const dead = [...weak];
weak.forEach((a, i) => {
  for (const b of weak.slice(i)) {
    if (!mateExists([a, b])) dead.push(a + b);
    if (!mateExists([a], b) && !mateExists([b], a)) dead.push(a + b.toLowerCase());
  }
});
console.log(JSON.stringify(dead));
