/**
 * QR code generation (ISO/IEC 18004) for short links: byte mode, error correction
 * level M, versions 1 to 10, which holds up to 213 bytes.
 * Exports encodeQr(text), a square matrix of booleans, and qrSvg(text).
 */
import { svg } from './dom.js';

// Per version: total codewords, error correction codewords per block, number of blocks.
const VERSIONS = [
  [26, 10, 1], [44, 16, 1], [70, 26, 1], [100, 18, 2], [134, 24, 2],
  [172, 16, 4], [196, 18, 4], [242, 22, 4], [292, 22, 5], [346, 26, 5],
];
const ALIGNMENT = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** Multiplication in GF(2^8) modulo x^8 + x^4 + x^3 + x^2 + 1. */
function multiply(a, b) {
  let result = 0;
  for (let bit = 7; bit >= 0; bit--) {
    result = (result << 1) ^ ((result >>> 7) * 0x11d);
    result ^= ((b >>> bit) & 1) * a;
  }
  return result;
}

function generator(degree) {
  const result = new Array(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = multiply(result[j], root) ^ (result[j + 1] ?? 0);
    }
    root = multiply(root, 2);
  }
  return result;
}

function errorCorrection(data, divisor) {
  const result = new Array(divisor.length).fill(0);
  for (const byte of data) {
    const factor = byte ^ result.shift();
    result.push(0);
    divisor.forEach((coefficient, i) => { result[i] ^= multiply(coefficient, factor); });
  }
  return result;
}

function buildCodewords(bytes, version) {
  const [total, eccLength, blockCount] = VERSIONS[version - 1];
  const capacity = total - eccLength * blockCount;
  const bits = [];
  const append = (value, length) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  append(0b0100, 4);
  append(bytes.length, version < 10 ? 8 : 16);
  bytes.forEach((byte) => append(byte, 8));
  append(0, Math.min(4, capacity * 8 - bits.length));
  append(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < capacity * 8; pad ^= 0xec ^ 0x11) append(pad, 8);
  const data = Array.from({ length: capacity }, (_, i) => Number.parseInt(bits.slice(i * 8, i * 8 + 8).join(''), 2));

  // Later blocks are one byte longer when the data does not divide evenly.
  const shortLength = Math.floor(capacity / blockCount);
  const longBlocks = capacity % blockCount;
  const divisor = generator(eccLength);
  const blocks = [];
  for (let i = 0, offset = 0; i < blockCount; i++) {
    const length = shortLength + (i >= blockCount - longBlocks ? 1 : 0);
    const block = data.slice(offset, offset + length);
    offset += length;
    blocks.push({ data: block, ecc: errorCorrection(block, divisor) });
  }
  const result = [];
  for (let i = 0; i <= shortLength; i++) for (const { data: block } of blocks) if (i < block.length) result.push(block[i]);
  for (let i = 0; i < eccLength; i++) for (const { ecc } of blocks) result.push(ecc[i]);
  return result;
}

/** Appends a BCH remainder to `value`, as used by the format and version fields. */
function withRemainder(value, polynomial, length) {
  let remainder = value;
  const top = 1 << length;
  for (let i = 0; i < length; i++) {
    remainder <<= 1;
    if (remainder & top) remainder ^= polynomial;
  }
  return (value << length) | (remainder & (top - 1));
}

export const formatBits = (mask) => withRemainder(mask, 0x537, 10) ^ 0x5412;
export const versionBits = (version) => withRemainder(version, 0x1f25, 12);

function drawFunctionPatterns(grid, reserved, version) {
  const size = grid.length;
  const set = (x, y, dark) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    grid[y][x] = dark;
    reserved[y][x] = true;
  };
  for (let i = 0; i < size; i++) {
    set(i, 6, i % 2 === 0);
    set(6, i, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const distance = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, distance !== 2 && distance !== 4);
      }
    }
  }
  const centres = ALIGNMENT[version - 1];
  const last = centres.at(-1);
  for (const cx of centres) {
    for (const cy of centres) {
      if ((cx === 6 && cy === 6) || (cx === 6 && cy === last) || (cx === last && cy === 6)) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }
  drawFormat(set, size, 0);
  if (version >= 7) {
    const bits = versionBits(version);
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, dark);
      set(b, a, dark);
    }
  }
}

function drawFormat(set, size, mask) {
  const bits = formatBits(mask);
  const dark = (i) => ((bits >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) set(8, i, dark(i));
  set(8, 7, dark(6));
  set(8, 8, dark(7));
  set(7, 8, dark(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, dark(i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, dark(i));
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, dark(i));
  set(8, size - 8, true);
}

/** Module positions in the order data bits are placed: upwards and downwards in column pairs. */
export function dataPositions(reserved) {
  const size = reserved.length;
  const positions = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const upward = ((right + 1) & 2) === 0;
      const y = upward ? size - 1 - step : step;
      for (const x of [right, right - 1]) if (!reserved[y][x]) positions.push([x, y]);
    }
  }
  return positions;
}

function penalty(grid) {
  const size = grid.length;
  let score = 0;
  let darkCount = 0;
  const lines = [...grid, ...grid.map((_, x) => grid.map((row) => row[x]))];
  for (const line of lines) {
    const text = line.map((dark) => (dark ? '1' : '0')).join('');
    for (const run of text.match(/0{5,}|1{5,}/g) ?? []) score += run.length - 2;
    for (let i = 0; i + 11 <= size; i++) {
      const part = text.slice(i, i + 11);
      if (part === '10111010000' || part === '00001011101') score += 40;
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (grid[y][x]) darkCount++;
      if (x > 0 && y > 0 && new Set([grid[y][x], grid[y - 1][x], grid[y][x - 1], grid[y - 1][x - 1]]).size === 1) score += 3;
    }
  }
  return score + Math.floor(Math.abs((darkCount * 20) / (size * size) - 10)) * 10;
}

/** The matrix together with what a reader needs, which the tests use to decode it. */
export function buildQr(text) {
  const bytes = [...new TextEncoder().encode(text)];
  const version = 1 + VERSIONS.findIndex(([total, ecc, blocks], i) =>
    bytes.length + (i < 9 ? 2 : 3) <= total - ecc * blocks);
  if (version === 0) throw new RangeError('The text is too long for a QR code.');

  const size = version * 4 + 17;
  const grid = Array.from({ length: size }, () => new Array(size).fill(false));
  const reserved = Array.from({ length: size }, () => new Array(size).fill(false));
  drawFunctionPatterns(grid, reserved, version);
  const codewords = buildCodewords(bytes, version);
  const positions = dataPositions(reserved);
  positions.forEach(([x, y], i) => { grid[y][x] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) === 1; });

  let best = null;
  MASKS.forEach((applies, mask) => {
    const candidate = grid.map((row) => [...row]);
    for (const [x, y] of positions) if (applies(x, y)) candidate[y][x] = !candidate[y][x];
    drawFormat((x, y, dark) => { candidate[y][x] = dark; }, size, mask);
    const score = penalty(candidate);
    if (!best || score < best.score) best = { score, mask, matrix: candidate };
  });
  return { version, reserved, positions, mask: best.mask, matrix: best.matrix };
}

export const encodeQr = (text) => buildQr(text).matrix;

/** The code as a dark-on-light SVG with the required quiet zone, in any colour scheme. */
export function qrSvg(text, label) {
  const matrix = encodeQr(text);
  const size = matrix.length + 8;
  const path = matrix
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + 4} ${y + 4}h1v1h-1z` : '')))
    .join('');
  const element = svg(
    `<rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000" shape-rendering="crispEdges"/>`,
    `0 0 ${size} ${size}`,
    'qr',
  );
  element.removeAttribute('aria-hidden');
  element.setAttribute('role', 'img');
  element.setAttribute('aria-label', label);
  return element;
}
