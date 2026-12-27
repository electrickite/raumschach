/**
 * Game service: creating, joining and playing games.
 *
 * All rules are enforced here. Changes to one game are queued so they are applied
 * one at a time, and each change is announced through onChange(game, event), where
 * `game` is the public view sent to clients.
 */
import { randomInt } from 'node:crypto';
import { deadline, timeoutWinner } from '../shared/clock.js';
import { DRAW, canClaimRepetition, createTimeline, extendTimeline, winFor } from '../shared/game.js';
import { COLORS, compileVariant, opposite } from '../shared/variant.js';
import { HttpError } from './errors.js';
import { createGameId } from './identity.js';

const MAX_TIMER = 2 ** 31 - 1;
const MAX_CACHED_TIMELINES = 200;

export class GameService {
  #storage;
  #config;
  #onChange;
  #queues = new Map();
  #timers = new Map();
  #timelines = new Map();
  #variants = new Map();

  constructor({ storage, config, onChange }) {
    this.#storage = storage;
    this.#config = config;
    this.#onChange = onChange;
  }

  /** Records the configured variants and resumes the clocks of games in progress. */
  async start() {
    for (const { hash, definition } of this.#config.variants.values()) {
      await this.#storage.saveVariant(hash, definition);
    }
    for (const id of await this.#storage.listTimedGameIds()) {
      this.#schedule(await this.#storage.getGame(id));
    }
  }

  stop() {
    for (const timer of this.#timers.values()) clearTimeout(timer);
    this.#timers.clear();
  }

  async create(playerId, { variant: variantId, seat, timeControl: timeControlName = null }) {
    const variant = this.#config.variants.get(variantId);
    if (!variant) throw new HttpError(400, 'Unknown variant.');
    if (![...COLORS, 'random', 'both'].includes(seat)) throw new HttpError(400, 'Choose a colour.');
    const timeControl = timeControlName === null
      ? null
      : this.#config.timeControls.find((control) => control.name === timeControlName);
    if (timeControl === undefined) throw new HttpError(400, 'Unknown time control.');

    const now = Date.now();
    const color = seat === 'random' ? COLORS[randomInt(2)] : seat;
    const game = {
      id: createGameId(),
      variantHash: variant.hash,
      whiteId: color === 'black' ? null : playerId,
      blackId: color === 'white' ? null : playerId,
      status: color === 'both' ? 'active' : 'open',
      timeControl,
      createdAt: now,
      startedAt: color === 'both' ? now : null,
      updatedAt: now,
    };
    await this.#storage.createGame(game);
    return this.get(game.id);
  }

  async get(id) {
    return this.#view(await this.#load(id));
  }

  async list(playerId) {
    const games = await this.#storage.listGames(playerId);
    return games.map((game) => ({
      id: game.id,
      variant: { hash: game.variantHash, name: game.variantName },
      players: {
        white: game.whiteId && { id: game.whiteId, name: game.whiteName },
        black: game.blackId && { id: game.blackId, name: game.blackName },
      },
      status: game.status,
      result: game.result,
      reason: game.reason,
      timeControl: game.timeControl,
      drawOffer: game.drawOffer,
      createdAt: game.createdAt,
      updatedAt: game.updatedAt,
      moveCount: game.moveCount,
    }));
  }

  /** Takes the open seat. The creator may take it too, to play both sides. */
  join(id, playerId) {
    return this.#change(id, async (game) => {
      if (game.status !== 'open') throw new HttpError(409, 'This game already has two players.');
      const now = Date.now();
      const seat = game.whiteId ? 'blackId' : 'whiteId';
      await this.#storage.updateGame(id, { [seat]: playerId, status: 'active', startedAt: now, updatedAt: now });
      return { type: 'joined', by: seat === 'whiteId' ? 'white' : 'black' };
    });
  }

  act(id, playerId, action) {
    return this.#change(id, async (game) => {
      const seats = COLORS.filter((color) => game[`${color}Id`] === playerId);
      if (seats.length === 0) throw new HttpError(403, 'You are not a player in this game.');
      if (game.status === 'finished') throw new HttpError(409, 'This game is over.');
      if (action.type === 'cancel') {
        if (game.status !== 'open') throw new HttpError(409, 'This game has started; resign instead.');
        return this.#finish(game, { result: '*', reason: 'cancelled' }, seats[0]);
      }
      if (game.status !== 'active') throw new HttpError(409, 'Waiting for an opponent to join.');

      const turn = game.moves.length % 2 === 0 ? 'white' : 'black';
      const self = seats.length === 2 ? turn : seats[0];
      switch (action.type) {
        case 'move':
          return this.#move(game, seats, turn, action);
        case 'resign':
          return this.#finish(game, { result: winFor(opposite(self)), reason: 'resignation' }, self);
        case 'draw-offer':
          if (seats.length === 2) return this.#finish(game, { result: DRAW, reason: 'agreement' }, self);
          if (game.drawOffer === opposite(self)) {
            return this.#finish(game, { result: DRAW, reason: 'agreement' }, self);
          }
          if (game.drawOffer === self) throw new HttpError(409, 'You have already offered a draw.');
          await this.#storage.updateGame(id, { drawOffer: self, updatedAt: Date.now() });
          return { type: 'draw-offered', by: self };
        case 'draw-accept':
          if (game.drawOffer !== opposite(self)) throw new HttpError(409, 'There is no draw offer to accept.');
          return this.#finish(game, { result: DRAW, reason: 'agreement' }, self);
        case 'draw-decline':
          if (!game.drawOffer) throw new HttpError(409, 'There is no draw offer.');
          await this.#storage.updateGame(id, { drawOffer: null, updatedAt: Date.now() });
          return { type: game.drawOffer === self ? 'draw-withdrawn' : 'draw-declined', by: self };
        case 'draw-claim': {
          const variant = await this.#variant(game.variantHash);
          if (!canClaimRepetition(variant, await this.#timeline(game))) {
            throw new HttpError(409, 'This position has not been repeated often enough to claim a draw.');
          }
          return this.#finish(game, { result: DRAW, reason: 'repetition' }, self);
        }
        default:
          throw new HttpError(400, 'Unknown action.');
      }
    });
  }

  async variantDefinition(hash) {
    const definition = await this.#storage.getVariant(hash);
    if (!definition) throw new HttpError(404, 'Unknown variant.');
    return definition;
  }

  async #move(game, seats, turn, { move, ply }) {
    if (!seats.includes(turn)) throw new HttpError(409, 'It is not your turn.');
    if (ply !== game.moves.length) throw new HttpError(409, 'The game has moved on. Check the board and try again.');
    if (typeof move !== 'string') throw new HttpError(400, 'A move is required.');

    const variant = await this.#variant(game.variantHash);
    let timeline;
    try {
      timeline = extendTimeline(variant, await this.#timeline(game), move);
    } catch (error) {
      if (error.name === 'IllegalMoveError') throw new HttpError(422, error.message);
      throw error;
    }

    const now = Date.now();
    const changes = { updatedAt: now };
    // Making a move answers the opponent's draw offer with a "no".
    if (game.drawOffer === opposite(turn)) changes.drawOffer = null;
    if (timeline.outcome) {
      Object.assign(changes, timeline.outcome, { status: 'finished', endedAt: now, drawOffer: null });
    }
    await this.#storage.appendMove(game.id, ply, move, now, changes);
    this.#remember(game.id, timeline);
    return {
      type: timeline.outcome ? 'finished' : 'moved',
      by: turn,
      notation: timeline.entries.at(-1).notation,
      check: timeline.entries.at(-1).checked.length > 0,
    };
  }

  async #finish(game, { result, reason }, by) {
    const now = Date.now();
    await this.#storage.updateGame(game.id, {
      status: 'finished',
      result,
      reason,
      drawOffer: null,
      endedAt: now,
      updatedAt: now,
    });
    return { type: 'finished', by };
  }

  /** Runs `work` on the game after any earlier change to it, then announces the result. */
  #change(id, work) {
    return this.#enqueue(id, async () => {
      await this.#expire(id);
      const event = await work(await this.#load(id));
      return this.#announce(id, event);
    });
  }

  #enqueue(id, task) {
    const queued = (this.#queues.get(id) ?? Promise.resolve()).then(task);
    const settled = queued.catch(() => {}).then(() => {
      if (this.#queues.get(id) === settled) this.#queues.delete(id);
    });
    this.#queues.set(id, settled);
    return queued;
  }

  async #announce(id, event) {
    const game = await this.#load(id);
    this.#schedule(game);
    const view = await this.#view(game);
    this.#onChange(view, event);
    return view;
  }

  /** Ends the game if the player to move has run out of time. */
  async #expire(id) {
    const game = await this.#load(id);
    const times = game.moves.map((move) => move.at);
    const end = game.status === 'active' ? deadline(game.timeControl, times) : null;
    if (end === null || Date.now() < end) return false;
    const winner = timeoutWinner(times);
    await this.#announce(id, await this.#finish(game, { result: winFor(winner), reason: 'timeout' }, winner));
    return true;
  }

  #schedule(game) {
    clearTimeout(this.#timers.get(game.id));
    this.#timers.delete(game.id);
    if (game.status !== 'active') return;
    const end = deadline(game.timeControl, game.moves.map((move) => move.at));
    if (end === null) return;
    const delay = Math.min(Math.max(end - Date.now(), 0), MAX_TIMER);
    const timer = setTimeout(() => {
      this.#enqueue(game.id, async () => {
        if (!(await this.#expire(game.id))) this.#schedule(await this.#load(game.id));
      }).catch((error) => console.error(`Clock check failed for ${game.id}:`, error));
    }, delay);
    timer.unref();
    this.#timers.set(game.id, timer);
  }

  async #load(id) {
    const game = await this.#storage.getGame(id);
    if (!game) throw new HttpError(404, 'There is no game with that ID.');
    return game;
  }

  async #variant(hash) {
    if (!this.#variants.has(hash)) {
      this.#variants.set(hash, compileVariant(await this.variantDefinition(hash)));
    }
    return this.#variants.get(hash);
  }

  async #timeline(game) {
    const cached = this.#timelines.get(game.id);
    if (cached && cached.entries.length === game.moves.length + 1) return cached;
    const variant = await this.#variant(game.variantHash);
    return createTimeline(variant, game.moves.map((move) => move.move));
  }

  #remember(id, timeline) {
    this.#timelines.delete(id);
    if (!timeline.outcome) this.#timelines.set(id, timeline);
    if (this.#timelines.size > MAX_CACHED_TIMELINES) {
      this.#timelines.delete(this.#timelines.keys().next().value);
    }
  }

  async #view(game) {
    const player = (id) => (id ? this.#storage.getPlayer(id) : null);
    const [white, black, variant] = await Promise.all([
      player(game.whiteId),
      player(game.blackId),
      this.#variant(game.variantHash),
    ]);
    return {
      id: game.id,
      variant: { hash: game.variantHash, id: variant.id, name: variant.name },
      players: { white, black },
      status: game.status,
      result: game.result,
      reason: game.reason,
      timeControl: game.timeControl,
      drawOffer: game.drawOffer,
      createdAt: game.createdAt,
      startedAt: game.startedAt,
      endedAt: game.endedAt,
      updatedAt: game.updatedAt,
      moves: game.moves,
      serverTime: Date.now(),
    };
  }
}
