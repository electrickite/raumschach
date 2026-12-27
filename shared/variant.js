/**
 * Variant definitions.
 *
 * compileVariant() validates the JSON written by an administrator (see
 * docs/variants.md) and turns it into the structure the rules engine uses.
 * Every problem found is reported together in one VariantError.
 */
import { contains, levelName, toIndex, toPoint } from './coords.js';

export const COLORS = ['white', 'black'];
export const opposite = (color) => (color === 'white' ? 'black' : 'white');
export const colorOf = (piece) => (piece === piece.toUpperCase() ? 'white' : 'black');

const MAX_DIMENSION = 10;
const MODES = ['any', 'move', 'capture'];

const DIRECTIONS = { face: 1, edge: 2, corner: 3 };

export class VariantError extends Error {
  constructor(id, problems) {
    super(`Invalid variant "${id}":\n  - ${problems.join('\n  - ')}`);
    this.name = 'VariantError';
    this.problems = problems;
  }
}

/** All directions that change exactly `count` coordinates by one step. */
function unitDirections(count) {
  const result = [];
  for (const x of [-1, 0, 1]) {
    for (const y of [-1, 0, 1]) {
      for (const z of [-1, 0, 1]) {
        if (Math.abs(x) + Math.abs(y) + Math.abs(z) === count) result.push([x, y, z]);
      }
    }
  }
  return result;
}

/** Every reordering and sign change of a vector, so [0,1,2] yields all 24 knight leaps. */
function symmetricVectors([a, b, c]) {
  const orders = [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]];
  const unique = new Map();
  for (const [x, y, z] of orders) {
    for (const sx of [1, -1]) {
      for (const sy of [1, -1]) {
        for (const sz of [1, -1]) {
          const vector = [x * sx || 0, y * sy || 0, z * sz || 0];
          unique.set(vector.join(), vector);
        }
      }
    }
  }
  return [...unique.values()];
}

const isInteger = (value, low, high) => Number.isInteger(value) && value >= low && value <= high;
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function compileZone(zone, board, where, problems) {
  if (!isObject(zone)) {
    problems.push(`${where} must be an object with "levels", "ranks" and/or "files"`);
    return new Set();
  }
  const levels = Array.from({ length: board.levels }, (_, z) => levelName(z));
  for (const level of zone.levels ?? []) {
    if (!levels.includes(level)) problems.push(`${where}: unknown level "${level}"`);
  }
  const cells = new Set();
  for (let index = 0; index < board.size; index++) {
    const { x, y, z } = toPoint(board, index);
    const matches =
      (!zone.levels || zone.levels.includes(levelName(z))) &&
      (!zone.ranks || zone.ranks.includes(y + 1)) &&
      (!zone.files || zone.files.includes(String.fromCharCode(97 + x)));
    if (matches) cells.add(index);
  }
  if (cells.size === 0) problems.push(`${where} does not match any cell`);
  return cells;
}

function compileZones(zones, board, where, problems) {
  return Object.fromEntries(
    COLORS.map((color) => [color, compileZone(zones?.[color], board, `${where}.${color}`, problems)]),
  );
}

function compileMove(rule, board, where, problems) {
  if (!isObject(rule)) {
    problems.push(`${where} must be an object`);
    return null;
  }
  const vectors = [];
  for (const direction of rule.directions ?? []) {
    if (Object.hasOwn(DIRECTIONS, direction)) vectors.push(...unitDirections(DIRECTIONS[direction]));
    else problems.push(`${where}: unknown direction "${direction}" (use face, edge or corner)`);
  }
  for (const vector of rule.vectors ?? []) {
    const valid =
      Array.isArray(vector) &&
      vector.length === 3 &&
      vector.every((step) => isInteger(step, -MAX_DIMENSION, MAX_DIMENSION)) &&
      vector.some((step) => step !== 0);
    if (!valid) problems.push(`${where}: ${JSON.stringify(vector)} is not a [file, rank, level] vector`);
    else if (rule.symmetric) vectors.push(...symmetricVectors(vector));
    else vectors.push(vector);
  }
  if (vectors.length === 0) problems.push(`${where} needs "directions" or "vectors"`);

  const range = rule.range ?? 1;
  if (range !== 'unlimited' && !isInteger(range, 1, MAX_DIMENSION)) {
    problems.push(`${where}: range must be "unlimited" or a number from 1 to ${MAX_DIMENSION}`);
  }
  const mode = rule.mode ?? 'any';
  if (!MODES.includes(mode)) problems.push(`${where}: mode must be one of ${MODES.join(', ')}`);

  const from = rule.from ? compileZones(rule.from, board, `${where}.from`, problems) : null;
  return {
    vectors: {
      white: vectors,
      black: vectors.map(([x, y, z]) => [x, -y || 0, -z || 0]),
    },
    range: range === 'unlimited' ? Infinity : range,
    canMove: mode !== 'capture',
    canCapture: mode !== 'move',
    from,
  };
}

function compilePiece(letter, source, definition, board, problems) {
  const where = `pieces.${letter}`;
  if (!/^[A-Z]$/.test(letter)) problems.push(`${where}: the symbol must be one upper-case letter`);
  if (!isObject(source)) {
    problems.push(`${where} must be an object`);
    return null;
  }
  if (typeof source.name !== 'string' || !source.name.trim()) problems.push(`${where} needs a name`);
  if (!Array.isArray(source.moves) || source.moves.length === 0) {
    problems.push(`${where} needs a list of moves`);
  }

  let promotion = null;
  if (source.promotion) {
    const to = source.promotion.to;
    if (!Array.isArray(to) || to.length === 0) problems.push(`${where}.promotion needs a "to" list`);
    for (const target of Array.isArray(to) ? to : []) {
      if (!Object.hasOwn(definition.pieces, target)) {
        problems.push(`${where}.promotion: unknown piece "${target}"`);
      }
    }
    promotion = {
      to: to ?? [],
      zone: compileZones(source.promotion.zone, board, `${where}.promotion.zone`, problems),
    };
  }

  return {
    letter,
    name: source.name,
    description: source.description ?? '',
    royal: source.royal === true,
    icon: source.icon ?? null,
    model: source.model ?? null,
    moves: (Array.isArray(source.moves) ? source.moves : []).map((rule, i) =>
      compileMove(rule, board, `${where}.moves[${i}]`, problems),
    ),
    promotion,
  };
}

function compileSetup(setup, definition, board, problems) {
  const cells = new Array(board.size).fill(null);
  if (!isObject(setup)) {
    problems.push('setup must map level letters to lists of ranks');
    return cells;
  }
  for (const [level, rows] of Object.entries(setup)) {
    const z = level.length === 1 ? level.charCodeAt(0) - 65 : -1;
    if (!contains(board, 0, 0, z)) {
      problems.push(`setup: unknown level "${level}"`);
      continue;
    }
    if (!Array.isArray(rows) || rows.length !== board.ranks) {
      problems.push(`setup.${level} must list ${board.ranks} ranks`);
      continue;
    }
    rows.forEach((row, line) => {
      const y = board.ranks - 1 - line;
      if (typeof row !== 'string' || row.length !== board.files) {
        problems.push(`setup.${level} rank ${y + 1} must have ${board.files} characters`);
        return;
      }
      [...row].forEach((symbol, x) => {
        if (symbol === '.') return;
        if (!Object.hasOwn(definition.pieces, symbol.toUpperCase())) {
          problems.push(`setup.${level} rank ${y + 1}: unknown piece "${symbol}"`);
          return;
        }
        cells[toIndex(board, x, y, z)] = symbol;
      });
    });
  }
  return cells;
}

/** Normalises material such as "nB" so both colour assignments compare equal. */
export function materialKey(pieces) {
  const white = pieces.filter((p) => colorOf(p) === 'white').sort().join('');
  const black = pieces.filter((p) => colorOf(p) === 'black').map((p) => p.toUpperCase()).sort().join('');
  return [white, black].sort().join('/');
}

export function compileVariant(definition) {
  const problems = [];
  const id = definition?.id ?? '(no id)';
  if (!isObject(definition)) throw new VariantError(id, ['the file must contain a JSON object']);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(definition.id ?? '')) {
    problems.push('id must use only lower-case letters, digits and hyphens');
  }
  if (typeof definition.name !== 'string' || !definition.name.trim()) problems.push('name is required');

  const { files, ranks, levels } = definition.board ?? {};
  for (const [key, value] of Object.entries({ files, ranks, levels })) {
    if (!isInteger(value, 1, MAX_DIMENSION)) {
      problems.push(`board.${key} must be a number from 1 to ${MAX_DIMENSION}`);
    }
  }
  if (!isObject(definition.pieces)) problems.push('pieces must be an object keyed by symbol');
  if (problems.length > 0) throw new VariantError(id, problems);

  const board = { files, ranks, levels, size: files * ranks * levels };
  const pieces = {};
  for (const [letter, source] of Object.entries(definition.pieces)) {
    pieces[letter] = compilePiece(letter, source, definition, board, problems);
  }
  const setup = compileSetup(definition.setup, definition, board, problems);

  for (const color of COLORS) {
    const royals = setup.filter((p) => p && colorOf(p) === color && pieces[p.toUpperCase()]?.royal);
    if (royals.length === 0) problems.push(`setup gives ${color} no royal piece`);
  }

  const repetition = definition.rules?.repetitionClaim ?? 3;
  if (repetition !== false && !isInteger(repetition, 2, 100)) {
    problems.push('rules.repetitionClaim must be false or a number of at least 2');
  }
  const dead = definition.rules?.deadMaterial ?? [];
  if (!Array.isArray(dead) || dead.some((entry) => typeof entry !== 'string' || !/^[A-Za-z]*$/.test(entry))) {
    problems.push('rules.deadMaterial must be a list of piece strings');
  }
  if (problems.length > 0) throw new VariantError(id, problems);

  return {
    id: definition.id,
    name: definition.name,
    description: definition.description ?? '',
    board,
    pieces,
    setup,
    repetitionClaim: repetition === false ? Infinity : repetition,
    deadMaterial: new Set([materialKey([]), ...dead.map((entry) => materialKey([...entry]))]),
  };
}
