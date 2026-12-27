/**
 * The game view: board, players, status, moves, history and all game actions.
 *
 * One GameView exists per opened game. #render() refreshes every part from the
 * current game, timeline and selection, so any change can simply call it.
 */
import { remainingTime } from '../../shared/clock.js';
import { cellName, parseCell } from '../../shared/coords.js';
import { legalMovesFrom } from '../../shared/engine.js';
import { THIN_SPACE, canClaimRepetition, createTimeline, encodeMove, extendTimeline } from '../../shared/game.js';
import { COLORS, colorOf, opposite } from '../../shared/variant.js';
import { Board2D } from '../board/board2d.js';
import { Board3D } from '../board/board3d.js';
import { api } from '../lib/api.js';
import { confirmDialog, copyText, field, h, openDialog, promptDialog, toast } from '../lib/dom.js';
import {
  capitalize, clockText, dateTime, eventText, outcomeFor, outcomeText, pieceName, playerName, scoreText,
} from '../lib/format.js';
import { live } from '../lib/live.js';
import { pieceIcon, playerIdIcon } from '../lib/pieces.js';
import { qrSvg } from '../lib/qr.js';
import { seatsOf, store } from '../lib/store.js';

const WIDE = matchMedia('(min-width: 60rem)');
const MAX_CLOCK_DISPLAY_LAG = 250;

const gameLink = (id) => new URL(`#/game/${id}`, document.baseURI).href;

export async function openGame(root, { id }) {
  const game = await api('GET', `games/${id}`);
  const variant = await store.variant(game.variant.hash);
  store.watchGame(game);
  store.rememberGame(game.id);
  const view = new GameView(root, game, variant);
  return { title: view.title, variantHash: game.variant.hash, destroy: () => view.destroy() };
}

class GameView {
  #game;
  #variant;
  #timeline;
  #ply;
  #selected = null;
  #targets = new Map();
  #movable = new Set();
  #movableKey = '';
  #flipped;
  #sending = false;
  #clockOffset = 0;
  #boards = {};
  #parts = {};
  #cleanup = [];
  #formKey = '';
  #announced = '';

  constructor(root, game, variant) {
    this.#variant = variant;
    this.#game = game;
    this.#clockOffset = game.serverTime - Date.now();
    this.#timeline = createTimeline(variant, game.moves.map((move) => move.move));
    this.#ply = this.#lastPly;
    this.#flipped = this.#seats.length === 1 && this.#seats[0] === 'black';
    this.#build(root);
    this.#showBoards();
    this.#render();

    live.watch(game.id);
    this.#on(live, 'game', ({ detail }) => {
      if (detail.game.id === game.id) this.#receive(detail.game, detail.event);
    });
    this.#on(live, 'connected', () => this.#reload());
    this.#on(live, 'status', () => this.#renderStatus());
    this.#on(WIDE, 'change', () => this.#showBoards());
    this.#on(store, 'preferences', () => this.#render());
    const timer = setInterval(() => this.#renderClocks(), MAX_CLOCK_DISPLAY_LAG);
    this.#cleanup.push(() => clearInterval(timer));
  }

  get title() {
    const { white, black } = this.#game.players;
    if (white && white.id === black?.id) return `${playerName(white)} on both sides`;
    if (!white || !black) return `Game started by ${playerName(white ?? black)}`;
    return `${playerName(white)} against ${playerName(black)}`;
  }

  get #seats() {
    return seatsOf(this.#game, store.me.id);
  }

  get #lastPly() {
    return this.#timeline.entries.length - 1;
  }

  get #entry() {
    return this.#timeline.entries[this.#ply];
  }

  get #turn() {
    return this.#timeline.entries.at(-1).position.turn;
  }

  /** Whether this player may move now, given that the latest position is on show. */
  get #canMove() {
    return (
      this.#game.status === 'active' && this.#ply === this.#lastPly && !this.#sending && this.#seats.includes(this.#turn)
    );
  }

  destroy() {
    for (const undo of this.#cleanup) undo();
    for (const board of Object.values(this.#boards)) board.destroy();
    live.watch(null);
  }

  #on(target, type, handler) {
    target.addEventListener(type, handler);
    this.#cleanup.push(() => target.removeEventListener(type, handler));
  }

  // Receiving changes

  async #reload() {
    try {
      this.#receive(await api('GET', `games/${this.#game.id}`), null);
    } catch (error) {
      if (error.status !== 0) toast(error.message, { error: true });
    }
  }

  #receive(game, event) {
    if (game.moves.length < this.#game.moves.length || game.updatedAt < this.#game.updatedAt) return;
    const wasActive = this.#game.status === 'active';
    const followed = this.#ply === this.#lastPly;
    this.#game = game;
    this.#clockOffset = game.serverTime - Date.now();
    for (const { move } of game.moves.slice(this.#lastPly)) {
      this.#timeline = extendTimeline(this.#variant, this.#timeline, move);
      this.#selected = null;
    }
    if (followed) this.#ply = this.#lastPly;
    this.#render();
    document.title = `${this.title} · Raumschach`;

    const mine = event && this.#seats.includes(event.by) && this.#seats.length === 1;
    if (event && !mine && event.type !== 'finished') this.#announce(event, eventText(game, event));
    if (wasActive && game.status === 'finished') this.#showResult();
  }

  /** Moves are reported in the status line, unless an earlier position is on show. */
  #announce({ type }, text) {
    if (type !== 'moved' || this.#ply !== this.#lastPly) {
      toast(text);
      return;
    }
    this.#announced = text;
    this.#renderStatus();
  }

  #showResult() {
    const outcome = outcomeFor(this.#game, this.#seats);
    const titles = { won: 'You won', lost: 'You lost', draw: 'The game is a draw' };
    openDialog({
      title: titles[outcome] ?? 'Game over',
      body: h('p', {}, `${outcomeText(this.#game)}. You can still step through the moves of this game.`),
    });
  }

  // Selecting and moving

  #select(cell) {
    this.#selected = cell !== null && this.#entry.position.cells[cell] ? cell : null;
    this.#render();
  }

  #updateTargets() {
    const { position: current } = this.#entry;
    const key = [this.#ply, this.#canMove].join();
    if (key !== this.#movableKey) {
      this.#movableKey = key;
      this.#movable = new Set([...current.cells.keys()].filter(
        (cell) => this.#isMovable(cell) && legalMovesFrom(this.#variant, current, cell).length > 0,
      ));
    }
    this.#targets = new Map();
    if (this.#selected === null) return;
    const { position } = this.#entry;
    const playable = this.#isMovable(this.#selected);
    for (const move of legalMovesFrom(this.#variant, position, this.#selected)) {
      this.#targets.set(move.to, { capture: move.captured !== null, playable });
    }
  }

  #isMovable(cell) {
    const piece = this.#entry.position.cells[cell];
    return piece !== null && this.#canMove && colorOf(piece) === this.#turn;
  }

  /** Shows whether choosing a cell can lead to a move now, or only to a look at possible moves. */
  #cursorFor(cell) {
    if (cell === null) return 'default';
    if (this.#targets.get(cell)?.playable) return 'pointer';
    if (this.#movable.has(cell)) return 'grab';
    return this.#targets.has(cell) || this.#entry.position.cells[cell] ? 'not-allowed' : 'default';
  }

  #onCell(cell) {
    if (cell !== null && this.#targets.get(cell)?.playable) this.#play(this.#selected, cell);
    else this.#select(cell === this.#selected ? null : cell);
  }

  async #play(from, to, promotion = null) {
    const options = legalMovesFrom(this.#variant, this.#entry.position, from).filter((move) => move.to === to);
    if (options.length === 0 || !this.#isMovable(from)) return;
    let choice = options.find((move) => move.promotion === promotion);
    if (!choice) {
      const letter = await this.#askPromotion(options);
      if (!letter) return;
      choice = options.find((move) => move.promotion === letter);
    }
    const text = encodeMove(this.#variant, choice);
    if (store.preferences.confirmMoves) {
      const { board } = this.#variant;
      const what = `Move the ${pieceName(this.#variant, choice.piece)} from ${cellName(board, from)} to ${cellName(board, to)}?`;
      if (!(await confirmDialog('Confirm move', what, 'Move', 'primary'))) return;
    }
    await this.#act({ type: 'move', ply: this.#lastPly, move: text });
  }

  #askPromotion(options) {
    const color = colorOf(options[0].piece);
    let dialog;
    const buttons = options.map(({ promotion }) => {
      const piece = color === 'white' ? promotion : promotion.toLowerCase();
      return h('button', { type: 'button', class: 'promotion', onclick: (event) => event.target.closest('dialog').choose(promotion) },
        pieceIcon(this.#variant, piece), this.#variant.pieces[promotion].name);
    });
    dialog = openDialog({
      title: 'Promote to',
      body: h('div', { class: 'promotions' }, buttons),
      actions: [{ label: 'Go back', value: null }],
    });
    return dialog;
  }

  async #act(action) {
    if (this.#sending) return;
    this.#sending = true;
    this.#renderStatus();
    try {
      const game = await api('POST', `games/${this.#game.id}/actions`, action);
      this.#sending = false;
      store.mergeGame(game);
      this.#announced = '';
      this.#receive(game, null);
    } catch (error) {
      this.#sending = false;
      toast(error.message, { error: true });
      if (error.status === 409) await this.#reload();
    }
    this.#render();
  }

  async #join() {
    if (store.me.name === null && this.#seats.length === 0 && !(await this.#askName())) return;
    try {
      const game = await api('POST', `games/${this.#game.id}/join`);
      store.mergeGame(game);
      store.unwatchGame(game.id);
      this.#receive(game, null);
      this.#flipped = this.#seats.length === 1 && this.#seats[0] === 'black';
      this.#render();
    } catch (error) {
      toast(error.message, { error: true });
      await this.#reload();
    }
  }

  /** Returns false if the player backs out of joining. */
  async #askName() {
    const name = await promptDialog({
      title: 'What should we call you?',
      message: 'Your opponent and anyone watching will see this name. You can change it later in Settings.',
      label: 'Display name',
      input: h('input', { type: 'text', maxlength: 40, autocomplete: 'nickname' }),
      submit: 'Save and join',
      skip: 'Join without a name',
    });
    if (name === null) return false;
    try {
      if (name) await store.setName(name);
      return true;
    } catch (error) {
      toast(error.message, { error: true });
      return false;
    }
  }

  // Page structure

  #build(root) {
    const parts = this.#parts;
    const viewButton = (value, label) =>
      h('button', { type: 'button', 'data-view': value, onclick: () => this.#setView(value) }, label);
    parts.views = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Board view' },
      viewButton('2d', '2D'), viewButton('3d', '3D'), viewButton('both', 'Both'));
    parts.boards = h('div', { class: 'boards' });
    parts.top = h('div', { class: 'player' });
    parts.bottom = h('div', { class: 'player' });
    parts.status = h('div', { class: 'status' });
    parts.statusText = h('p', { role: 'status' });
    parts.statusNote = h('p', { class: 'hint' });
    parts.status.append(parts.statusText, parts.statusNote);
    parts.invite = h('section', { class: 'card invite', hidden: true });
    parts.actions = h('div', { class: 'actions', role: 'group', 'aria-label': 'Game actions' });
    parts.form = this.#buildMoveForm();
    parts.historyList = h('ol', { class: 'history' });
    parts.historyNav = this.#buildHistoryNav();
    parts.details = h('dl', { class: 'details' });
    parts.title = h('h1', { tabindex: -1 });

    root.replaceChildren(h('div', { class: 'game' },
      h('div', { class: 'game-head' },
        parts.title,
        h('div', { class: 'toolbar' },
          parts.views,
          h('button', { type: 'button', class: 'button', onclick: () => { this.#flipped = !this.#flipped; this.#render(); } }, 'Flip'),
          h('button', { type: 'button', class: 'button', onclick: () => this.#share() }, 'Share'),
        )),
      h('div', { class: 'game-status' }, parts.status, parts.invite),
      h('section', { class: 'board-pane', 'aria-label': 'Board' }, parts.top, parts.boards, parts.bottom),
      h('div', { class: 'side' },
        parts.historyNav,
        this.#panel('move', 'Make a move', parts.form),
        h('section', { class: 'card' }, h('h2', {}, 'Actions'), parts.actions),
        this.#panel('moves', 'Moves', parts.historyList),
        this.#panel('details', 'Game details', parts.details),
      )));
  }

  /** A section that can be collapsed. Which ones are open is remembered between games. */
  #panel(name, title, content) {
    return h('details', {
      class: 'card',
      open: store.preferences.openPanels.includes(name),
      ontoggle: ({ target }) => {
        const others = store.preferences.openPanels.filter((other) => other !== name);
        store.setPreference('openPanels', target.open ? [...others, name] : others);
        if (target.open && name === 'moves') this.#showCurrentMove();
      },
    }, h('summary', {}, h('h2', {}, title)), content);
  }

  #buildMoveForm() {
    const parts = this.#parts;
    parts.piece = h('select', { onchange: () => this.#select(this.#readCell(parts.piece)) });
    parts.target = h('select', { onchange: () => this.#renderPromotionChoice() });
    parts.promotion = h('select', {});
    parts.promotionField = field('Promote to', parts.promotion);
    parts.submit = h('button', { type: 'submit', class: 'button primary' }, 'Move');
    parts.formNote = h('p', { class: 'hint' });
    return h('form', {
      class: 'move-form',
      onsubmit: (event) => {
        event.preventDefault();
        const to = this.#readCell(parts.target);
        if (this.#selected === null || to === null) return;
        this.#play(this.#selected, to, parts.promotionField.hidden ? null : parts.promotion.value);
      },
    }, field('Piece', parts.piece), field('To', parts.target), parts.promotionField, parts.submit, parts.formNote);
  }

  #readCell = (select) => (select.value ? parseCell(this.#variant.board, select.value) : null);

  #buildHistoryNav() {
    const button = (name, label, symbol, target) => {
      this.#parts[name] = h('button', {
        type: 'button', class: 'button', 'aria-label': label, title: label, onclick: () => this.#goTo(target()),
      }, symbol);
      return this.#parts[name];
    };
    this.#parts.position = h('span', { class: 'position' });
    return h('nav', { class: 'history-nav', 'aria-label': 'Step through moves' },
      button('first', 'Go to start', '⏮', () => 0),
      button('back', 'Previous move', '◀', () => this.#ply - 1),
      this.#parts.position,
      button('forward', 'Next move', '▶', () => this.#ply + 1),
      button('latest', 'Go to latest move', '⏭', () => this.#lastPly));
  }

  #goTo(ply) {
    this.#ply = Math.min(this.#lastPly, Math.max(0, ply));
    this.#selected = null;
    this.#announced = '';
    this.#render();
  }

  #setView(view) {
    store.view = view;
    this.#showBoards();
    this.#render();
  }

  #showBoards() {
    const view = store.view === 'both' && !WIDE.matches ? '2d' : store.view;
    const wanted = view === 'both' ? ['2d', '3d'] : [view];
    const callbacks = {
      onCell: (cell) => this.#onCell(cell),
      onDragStart: (cell) => this.#select(cell),
      onDrop: (from, to) => { if (this.#targets.get(to)?.playable) this.#play(from, to); },
      canDrag: (cell) => this.#movable.has(cell),
      cursorFor: (cell) => this.#cursorFor(cell),
      onGap: (gap) => store.setPreference('levelGap', gap),
      describe: (piece) => pieceName(this.#variant, piece),
    };
    for (const name of ['2d', '3d']) {
      if (this.#boards[name] && !wanted.includes(name)) {
        this.#boards[name].destroy();
        delete this.#boards[name];
      } else if (!this.#boards[name] && wanted.includes(name)) {
        this.#boards[name] = name === '2d'
          ? new Board2D({ variant: this.#variant, callbacks })
          : new Board3D({ variant: this.#variant, gap: store.preferences.levelGap, callbacks });
      }
    }
    this.#parts.boards.replaceChildren(...wanted.map((name) => h('div', { class: 'board-frame' }, this.#boards[name].element)));
    this.#parts.boards.dataset.view = view;
    for (const button of this.#parts.views.children) button.setAttribute('aria-pressed', button.dataset.view === view);
    this.#renderBoards();
  }

  // Rendering

  #render() {
    this.#updateTargets();
    this.#parts.title.textContent = this.title;
    this.#renderBoards();
    this.#renderPlayers();
    this.#renderStatus();
    this.#renderInvite();
    this.#renderMoveForm();
    this.#renderHistory();
    this.#renderActions();
    this.#renderDetails();
    this.#renderClocks();
  }

  #renderBoards() {
    const { position, move, checked } = this.#entry;
    for (const board of Object.values(this.#boards)) {
      board.update({
        position,
        checked,
        lastMove: move,
        selected: this.#selected,
        targets: this.#targets,
        flipped: this.#flipped,
        coloring: store.preferences.coloring,
      });
    }
  }

  #renderPlayers() {
    const lower = this.#flipped ? 'black' : 'white';
    this.#renderPlayer(this.#parts.top, opposite(lower));
    this.#renderPlayer(this.#parts.bottom, lower);
  }

  #renderPlayer(element, color) {
    const player = this.#game.players[color];
    const captured = this.#timeline.entries
      .slice(1, this.#ply + 1)
      .map((entry) => entry.move.captured)
      .filter((piece) => piece && colorOf(piece) !== color);
    const names = captured.map((piece) => pieceName(this.#variant, piece)).join(', ');
    element.classList.toggle('to-move', this.#game.status === 'active' && this.#turn === color);
    const parts = [
      h('span', { class: `swatch ${color}`, 'aria-hidden': 'true' }),
      h('span', { class: 'who' },
        h('span', { class: 'name' }, playerName(player)),
        ` (${capitalize(color)}${player?.id === store.me.id ? ', you' : ''})`),
      player && h('button', {
        type: 'button', class: 'player-id', title: 'Player ID', 'aria-label': `Player ID of ${playerName(player)}`,
        onclick: () => this.#showPlayer(player),
      }, playerIdIcon()),
      h('span', { class: 'captured', role: 'img', 'aria-label': names ? `Captured: ${names}` : 'No captures' },
        captured.map((piece) => h('span', { title: capitalize(pieceName(this.#variant, piece)) }, pieceIcon(this.#variant, piece)))),
      this.#game.timeControl && h('span', { class: 'clock', 'data-clock': color, role: 'timer', 'aria-label': `${capitalize(color)} time left` }),
    ];
    element.replaceChildren(...parts.filter(Boolean));
  }

  #showPlayer(player) {
    openDialog({
      title: playerName(player),
      body: [
        h('p', { class: 'fingerprint' }, player.id),
        h('p', {},
          'Anyone can choose any display name, but this ID belongs to one player only. To be sure who you are playing, ' +
          'ask your opponent to read you the ID shown on their Settings page.'),
      ],
    });
  }

  #renderClocks() {
    if (!this.#game.timeControl) return;
    const now = this.#game.endedAt ?? Date.now() + this.#clockOffset;
    const remaining = remainingTime(this.#game.timeControl, this.#game.moves.map((move) => move.at), now);
    for (const color of COLORS) {
      const element = this.#parts.top.parentElement.querySelector(`[data-clock="${color}"]`);
      const text = clockText(remaining[color]);
      if (element && element.textContent !== text) element.textContent = text;
      element?.classList.toggle('low', remaining[color] < 30_000);
    }
  }

  #statusText() {
    const game = this.#game;
    if (game.status === 'finished') {
      const outcome = outcomeFor(game, this.#seats);
      const suffix = { won: ' You won!', lost: ' You lost.' }[outcome] ?? '';
      return `${outcomeText(game)}.${suffix}`;
    }
    if (game.status === 'open') return this.#seats.length > 0 ? 'Waiting for an opponent.' : 'This game needs another player.';
    const check = this.#timeline.entries.at(-1).checked.length > 0 ? ' Check!' : '';
    const whose = this.#seats.length === 1 ? (this.#seats[0] === this.#turn ? 'Your move.' : "Your opponent's move.") : '';
    return [this.#announced.replace(' Check!', ''), `${capitalize(this.#turn)} to move.`, whose].filter(Boolean).join(' ') + check;
  }

  #renderStatus() {
    const { status, statusText, statusNote } = this.#parts;
    const text = this.#sending ? 'Sending…' : this.#statusText();
    if (statusText.textContent !== text) statusText.textContent = text;
    const outcome = outcomeFor(this.#game, this.#seats);
    const checked = this.#game.status === 'active' && this.#timeline.entries.at(-1).checked.length > 0;
    status.className = `status ${outcome ?? ''} ${checked ? 'check' : ''}`;

    const notes = [];
    if (!live.online) notes.push('Reconnecting to the server…');
    if (this.#ply !== this.#lastPly) notes.push('You are looking at an earlier position. Go to the latest move to play.');
    if (this.#selected !== null) notes.push(this.#describeSelection());
    if (this.#game.drawOffer && this.#seats.length === 1) {
      notes.push(this.#seats.includes(this.#game.drawOffer) ? 'You have offered a draw.' : 'Your opponent offers a draw.');
    }
    statusNote.textContent = notes.join(' ');
  }

  #describeSelection() {
    const piece = this.#entry.position.cells[this.#selected];
    const count = this.#targets.size;
    const where = `${capitalize(pieceName(this.#variant, piece))} on ${cellName(this.#variant.board, this.#selected)}`;
    const verb = this.#isMovable(this.#selected) ? 'can move to' : 'could move to';
    return count === 0 ? `${where} has no legal moves.` : `${where} ${verb} ${count} ${count === 1 ? 'cell' : 'cells'}.`;
  }

  #renderInvite() {
    const { invite } = this.#parts;
    const { status, id, players } = this.#game;
    invite.hidden = status !== 'open';
    if (invite.hidden) return;
    const openColor = capitalize(players.white ? 'black' : 'white');
    const joinButton = (label, kind) =>
      h('button', { type: 'button', class: `button ${kind}`, onclick: () => this.#join() }, label);
    if (this.#seats.length > 0) {
      invite.replaceChildren(
        h('h2', {}, 'Invite your opponent'),
        h('p', {}, `Send this link or code to a friend. The first person to join plays ${openColor}.`),
        this.#shareContent(),
        h('div', { class: 'button-row' }, joinButton(`Play ${openColor} yourself`, '')),
      );
    } else {
      const creator = playerName(players.white ?? players.black);
      invite.replaceChildren(
        h('h2', {}, `Play against ${creator}?`),
        h('p', {}, `${openColor} is free in game ${id}. You can also just stay and watch.`),
        h('div', { class: 'button-row' }, joinButton(`Join as ${openColor}`, 'primary')),
      );
    }
  }

  #shareContent() {
    const { id } = this.#game;
    const link = gameLink(id);
    return h('div', { class: 'share' },
      qrSvg(link, `QR code for the link to game ${id}`),
      h('div', {},
        h('p', {}, 'Game ID: ', h('strong', { class: 'code' }, id)),
        h('div', { class: 'button-row' },
          h('button', { type: 'button', class: 'button primary', onclick: () => copyText(link, 'Link') }, 'Copy link'),
          h('button', { type: 'button', class: 'button', onclick: () => copyText(id, 'Game ID') }, 'Copy ID'),
          navigator.share && h('button', {
            type: 'button', class: 'button', onclick: () => navigator.share({ title: 'Raumschach', url: link }).catch(() => {}),
          }, 'Send…'),
        )));
  }

  #share() {
    openDialog({
      title: 'Share this game',
      body: [h('p', {}, 'Anyone with this link can watch the game.'), this.#shareContent()],
    });
  }

  #renderMoveForm() {
    const { piece, target, submit, formNote } = this.#parts;
    const { cells } = this.#entry.position;
    const { board } = this.#variant;
    // Rebuilding the lists would close them while in use, so they change only when needed.
    const key = [this.#ply, this.#canMove, this.#selected].join();
    if (key !== this.#formKey) {
      this.#formKey = key;
      const movable = [...this.#movable];
      const name = (cell) => `${this.#variant.pieces[cells[cell].toUpperCase()].name} ${cellName(board, cell)}`;
      const option = (value, text) => h('option', { value }, text);
      piece.replaceChildren(option('', 'Choose a piece'), ...movable.map((cell) => option(cellName(board, cell), name(cell))));
      const chosen = this.#selected !== null && movable.includes(this.#selected);
      piece.value = chosen ? cellName(board, this.#selected) : '';
      const destinations = chosen ? [...this.#targets.keys()].sort((a, b) => a - b) : [];
      target.replaceChildren(option('', 'Choose a cell'), ...destinations.map((cell) => {
        const captured = cells[cell] && ` (captures ${this.#variant.pieces[cells[cell].toUpperCase()].name.toLowerCase()})`;
        return option(cellName(board, cell), cellName(board, cell) + (captured ?? ''));
      }));
      piece.disabled = !this.#canMove;
      target.disabled = !chosen;
    }
    submit.disabled = !this.#canMove;
    formNote.textContent = this.#canMove
      ? 'You can also choose or drag a piece on the board.'
      : 'Available when it is your turn. Choose any piece on the board to see where it could move.';
    this.#renderPromotionChoice();
  }

  #renderPromotionChoice() {
    const { target, promotion, promotionField } = this.#parts;
    const to = this.#readCell(target);
    const options = to === null || this.#selected === null
      ? []
      : legalMovesFrom(this.#variant, this.#entry.position, this.#selected)
          .filter((move) => move.to === to && move.promotion)
          .map((move) => move.promotion);
    promotionField.hidden = options.length === 0;
    promotion.replaceChildren(...options.map((letter) => h('option', { value: letter }, this.#variant.pieces[letter].name)));
  }

  #renderHistory() {
    const { historyList, first, back, forward, latest, position } = this.#parts;
    const entries = this.#timeline.entries.slice(1);
    const moveButton = (entry, ply) => entry && h('button', {
      type: 'button', class: 'history-move', 'aria-current': ply === this.#ply ? 'step' : null, onclick: () => this.#goTo(ply),
    }, this.#notation(entry.notation));
    const focusedPly = [...historyList.querySelectorAll('button')].indexOf(document.activeElement);
    const rows = [];
    for (let i = 0; i < entries.length; i += 2) {
      rows.push(h('li', {}, moveButton(entries[i], i + 1), moveButton(entries[i + 1], i + 2)));
    }
    if (this.#game.status === 'finished') rows.push(h('li', { class: 'note outcome' }, scoreText(this.#game)));
    historyList.replaceChildren(...(rows.length > 0 ? rows : [h('li', { class: 'note' }, 'No moves yet.')]));
    if (focusedPly >= 0) historyList.querySelectorAll('button')[focusedPly]?.focus();
    this.#showCurrentMove();

    // aria-disabled rather than disabled, so that focus is not lost at either end.
    const atStart = this.#ply === 0;
    const atEnd = this.#ply === this.#lastPly;
    for (const [button, off] of [[first, atStart], [back, atStart], [forward, atEnd], [latest, atEnd]]) {
      button.setAttribute('aria-disabled', off);
    }
    position.textContent = `Move ${this.#ply} of ${this.#lastPly}`;
  }

  /** Monospaced fonts give a thin space the full width of a letter, so it gets another font. */
  #notation(text) {
    const [letter, cells] = text.split(THIN_SPACE);
    return cells ? [letter, h('span', { class: 'thin-space' }, THIN_SPACE), cells] : text;
  }

  /** Scrolls the list of moves to the position on show, or to the outcome at the end of the game. */
  #showCurrentMove() {
    const { historyList } = this.#parts;
    const current = historyList.querySelector('[aria-current]');
    if (this.#ply === this.#lastPly) historyList.scrollTop = historyList.scrollHeight;
    else if (current) historyList.scrollTop = current.offsetTop - historyList.clientHeight / 2;
  }

  #renderActions() {
    const { status, drawOffer } = this.#game;
    const seats = this.#seats;
    const solo = seats.length === 2;
    const buttons = [];
    const add = (label, action, { kind = '', confirm = null } = {}) =>
      buttons.push(h('button', {
        type: 'button',
        class: `button ${kind}`,
        onclick: async () => {
          if (confirm && !(await confirmDialog(label, confirm, label))) return;
          await this.#act({ type: action });
        },
      }, label));

    if (seats.length > 0 && status === 'open') {
      add('Cancel game', 'cancel', { kind: 'danger', confirm: 'Nobody will be able to join this game any more.' });
    } else if (seats.length > 0 && status === 'active') {
      if (canClaimRepetition(this.#variant, this.#timeline)) add('Claim draw by repetition', 'draw-claim', { kind: 'primary' });
      if (solo) {
        add('End as a draw', 'draw-offer', { confirm: 'The game will end as a draw by agreement.' });
      } else if (!drawOffer) {
        add('Offer a draw', 'draw-offer');
      } else if (seats.includes(drawOffer)) {
        add('Withdraw draw offer', 'draw-decline');
      } else {
        add('Accept draw', 'draw-accept', { kind: 'primary' });
        add('Decline draw', 'draw-decline');
      }
      add(solo ? `Resign for ${capitalize(this.#turn)}` : 'Resign', 'resign', {
        kind: 'danger',
        confirm: solo ? `${capitalize(opposite(this.#turn))} will win the game.` : 'Your opponent will win the game.',
      });
    }
    this.#parts.actions.closest('section').hidden = buttons.length === 0;
    const labels = (list) => list.map((button) => button.textContent).join('|');
    if (labels([...this.#parts.actions.children]) !== labels(buttons)) this.#parts.actions.replaceChildren(...buttons);
  }

  #renderDetails() {
    const { id, variant, timeControl, createdAt, startedAt, endedAt, players, status } = this.#game;
    const rows = [
      ['Game ID', h('span', { class: 'code' }, id)],
      ['Rules', h('a', { href: `#/rules/${variant.hash}` }, variant.name)],
      ['Time control', timeControl?.name ?? 'No time limit'],
      ...COLORS.map((color) => [`${capitalize(color)} ID`, h('span', { class: 'code' }, players[color]?.id ?? 'Open seat')]),
      ['Created', dateTime(createdAt)],
      startedAt && ['Started', dateTime(startedAt)],
      endedAt && ['Ended', dateTime(endedAt)],
      ['Result', status === 'finished' ? `${outcomeText(this.#game)} (${this.#game.result})` : 'In progress'],
    ].filter(Boolean);
    this.#parts.details.replaceChildren(...rows.map(([term, value]) => h('div', {}, h('dt', {}, term), h('dd', {}, value))));
  }
}
