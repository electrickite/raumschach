/**
 * Shared test helpers: the standard variant, position building from
 * "Kc1"-style placements, and target listing.
 */
import fs from 'node:fs';
import { cellName, parseCell } from '../shared/coords.js';
import { legalMovesFrom } from '../shared/engine.js';
import { compileVariant } from '../shared/variant.js';

export const standardDefinition = JSON.parse(
  fs.readFileSync(new URL('../config/default/variants/standard.json', import.meta.url), 'utf8'),
);
export const standard = compileVariant(standardDefinition);

/** place('white', 'K@Aa1', 'q@Ee5') builds a position with White to move. */
export function place(turn, ...pieces) {
  const cells = new Array(standard.board.size).fill(null);
  for (const text of pieces) {
    const [piece, cell] = text.split('@');
    cells[parseCell(standard.board, cell)] = piece;
  }
  return { cells, turn };
}

export function targets(position, cell) {
  const moves = legalMovesFrom(standard, position, parseCell(standard.board, cell));
  return [...new Set(moves.map((move) => cellName(standard.board, move.to)))].sort();
}

export const sorted = (text) => text.trim().split(/[\s,]+/).sort();

/** A short game that White wins by checkmate. */
export const MATE_IN_SEVEN_PLIES = [
  'Ae2-Ae3', 'Db5-Bd3', 'Ba1-Ea4', 'Dc5-Cb5', 'Bb1-Ca2', 'De5-Ab2', 'Bc1-Ec4',
];
