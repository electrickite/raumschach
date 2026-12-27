/**
 * Piece geometry shared by the asset build scripts.
 * Exports PIECES and pieceTriangles(name): the reference STL turned to a readable
 * angle and scaled so one board cell is one unit. The king gets a cross, the queen's
 * crown gets longer points and the pawn is made smaller, to tell them apart at a distance.
 */
import { fileURLToPath } from 'node:url';
import { readStl } from './stl.js';

export const PIECES = ['king', 'queen', 'rook', 'bishop', 'knight', 'unicorn', 'pawn'];

const STL_BASE_WIDTH = 17.4;
const BASE_WIDTH = 0.74;
const SCALE = BASE_WIDTH / STL_BASE_WIDTH;
// The knight and unicorn models point along +X; turning them shows their profile
// to a viewer in front of the board while still facing the opponent.
const TURN = { knight: Math.PI / 6, unicorn: Math.PI / 6 };
const RELATIVE_SIZE = { pawn: 0.85 };
// The queen's crown in model units: the points stand on a circle and lean outwards.
const CROWN = { points: 12, radius: 4.31, base: 21.6, width: 0.95, tip: 26.8, lean: 1.5, sides: 10 };

function box([x, y, z], [w, d, h]) {
  const corner = (i) => [x + (i & 1 ? w : -w) / 2, y + (i & 2 ? d : -d) / 2, z + (i & 4 ? h : 0)];
  const quads = [[0, 1, 5, 4], [1, 3, 7, 5], [3, 2, 6, 7], [2, 0, 4, 6], [4, 5, 7, 6], [2, 3, 1, 0]];
  return quads.flatMap(([a, b, c, d2]) => [a, b, c, a, c, d2].flatMap(corner));
}

/** Cones that cover the short points of the original crown. */
function crown({ points, radius, base, width, tip, lean, sides }) {
  const triangles = [];
  for (let i = 0; i < points; i++) {
    const around = (i / points) * 2 * Math.PI;
    const [out, across] = [[Math.cos(around), Math.sin(around)], [-Math.sin(around), Math.cos(around)]];
    const rim = (side) => {
      const turn = (side / sides) * 2 * Math.PI;
      const [a, b] = [radius + width * Math.cos(turn), width * Math.sin(turn)];
      return [out[0] * a + across[0] * b, out[1] * a + across[1] * b, base];
    };
    const top = [out[0] * (radius + lean), out[1] * (radius + lean), tip];
    for (let side = 0; side < sides; side++) triangles.push(...rim(side), ...rim(side + 1), ...top);
  }
  return triangles;
}

export function pieceTriangles(name) {
  const file = fileURLToPath(new URL(`../../reference/pieces/${name}.stl`, import.meta.url));
  let positions = [...readStl(file)];
  if (name === 'king') {
    positions = positions.concat(box([0, 0, 25.2], [1.9, 1.9, 6.4]), box([0, 0, 27.6], [5.6, 1.9, 1.9]));
  }
  if (name === 'queen') positions = positions.concat(crown(CROWN));
  const scale = SCALE * (RELATIVE_SIZE[name] ?? 1);
  const cos = Math.cos(TURN[name] ?? 0) * scale;
  const sin = Math.sin(TURN[name] ?? 0) * scale;
  const result = new Float64Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    result[i] = positions[i] * cos - positions[i + 1] * sin;
    result[i + 1] = positions[i] * sin + positions[i + 1] * cos;
    result[i + 2] = positions[i + 2] * scale;
  }
  return result;
}
