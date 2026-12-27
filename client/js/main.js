/** Application start: loads shared state, handles routes and keeps the page header current. */
import { h, toast } from './lib/dom.js';
import { eventText } from './lib/format.js';
import { createKey, findKey, keyIsNew, setKey } from './lib/identity.js';
import './lib/install.js';
import { live } from './lib/live.js';
import { renewSubscription } from './lib/notifications.js';
import { seatsOf, store } from './lib/store.js';
import { openGame } from './views/game.js';
import { openHome } from './views/home.js';
import { openNewGame } from './views/new-game.js';
import { openRules } from './views/rules.js';
import { importKey, openSettings } from './views/settings.js';

const ROUTES = [
  [/^\/?$/, openHome],
  [/^\/new$/, openNewGame],
  [/^\/game\/(?<id>[^/]+)$/, openGame],
  [/^\/settings$/, openSettings],
  [/^\/rules(?:\/(?<hash>[^/]+))?$/, openRules],
];

const main = document.getElementById('main');
let current = null;
let navigation = 0;

function showProblem(message, retry) {
  main.replaceChildren(h('div', { class: 'page narrow' },
    h('h1', { tabindex: -1 }, 'That did not work'),
    h('p', { class: 'notice' }, message),
    h('div', { class: 'button-row' },
      h('button', { type: 'button', class: 'button primary', onclick: retry }, 'Try again'),
      h('a', { class: 'button', href: '#/' }, 'Your games'))));
}

/** From a game, "Rules" leads to that game's rules. */
function updateHeader(path) {
  const gameLink = document.getElementById('current-game');
  const rulesLink = document.getElementById('rules-link');
  gameLink.hidden = store.lastGame === null;
  gameLink.href = `#/game/${store.lastGame}`;
  if (path.startsWith('/rules')) rulesLink.href = `#${path}`;
  else rulesLink.href = current?.variantHash ? `#/rules/${current.variantHash}` : '#/rules';
  for (const link of document.querySelectorAll('.site-nav a')) {
    if (link.hash === `#${path || '/'}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

async function navigate(moveFocus = true) {
  const path = decodeURIComponent(location.hash.slice(1));
  if (path.startsWith('/import/')) {
    // The key is removed from the address bar and history before anything else happens.
    history.replaceState(null, '', '#/settings');
    const key = findKey(path);
    await navigate();
    if (key) await importKey(key);
    else toast('That link does not contain a valid player key.', { error: true });
    if (location.hash === '#/settings') await navigate(false);
    return;
  }

  const turn = ++navigation;
  current?.destroy?.();
  current = null;
  const [pattern, open] = ROUTES.find(([candidate]) => candidate.test(path)) ?? ROUTES[0];
  updateHeader(path);
  try {
    const view = await open(main, pattern.exec(path)?.groups ?? {});
    if (turn !== navigation) {
      view.destroy?.();
      return;
    }
    current = view;
    updateHeader(path);
    document.title = `${view.title} · Raumschach`;
  } catch (error) {
    if (turn !== navigation) return;
    if (error.name !== 'ApiError') console.error(error);
    document.title = 'Raumschach';
    showProblem(error.message, () => navigate());
  }
  if (moveFocus) {
    scrollTo(0, 0);
    main.querySelector('h1')?.focus({ preventScroll: true });
  }
}

function updateBadge() {
  const count = store.games.filter((game) => store.isMyTurn(game)).length;
  const badge = document.getElementById('turn-count');
  badge.hidden = count === 0;
  badge.textContent = count;
  badge.setAttribute('aria-label', `${count} waiting for your move`);
  if ('setAppBadge' in navigator) (count > 0 ? navigator.setAppBadge(count) : navigator.clearAppBadge()).catch(() => {});
}

function announceOtherGames({ detail: { game, event } }) {
  if (location.hash === `#/game/${game.id}`) return;
  const seats = seatsOf(game, store.me.id);
  if (seats.length === 1 && !seats.includes(event.by)) toast(eventText(game, event), { href: `#/game/${game.id}`, linkText: 'Open game' });
}

document.querySelector('.skip-link').addEventListener('click', (event) => {
  // Following the link would replace the route kept in the address.
  event.preventDefault();
  main.focus();
});

async function start() {
  try {
    await store.load();
  } catch (error) {
    if (error.status === 409 && keyIsNew()) {
      // Another player already has the ID of the key just made for this browser.
      setKey(createKey());
      return start();
    }
    showProblem(error.message, start);
    return undefined;
  }
  addEventListener('hashchange', () => {
    document.getElementById('toasts').replaceChildren();
    for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
    navigate();
  });
  store.addEventListener('games', updateBadge);
  store.addEventListener('last-game', () => updateHeader(decodeURIComponent(location.hash.slice(1))));
  live.addEventListener('game', announceOtherGames);
  live.addEventListener('connected', () => store.refreshGames().catch(() => {}));
  updateBadge();
  live.start();
  await navigate(false);
  renewSubscription().catch(() => {});
  return undefined;
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch((error) => console.warn('Service worker not available:', error.message));
  navigator.serviceWorker.addEventListener('message', ({ data }) => {
    if (data?.type === 'open-game') location.hash = `#/game/${data.game}`;
  });
}

start();
