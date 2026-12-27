/** Tests for variant validation and for features the standard rules do not use. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialPosition, legalMovesFrom } from '../shared/engine.js';
import { compileVariant } from '../shared/variant.js';
import { standardDefinition } from './helpers.js';

const edit = (change) => {
  const copy = structuredClone(standardDefinition);
  change(copy);
  return copy;
};

test('all problems are reported at once', () => {
  const broken = edit((v) => {
    v.setup.E[0] = 'rnkn';
    v.setup.D[0] = 'buxbu';
    v.pieces.B.moves[0].directions = ['sideways'];
  });
  assert.throws(() => compileVariant(broken), (error) => {
    assert.equal(error.name, 'VariantError');
    assert.ok(error.problems.length >= 3);
    return true;
  });
});

test('a side without a royal piece is rejected', () => {
  assert.throws(() => compileVariant(edit((v) => { v.setup.E[0] = 'rnqnr'; })), /no royal piece/);
});

test('non-cubic boards and start-zone moves work', () => {
  const variant = compileVariant({
    id: 'mini',
    name: 'Mini',
    board: { files: 3, ranks: 6, levels: 2 },
    pieces: {
      K: { name: 'King', royal: true, moves: [{ directions: ['face'] }] },
      P: {
        name: 'Pawn',
        moves: [
          { vectors: [[0, 1, 0]], mode: 'move' },
          {
            vectors: [[0, 1, 0]],
            range: 2,
            mode: 'move',
            from: { white: { ranks: [2] }, black: { ranks: [5] } },
          },
        ],
      },
    },
    setup: {
      B: ['.k.', '...', '...', '...', '...', '...'],
      A: ['...', '.p.', '...', '...', '.P.', '.K.'],
    },
  });
  const moves = legalMovesFrom(variant, initialPosition(variant), 4);
  assert.deepEqual(moves.map((move) => move.to).sort((a, b) => a - b), [7, 10]);
});
