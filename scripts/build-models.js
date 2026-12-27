/**
 * Converts the reference STL models into the compact .mesh files used by the 3D
 * board. Run with: npm run build:assets
 *
 * File layout (little endian):
 *   0   "RMSH"
 *   4   uint32 vertex count, uint32 index count, float32 position scale
 *   16  per vertex, 16 bytes: int16 x, y, z, 0; int8 normal x, y, z, 0;
 *       int8 outline normal x, y, z, 0
 *   ..  uint16 indices
 * Normals are smoothed below CREASE_ANGLE. The outline normal is averaged over all
 * faces at a point so that the enlarged outline shell has no gaps at sharp edges.
 */
import fs from 'node:fs';
import { PIECES, pieceTriangles } from './lib/pieces.js';

const CREASE_ANGLE = (38 * Math.PI) / 180;
const POSITION_LIMIT = 32000;
const OUTPUT = new URL('../client/models/', import.meta.url);

const subtract = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const normalize = (v) => {
  const length = Math.hypot(...v) || 1;
  return v.map((value) => value / length);
};

function buildMesh(positions) {
  const faces = [];
  const facesAt = new Map();
  for (let i = 0; i < positions.length; i += 9) {
    const corners = [0, 3, 6].map((offset) => [...positions.slice(i + offset, i + offset + 3)]);
    const area = cross(subtract(corners[1], corners[0]), subtract(corners[2], corners[0]));
    if (Math.hypot(...area) < 1e-9) continue;
    const keys = corners.map((corner) => corner.map((value) => value.toFixed(4)).join());
    const face = { corners, keys, area, normal: normalize(area) };
    faces.push(face);
    for (const key of keys) {
      if (!facesAt.has(key)) facesAt.set(key, []);
      facesAt.get(key).push(face);
    }
  }

  const scale = Math.max(...positions.map(Math.abs)) / POSITION_LIMIT;
  const vertices = [];
  const lookup = new Map();
  const indices = [];
  const sum = (list) => list.reduce((total, face) => total.map((value, i) => value + face.area[i]), [0, 0, 0]);
  const toByte = (vector) => normalize(vector).map((value) => Math.round(value * 127));

  for (const face of faces) {
    face.keys.forEach((key, i) => {
      const neighbours = facesAt.get(key);
      const smooth = neighbours.filter((other) => dot(other.normal, face.normal) > Math.cos(CREASE_ANGLE));
      const vertex = [
        ...face.corners[i].map((value) => Math.round(value / scale)),
        ...toByte(sum(smooth)),
        ...toByte(sum(neighbours)),
      ];
      const id = vertex.join();
      if (!lookup.has(id)) {
        lookup.set(id, vertices.length);
        vertices.push(vertex);
      }
      indices.push(lookup.get(id));
    });
  }
  return { vertices, indices, scale };
}

function encode({ vertices, indices, scale }) {
  if (vertices.length > 65535) throw new Error('Too many vertices for 16-bit indices');
  const buffer = Buffer.alloc(16 + vertices.length * 16 + indices.length * 2);
  buffer.write('RMSH', 0, 'latin1');
  buffer.writeUInt32LE(vertices.length, 4);
  buffer.writeUInt32LE(indices.length, 8);
  buffer.writeFloatLE(scale, 12);
  vertices.forEach((vertex, i) => {
    const offset = 16 + i * 16;
    for (let axis = 0; axis < 3; axis++) {
      buffer.writeInt16LE(vertex[axis], offset + axis * 2);
      buffer.writeInt8(vertex[3 + axis], offset + 8 + axis);
      buffer.writeInt8(vertex[6 + axis], offset + 12 + axis);
    }
  });
  indices.forEach((index, i) => buffer.writeUInt16LE(index, 16 + vertices.length * 16 + i * 2));
  return buffer;
}

fs.mkdirSync(OUTPUT, { recursive: true });
for (const name of PIECES) {
  const mesh = buildMesh(pieceTriangles(name));
  const data = encode(mesh);
  fs.writeFileSync(new URL(`${name}.mesh`, OUTPUT), data);
  console.log(`${name}.mesh: ${mesh.vertices.length} vertices, ${mesh.indices.length / 3} triangles, ${data.length} bytes`);
}
