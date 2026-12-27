/**
 * Cell colouring shared by both boards. "two" alternates light and dark cells in
 * all three dimensions, which a bishop never leaves; "four" marks the four groups
 * of cells that a unicorn never leaves.
 */
import { toPoint } from '../../shared/coords.js';

export function cellShade(board, index, coloring) {
  const { x, y, z } = toPoint(board, index);
  if (coloring === 'four') return ['a', 'b', 'c', 'd'][((x + z) % 2) * 2 + ((y + z) % 2)];
  return (x + y + z) % 2 === 0 ? 'dark' : 'light';
}
