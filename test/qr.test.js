/** Tests the QR encoder by reading its output back, and against published constants. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildQr, formatBits, versionBits } from '../client/js/lib/qr.js';

// Block layouts from ISO/IEC 18004 table 9, level M: [blocks, total length, data length] groups.
const BLOCKS = {
  1: [[1, 26, 16]], 2: [[1, 44, 28]], 3: [[1, 70, 44]], 4: [[2, 50, 32]], 5: [[2, 67, 43]],
  6: [[4, 43, 27]], 7: [[4, 49, 31]], 8: [[2, 60, 38], [2, 61, 39]], 9: [[3, 58, 36], [2, 59, 37]],
  10: [[4, 69, 43], [1, 70, 44]],
};
const REMAINDER_BITS = [0, 7, 7, 7, 7, 7, 0, 0, 0, 0];

const EXP = [1];
for (let i = 1; i < 255; i++) EXP[i] = (EXP[i - 1] << 1) ^ (EXP[i - 1] >= 128 ? 0x11d : 0);
const LOG = [];
EXP.forEach((value, i) => { LOG[value] = i; });
const mul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

const MASKS = [
  (r, c) => (r + c) % 2, (r) => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3,
  (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2, (r, c) => ((r * c) % 2) + ((r * c) % 3),
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2,
];

function decode({ version, matrix, positions }) {
  let format = 0;
  for (const [row, column] of [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]]) {
    format = (format << 1) | Number(matrix[row][column]);
  }
  const mask = ((format ^ 0x5412) >> 10) & 7;
  assert.equal((format ^ 0x5412) >> 13, 0, 'level M');
  const bits = positions.map(([x, y]) => Number(matrix[y][x] !== (MASKS[mask](y, x) === 0)));
  const layout = BLOCKS[version].flatMap(([count, total, data]) => Array(count).fill({ total, data }));
  const count = layout.reduce((sum, block) => sum + block.total, 0);
  assert.equal(bits.length, count * 8 + REMAINDER_BITS[version - 1]);
  const stream = Array.from({ length: count }, (_, i) => Number.parseInt(bits.slice(i * 8, i * 8 + 8).join(''), 2));

  const blocks = layout.map(() => []);
  for (let i = 0; i < layout.at(-1).data; i++) layout.forEach((b, j) => { if (i < b.data) blocks[j].push(stream.shift()); });
  while (stream.length) blocks.forEach((block) => block.push(stream.shift()));
  blocks.forEach((block, j) => {
    for (let root = 0; root < layout[j].total - layout[j].data; root++) {
      assert.equal(block.reduce((sum, byte) => mul(sum, EXP[root]) ^ byte, 0), 0, 'error correction is valid');
    }
  });
  const data = blocks.flatMap((block, j) => block.slice(0, layout[j].data));
  const text = data.map((byte) => byte.toString(2).padStart(8, '0')).join('');
  assert.equal(text.slice(0, 4), '0100');
  const lengthBits = version < 10 ? 8 : 16;
  const length = Number.parseInt(text.slice(4, 4 + lengthBits), 2);
  const start = 4 + lengthBits;
  const bytes = Array.from({ length }, (_, i) => Number.parseInt(text.slice(start + i * 8, start + i * 8 + 8), 2));
  return new TextDecoder().decode(Uint8Array.from(bytes));
}

test('every supported version decodes to its input', () => {
  const capacities = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213];
  const versions = new Set();
  for (const length of [1, ...capacities]) {
    const text = 'https://example.org/chess/#/game/'.repeat(8).slice(0, length);
    const qr = buildQr(text);
    versions.add(qr.version);
    assert.equal(decode(qr), text);
  }
  assert.equal(decode(buildQr('Schön ♞')), 'Schön ♞');
  assert.deepEqual([...versions].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.throws(() => buildQr('x'.repeat(214)), RangeError);
});

test('format and version fields match published values', () => {
  assert.equal(formatBits(0).toString(2).padStart(15, '0'), '101010000010010');
  assert.equal(formatBits(5).toString(2).padStart(15, '0'), '100000011001110');
  assert.equal(versionBits(7).toString(2).padStart(18, '0'), '000111110010010100');
  assert.equal(versionBits(10).toString(2).padStart(18, '0'), '001010010011010011');
});
