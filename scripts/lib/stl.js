/**
 * Binary STL reader used by the asset build scripts.
 * Exports readStl(path), which returns a flat Float64Array of triangle corner
 * positions (9 numbers per triangle), centred on the X/Y axes and resting on Z = 0.
 */
import fs from 'node:fs';

export function readStl(path) {
  const data = fs.readFileSync(path);
  const triangleCount = data.readUInt32LE(80);
  const positions = new Float64Array(triangleCount * 9);
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];

  for (let t = 0; t < triangleCount; t++) {
    for (let i = 0; i < 9; i++) {
      const value = data.readFloatLE(84 + t * 50 + 12 + i * 4);
      positions[t * 9 + i] = value;
      low[i % 3] = Math.min(low[i % 3], value);
      high[i % 3] = Math.max(high[i % 3], value);
    }
  }

  const origin = [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, low[2]];
  for (let i = 0; i < positions.length; i++) positions[i] -= origin[i % 3];
  return positions;
}
