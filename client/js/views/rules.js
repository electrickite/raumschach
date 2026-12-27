/**
 * Help: how the board, pieces and app controls work. The chosen rules are kept in the
 * address as a variant hash, so a game can link to exactly the rules it is played by.
 */
import { field, h } from '../lib/dom.js';
import { pieceIcon } from '../lib/pieces.js';
import { store } from '../lib/store.js';

function pieceList(variant) {
  return h('ul', { class: 'piece-list' }, Object.values(variant.pieces).map((piece) =>
    h('li', {},
      pieceIcon(variant, piece.letter),
      h('div', {}, h('strong', {}, `${piece.name} (${piece.letter})`), h('p', {}, piece.description)))));
}

export async function openRules(root, { hash: requested }) {
  const about = h('p');
  const size = h('p');
  const pieces = h('div');
  const repetition = h('li');
  const options = store.config.variants.map(({ hash, definition }) => [hash, definition.name]);
  if (requested && !options.some(([hash]) => hash === requested)) {
    options.push([requested, `${(await store.variant(requested)).name} (no longer offered)`]);
  }
  const select = h('select', {
    onchange: () => {
      history.replaceState(null, '', `#/rules/${select.value}`);
      show();
    },
  }, options.map(([value, name]) => h('option', { value }, name)));
  select.value = requested ?? options[0][0];
  const show = async () => {
    const variant = await store.variant(select.value);
    const { files, ranks, levels } = variant.board;
    about.textContent = variant.description;
    size.textContent = `In ${variant.name}, the board has ${levels} levels, each with ${files} files and ${ranks} ranks.`;
    pieces.replaceChildren(pieceList(variant));
    repetition.textContent = Number.isFinite(variant.repetitionClaim)
      ? `If the same position occurs ${variant.repetitionClaim} times with the same player to move, either player can claim a draw.`
      : 'Repeating a position does not lead to a draw.';
  };
  await show();

  root.replaceChildren(h('div', { class: 'page narrow prose' },
    h('h1', { tabindex: -1 }, 'How to play'),
    field('Rules', select),
    about,
    h('h2', {}, 'The board'),
    h('p', {}, 'Raumschach, German for “space chess”, is played on a stack of boards. Levels are lettered from A at the bottom upwards. Within a level, files are a, b, c… from White’s left, and ranks are numbered from White’s side. The cell Ac2 is on level A, file c, rank 2.'),
    size,
    h('h2', {}, 'The pieces'),
    pieces,
    h('h2', {}, 'Winning and drawing'),
    h('ul', {},
      h('li', {}, 'White moves first. You win by checkmate: attacking the enemy king so that it cannot escape.'),
      h('li', {}, 'You also win if your opponent resigns or, in a timed game, runs out of time.'),
      h('li', {}, 'The game is a draw if the player to move has no legal move but is not in check, if neither side has enough pieces left to give checkmate, or if both players agree.'),
      repetition),
    h('h2', {}, 'Using the app'),
    h('ul', {},
      h('li', {}, 'Choose any piece, yours or your opponent’s, to see where it can go. A dot marks a move and a ring marks a capture.'),
      h('li', {}, 'To move, choose a piece and then a marked cell, drag the piece there, or use the lists under “Make a move”.'),
      h('li', {}, 'In 3D, drag the empty space to turn the board, and pinch or scroll to zoom. Arrow keys, plus and minus do the same.'),
      h('li', {}, 'In 2D, arrow keys move within a level, Page Up and Page Down change level, and Enter selects.'),
      h('li', {}, 'Use the arrows by the move list to step through a game. Anyone with the game’s link can watch it live or later.'))));
  return { title: 'How to play' };
}
