/**
 * Client state shared between views: the player, server options, variants, the
 * player's games, games being watched, and preferences saved in this browser.
 * Dispatches "games" when the list changes, "me" when the player changes, "last-game"
 * when another game is opened, and "preferences" when another tab changes a preference.
 */
import { compileVariant } from '../../shared/variant.js';
import { api } from './api.js';
import { live } from './live.js';

const WATCHED = 'raumschach.watched';
const LAST_GAME = 'raumschach.lastGame';
const PREFERENCES = 'raumschach.preferences';
const DEFAULT_PREFERENCES = {
  defaultView: 'both',
  coloring: 'two',
  confirmMoves: false,
  levelGap: 1.9,
  openPanels: ['moves'],
};

function readJson(name, fallback) {
  try {
    return JSON.parse(localStorage.getItem(name)) ?? fallback;
  } catch {
    return fallback;
  }
}

export const seatsOf = (game, playerId) =>
  ['white', 'black'].filter((color) => game.players[color]?.id === playerId);

export const moveCount = (game) => game.moves?.length ?? game.moveCount;
export const turnOf = (game) => (moveCount(game) % 2 === 0 ? 'white' : 'black');

class Store extends EventTarget {
  me = { id: null, name: null };
  config = null;
  games = [];
  watched = readJson(WATCHED, []);
  lastGame = localStorage.getItem(LAST_GAME);
  preferences = { ...DEFAULT_PREFERENCES, ...readJson(PREFERENCES, {}) };
  /** The board view in use, which starts as the default and lasts until the app is closed. */
  view = this.preferences.defaultView;
  #variants = new Map();

  constructor() {
    super();
    addEventListener('storage', ({ key }) => {
      if (key !== PREFERENCES) return;
      this.preferences = { ...DEFAULT_PREFERENCES, ...readJson(PREFERENCES, {}) };
      this.dispatchEvent(new Event('preferences'));
    });
  }

  async load() {
    const [config, me] = await Promise.all([api('GET', 'config'), api('GET', 'me')]);
    this.config = config;
    this.me = me;
    for (const { hash, definition } of config.variants) this.#variants.set(hash, compileVariant(definition));
    await this.refreshGames();
    this.dispatchEvent(new Event('me'));
  }

  async refreshGames() {
    this.games = await api('GET', 'me/games');
    this.dispatchEvent(new Event('games'));
  }

  async setName(name) {
    this.me = await api('PUT', 'me', { name });
    this.dispatchEvent(new Event('me'));
  }

  /** The compiled variant for a game, fetched if the server no longer offers it. */
  async variant(hash) {
    if (!this.#variants.has(hash)) {
      this.#variants.set(hash, compileVariant(await api('GET', `variants/${hash}`)));
    }
    return this.#variants.get(hash);
  }

  /** Merges a changed game into the player's list. */
  mergeGame(game) {
    if (seatsOf(game, this.me.id).length === 0) return;
    const others = this.games.filter((other) => other.id !== game.id);
    const { moves, ...summary } = game;
    this.games = [{ ...summary, moveCount: moves.length }, ...others].sort((a, b) => b.updatedAt - a.updatedAt);
    this.dispatchEvent(new Event('games'));
  }

  isMyTurn(game) {
    return game.status === 'active' && seatsOf(game, this.me.id).includes(turnOf(game));
  }

  /** Remembers a game this player opened but does not play in. */
  watchGame(game) {
    if (seatsOf(game, this.me.id).length > 0) return this.unwatchGame(game.id);
    const names = ['white', 'black'].map((color) => game.players[color]?.name ?? null);
    this.watched = [{ id: game.id, names }, ...this.watched.filter(({ id }) => id !== game.id)].slice(0, 50);
    localStorage.setItem(WATCHED, JSON.stringify(this.watched));
    return undefined;
  }

  unwatchGame(gameId) {
    this.watched = this.watched.filter(({ id }) => id !== gameId);
    localStorage.setItem(WATCHED, JSON.stringify(this.watched));
  }

  rememberGame(gameId) {
    this.lastGame = gameId;
    localStorage.setItem(LAST_GAME, gameId);
    this.dispatchEvent(new Event('last-game'));
  }

  forgetLastGame() {
    this.lastGame = null;
    localStorage.removeItem(LAST_GAME);
    this.dispatchEvent(new Event('last-game'));
  }

  setPreference(name, value) {
    this.preferences = { ...this.preferences, [name]: value };
    localStorage.setItem(PREFERENCES, JSON.stringify(this.preferences));
  }
}

export const store = new Store();

live.addEventListener('game', ({ detail }) => store.mergeGame(detail.game));
