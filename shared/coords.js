/**
 * Board coordinates.
 *
 * A cell is stored as one integer index; its written form is level letter, file
 * letter and rank number, e.g. "Ac2". The axes are x = file, y = rank and
 * z = level, all zero-based and counted from White's front, left, bottom corner.
 */

const CODE_UPPER_A = 65;
const CODE_LOWER_A = 97;

export const levelName = (z) => String.fromCharCode(CODE_UPPER_A + z);
export const fileName = (x) => String.fromCharCode(CODE_LOWER_A + x);
export const rankName = (y) => String(y + 1);

export function toIndex(board, x, y, z) {
  return (z * board.ranks + y) * board.files + x;
}

export function toPoint(board, index) {
  const x = index % board.files;
  const row = (index - x) / board.files;
  const y = row % board.ranks;
  return { x, y, z: (row - y) / board.ranks };
}

export function contains(board, x, y, z) {
  return x >= 0 && y >= 0 && z >= 0 && x < board.files && y < board.ranks && z < board.levels;
}

export function cellName(board, index) {
  const { x, y, z } = toPoint(board, index);
  return levelName(z) + fileName(x) + rankName(y);
}

/** Returns the index of a cell such as "Ac2", or -1 if it is not on the board. */
export function parseCell(board, name) {
  const match = /^([A-Z])([a-z])([1-9]\d?)$/.exec(name);
  if (!match) return -1;
  const z = match[1].charCodeAt(0) - CODE_UPPER_A;
  const x = match[2].charCodeAt(0) - CODE_LOWER_A;
  const y = Number(match[3]) - 1;
  return contains(board, x, y, z) ? toIndex(board, x, y, z) : -1;
}
