/** The start page: the player's games, games being watched, and joining by ID or link. */
import { field, h, toast } from '../lib/dom.js';
import { capitalize, outcomeFor, outcomeText, playerName, timeAgo } from '../lib/format.js';
import { moveCount, seatsOf, store, turnOf } from '../lib/store.js';

/** Accepts a link, or an ID typed with or without hyphens, in any letter case. */
export function findGameId(text) {
  const fromLink = /#\/game\/([^/?&\s]+)/.exec(text)?.[1] ?? text;
  const plain = fromLink.toLowerCase().replace(/[\s-]/g, '');
  return /^[0-9a-z]{12}$/.test(plain) ? plain.match(/.{4}/g).join('-') : null;
}

function describeGame(game) {
  const seats = seatsOf(game, store.me.id);
  const opponent = seats.length === 2 ? null : game.players[seats[0] === 'white' ? 'black' : 'white'];
  const title = seats.length === 2 ? 'Playing both sides' : opponent ? `Against ${playerName(opponent)}` : 'Waiting for an opponent';
  let state;
  if (game.status === 'finished') {
    const outcome = { won: 'You won', lost: 'You lost' }[outcomeFor(game, seats)];
    state = outcome ? `${outcome}: ${outcomeText(game)}` : outcomeText(game);
  } else if (game.status === 'open') {
    state = 'Nobody has joined yet';
  } else {
    state = `${capitalize(turnOf(game))} to move`;
    if (game.drawOffer && !seats.includes(game.drawOffer)) state += ', draw offered';
  }
  const color = seats.length === 1 ? `You play ${capitalize(seats[0])}` : null;
  const count = moveCount(game);
  const facts = [color, `${count} ${count === 1 ? 'move' : 'moves'}`, game.variant.name, timeAgo(game.updatedAt)];
  return { title, state, facts: facts.filter(Boolean).join(' · ') };
}

function gameCard(game) {
  const { title, state, facts } = describeGame(game);
  return h('li', {}, h('a', { class: 'game-card', href: `#/game/${game.id}` },
    h('span', { class: 'game-title' }, title),
    h('span', {}, state),
    h('span', { class: 'hint' }, facts)));
}

const section = (title, items, open = true) =>
  items.length > 0 && h('details', { class: 'game-list', open },
    h('summary', {}, h('h2', {}, `${title} (${items.length})`)),
    h('ul', {}, items));

export async function openHome(root) {
  const list = h('div');
  const input = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', required: true });
  const join = h('form', {
    class: 'join-form',
    onsubmit: (event) => {
      event.preventDefault();
      const id = findGameId(input.value);
      if (id) location.hash = `#/game/${id}`;
      else toast('That is not a game ID or link. An ID looks like k7m2-9qxd-4tzw.', { error: true });
    },
  }, field('Game ID or link', input), h('button', { type: 'submit', class: 'button' }, 'Open game'));

  function render() {
    const mine = store.games.filter((game) => store.isMyTurn(game));
    const theirs = store.games.filter((game) => game.status !== 'finished' && !mine.includes(game));
    const finished = store.games.filter((game) => game.status === 'finished');
    const watched = store.watched.map(({ id, names }) => h('li', { class: 'watched' },
      h('a', { class: 'game-card', href: `#/game/${id}` },
        h('span', { class: 'game-title' }, names.some(Boolean) ? names.map((name) => name ?? 'Unnamed player').join(' against ') : `Game ${id}`),
        h('span', { class: 'hint code' }, id)),
      h('button', { type: 'button', class: 'button', 'aria-label': `Stop watching game ${id}`, onclick: () => { store.unwatchGame(id); render(); } }, 'Remove')));
    const sections = [
      section('Your move', mine.map(gameCard)),
      section('Waiting', theirs.map(gameCard)),
      section('Watching', watched),
      section('Finished', finished.map(gameCard), mine.length + theirs.length === 0),
    ].filter(Boolean);
    list.replaceChildren(...(sections.length > 0
      ? sections
      : [h('p', { class: 'notice' }, 'You have no games yet. Start one and send the link to a friend, or open a game you were invited to.')]));
  }

  root.replaceChildren(h('div', { class: 'page' },
    h('h1', { tabindex: -1 }, 'Your games'),
    h('div', { class: 'home-actions' },
      h('a', { class: 'button primary large', href: '#/new' }, 'Start a new game'),
      join),
    list));
  render();
  store.addEventListener('games', render);
  store.refreshGames().catch(() => {});
  return { title: 'Your games', destroy: () => store.removeEventListener('games', render) };
}
