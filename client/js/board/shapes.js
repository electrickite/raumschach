/** Procedural meshes for the 3D board: cell tiles and the move and capture markers. */
import { packMesh } from './gl-renderer.js';
import { normalize } from './gl-math.js';

/** A flat box of the given width whose top face lies at z = 0. */
export function tileMesh(width, thickness) {
  const half = width / 2;
  const faces = [
    [[0, 0, 1], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]],
    [[0, 0, -1], [[-1, 1, 0], [1, 1, 0], [1, -1, 0], [-1, -1, 0]]],
    [[0, -1, 0], [[-1, -1, 0], [1, -1, 0], [1, -1, 1], [-1, -1, 1]]],
    [[1, 0, 0], [[1, -1, 0], [1, 1, 0], [1, 1, 1], [1, -1, 1]]],
    [[0, 1, 0], [[1, 1, 0], [-1, 1, 0], [-1, 1, 1], [1, 1, 1]]],
    [[-1, 0, 0], [[-1, 1, 0], [-1, -1, 0], [-1, -1, 1], [-1, 1, 1]]],
  ];
  const positions = [];
  const normals = [];
  const indices = [];
  for (const [normal, corners] of faces) {
    const first = positions.length;
    for (const [x, y, top] of corners) {
      positions.push([x * half, y * half, top ? 0 : -thickness]);
      normals.push(normal);
    }
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  return packMesh(positions, normals, normals, indices);
}

/** Builds a closed surface from a function of two wrapped angles. */
function surface(rings, segments, pointAt) {
  const positions = [];
  const normals = [];
  const indices = [];
  for (let i = 0; i <= rings; i++) {
    for (let j = 0; j <= segments; j++) {
      const { position, normal } = pointAt(i / rings, j / segments);
      positions.push(position);
      normals.push(normalize(normal));
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segments; j++) {
      const a = i * (segments + 1) + j;
      const b = a + segments + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  return packMesh(positions, normals, normals, indices);
}

export const sphereMesh = (radius) =>
  surface(12, 20, (u, v) => {
    const normal = [
      Math.sin(u * Math.PI) * Math.cos(v * 2 * Math.PI),
      Math.sin(u * Math.PI) * Math.sin(v * 2 * Math.PI),
      Math.cos(u * Math.PI),
    ];
    return { position: normal.map((value) => value * radius), normal };
  });

export const ringMesh = (radius, thickness) =>
  surface(32, 10, (u, v) => {
    const around = u * 2 * Math.PI;
    const tube = v * 2 * Math.PI;
    const normal = [Math.cos(around) * Math.cos(tube), Math.sin(around) * Math.cos(tube), Math.sin(tube)];
    return {
      position: [
        Math.cos(around) * (radius + thickness * Math.cos(tube)),
        Math.sin(around) * (radius + thickness * Math.cos(tube)),
        thickness * Math.sin(tube),
      ],
      normal,
    };
  });
