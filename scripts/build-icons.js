/**
 * Renders the application icons from the 3D models with a small software
 * rasteriser: a unicorn standing on three stacked boards.
 * Run with: npm run build:assets
 */
import fs from 'node:fs';
import { pieceTriangles } from './lib/pieces.js';
import { encodePng } from './lib/png.js';

const OUTPUT = new URL('../client/icons/', import.meta.url);
const SAMPLES = 4;
const BACKGROUND = [11, 47, 107];
const LIGHT_CELL = [246, 236, 214];
const DARK_CELL = [92, 134, 173];
const PIECE = [255, 255, 255];
const YAW = Math.PI / 4;
const PITCH = 0.5;

function sceneTriangles() {
  const triangles = [];
  const cell = (x, y, z, color) => {
    const [a, b, c, d] = [[x, y, z], [x + 1, y, z], [x + 1, y + 1, z], [x, y + 1, z]];
    triangles.push({ points: [a, b, c], color, flat: true }, { points: [a, c, d], color, flat: true });
  };
  for (let level = 0; level < 3; level++) {
    for (let x = 0; x < 3; x++) {
      for (let y = 0; y < 3; y++) {
        cell(x - 1.5, y - 1.5, level * 0.85, (x + y + level) % 2 ? LIGHT_CELL : DARK_CELL);
      }
    }
  }
  const piece = pieceTriangles('unicorn');
  const [cos, sin] = [Math.cos(-0.35), Math.sin(-0.35)];
  for (let i = 0; i < piece.length; i += 9) {
    const points = [0, 3, 6].map((offset) => {
      const [x, y, z] = piece.slice(i + offset, i + offset + 3);
      return [(x * cos - y * sin) * 2.7, (x * sin + y * cos) * 2.7, 1.7 + z * 2.7];
    });
    triangles.push({ points, color: PIECE, flat: false });
  }
  return triangles;
}

function project([x, y, z]) {
  const across = x * Math.cos(YAW) - y * Math.sin(YAW);
  const away = x * Math.sin(YAW) + y * Math.cos(YAW);
  return [across, z * Math.cos(PITCH) + away * Math.sin(PITCH), away * Math.cos(PITCH) - z * Math.sin(PITCH)];
}

function shade({ points: [a, b, c], color, flat }) {
  if (flat) return color;
  const u = b.map((value, i) => value - a[i]);
  const v = c.map((value, i) => value - a[i]);
  const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const light = [-0.55, -0.45, 0.7];
  const amount = normal.reduce((sum, value, i) => sum + value * light[i], 0) / (Math.hypot(...normal) || 1);
  return color.map((value) => value * (0.55 + 0.45 * Math.max(0, amount)));
}

/** Draws the scene; `fill` is the share of the icon's width the scene may cover. */
function render(size, { fill, radius = 0, silhouette = false }) {
  const width = size * SAMPLES;
  const triangles = sceneTriangles()
    .filter((triangle) => !silhouette || !triangle.flat)
    .map((triangle) => ({ points: triangle.points.map(project), color: silhouette ? PIECE : shade(triangle) }));
  const all = triangles.flatMap((triangle) => triangle.points);
  const bounds = [0, 1].map((axis) => {
    const values = all.map((point) => point[axis]);
    return [Math.min(...values), Math.max(...values)];
  });
  const scale = (fill * width) / Math.max(...bounds.map(([low, high]) => high - low));
  const [middleX, middleY] = bounds.map(([low, high]) => (low + high) / 2);

  const pixels = new Uint8ClampedArray(width * width * 4);
  const depth = new Float64Array(width * width).fill(Infinity);
  const corner = radius * width;
  for (let y = 0; y < width && !silhouette; y++) {
    for (let x = 0; x < width; x++) {
      const dx = Math.max(corner - x, x - (width - 1 - corner), 0);
      const dy = Math.max(corner - y, y - (width - 1 - corner), 0);
      if (Math.hypot(dx, dy) <= corner) pixels.set([...BACKGROUND, 255], (y * width + x) * 4);
    }
  }

  for (const { points, color } of triangles) {
    const [a, b, c] = points.map(([x, y, z]) => [width / 2 + (x - middleX) * scale, width / 2 - (y - middleY) * scale, z]);
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (area === 0) continue;
    const range = (axis) => [
      Math.max(0, Math.ceil(Math.min(a[axis], b[axis], c[axis]))),
      Math.min(width - 1, Math.floor(Math.max(a[axis], b[axis], c[axis]))),
    ];
    const [x0, x1] = range(0);
    const [y0, y1] = range(1);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const u = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / area;
        const v = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / area;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const z = a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]);
        const index = y * width + x;
        if (z >= depth[index]) continue;
        depth[index] = z;
        pixels.set([...color, 255], index * 4);
      }
    }
  }
  return encodePng(size, size, downsample(pixels, size, width));
}

function downsample(pixels, size, width) {
  const result = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sum = [0, 0, 0, 0];
      for (let i = 0; i < SAMPLES * SAMPLES; i++) {
        const offset = ((y * SAMPLES + Math.floor(i / SAMPLES)) * width + x * SAMPLES + (i % SAMPLES)) * 4;
        const alpha = pixels[offset + 3];
        for (let channel = 0; channel < 3; channel++) sum[channel] += pixels[offset + channel] * alpha;
        sum[3] += alpha;
      }
      const target = (y * size + x) * 4;
      for (let channel = 0; channel < 3; channel++) result[target + channel] = sum[3] ? sum[channel] / sum[3] : 0;
      result[target + 3] = sum[3] / (SAMPLES * SAMPLES);
    }
  }
  return result;
}

fs.mkdirSync(OUTPUT, { recursive: true });
const icons = {
  'icon-192.png': [192, { fill: 0.82, radius: 0.2 }],
  'icon-512.png': [512, { fill: 0.82, radius: 0.2 }],
  'icon-maskable-512.png': [512, { fill: 0.62 }],
  'apple-touch-icon.png': [180, { fill: 0.78 }],
  'favicon-48.png': [48, { fill: 0.9, radius: 0.16 }],
  'badge-96.png': [96, { fill: 0.92, silhouette: true }],
};
for (const [name, [size, options]] of Object.entries(icons)) {
  fs.writeFileSync(new URL(name, OUTPUT), render(size, options));
  console.log(name);
}
