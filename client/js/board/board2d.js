/**
 * The two-dimensional board: every level as a grid of buttons.
 *
 * Both boards share this interface:
 *   callbacks  onCell(index | null), onDragStart(index), onDrop(from, to),
 *              canDrag(index), describe(piece), cursorFor(index), which returns the
 *              CSS cursor that shows whether a click there can lead to a move
 *   update()   { position, selected, targets, lastMove, checked, flipped, coloring }
 *              where targets maps a cell index to { capture, playable }
 *
 * The board is one tab stop. Arrow keys move within a level, and Page Up and Page
 * Down move between levels.
 */
import { cellName, contains, fileName, levelName, rankName, toIndex, toPoint } from '../../shared/coords.js';
import { h } from '../lib/dom.js';
import { pieceIcon } from '../lib/pieces.js';
import { cellShade } from './shading.js';

const DRAG_THRESHOLD = 6;
const LEVEL_GAP = 14;
const MIN_CELL = 26;
const MAX_CELL = 88;
// Room each level needs beyond its cells: the rank gutter, and the heading with the file letters.
const GUTTER = 18;
const HEADING = 42;

export class Board2D {
  #variant;
  #callbacks;
  #cells = [];
  #flipped = null;
  #focused = 0;
  #state = null;
  #drag = null;
  #ignoreClick = false;
  #observer;

  constructor({ variant, callbacks }) {
    this.#variant = variant;
    this.#callbacks = callbacks;
    this.element = h('div', { class: 'board2d' });
    this.element.addEventListener('keydown', (event) => this.#keyDown(event));
    this.element.addEventListener('click', (event) => this.#click(event));
    this.element.addEventListener('pointerdown', (event) => this.#pointerDown(event));
    this.element.addEventListener('pointermove', (event) => this.#pointerMove(event));
    this.element.addEventListener('pointerup', (event) => this.#pointerUp(event));
    this.element.addEventListener('pointercancel', () => this.#endDrag());
    this.element.addEventListener('focusin', ({ target }) => {
      if (target.dataset.cell) this.#setFocusable(Number(target.dataset.cell));
    });
    this.#observer = new ResizeObserver(() => this.#fit());
    this.#observer.observe(this.element);
  }

  destroy() {
    this.#endDrag();
    this.#observer.disconnect();
  }

  update(state) {
    this.#state = state;
    if (state.flipped !== this.#flipped) this.#build(state.flipped);
    this.#cells.forEach((cell, index) => this.#paint(cell, index));
  }

  #build(flipped) {
    const { board } = this.#variant;
    this.#flipped = flipped;
    this.#cells = [];
    const order = (length, reversed) => {
      const list = [...Array(length).keys()];
      return reversed ? list.reverse() : list;
    };
    const files = order(board.files, flipped);
    const ranks = order(board.ranks, !flipped);

    const levels = order(board.levels, true).map((z) => {
      const rows = ranks.map((y) =>
        h('div', { role: 'row', class: 'row' },
          h('span', { class: 'coordinate', 'aria-hidden': 'true' }, rankName(y)),
          files.map((x) => {
            const index = toIndex(board, x, y, z);
            const button = h('button', { type: 'button', class: 'cell', 'data-cell': index, tabindex: -1 });
            this.#cells[index] = button;
            return h('div', { role: 'gridcell' }, button);
          }),
        ));
      const heading = `Level ${levelName(z)}`;
      return h('section', { class: 'level' },
        h('h3', { 'aria-hidden': 'true' }, heading),
        h('div', { role: 'grid', 'aria-label': heading }, rows),
        h('div', { class: 'files', 'aria-hidden': 'true' }, files.map((x) => h('span', { class: 'coordinate' }, fileName(x)))),
      );
    });
    this.element.style.setProperty('--files', board.files);
    this.element.replaceChildren(...levels);
    this.#setFocusable(this.#focused);
    this.#fit();
  }

  #paint(cell, index) {
    const { board } = this.#variant;
    const { position, selected, targets, lastMove, checked, coloring } = this.#state;
    const piece = position.cells[index];
    const target = targets.get(index);
    const isLast = index === lastMove?.from || index === lastMove?.to;
    const inCheck = checked.includes(index);

    const classes = ['cell', `shade-${cellShade(board, index, coloring)}`];
    if (index === selected) classes.push('selected');
    if (target) classes.push(target.capture ? 'capture' : 'move', target.playable ? 'playable' : 'preview');
    if (isLast) classes.push('last');
    if (inCheck) classes.push('check');
    if (this.#callbacks.canDrag(index)) classes.push('draggable');
    cell.className = classes.join(' ');
    cell.style.cursor = this.#callbacks.cursorFor(index);

    const label = [
      cellName(board, index),
      piece ? this.#callbacks.describe(piece) : 'empty',
      inCheck && 'in check',
      index === selected && 'selected',
      target && (target.playable ? 'available' : 'possible') + (target.capture ? ' capture' : ' move'),
      isLast && (index === lastMove.from ? 'last move from here' : 'last move to here'),
    ];
    cell.setAttribute('aria-label', label.filter(Boolean).join(', '));

    if (cell.dataset.piece !== (piece ?? '')) {
      cell.dataset.piece = piece ?? '';
      cell.replaceChildren(...(piece ? [pieceIcon(this.#variant, piece)] : []));
    }
  }

  /** Picks the number of columns that gives the largest cells for the space available. */
  #fit() {
    const { files, ranks, levels } = this.#variant.board;
    const width = this.element.clientWidth;
    if (width === 0) return;
    const limited = getComputedStyle(this.element).getPropertyValue('--fit-height').trim() === '1';
    const height = limited ? this.element.parentElement.clientHeight : innerHeight * 1.1;
    let best = { size: 0, columns: 1 };
    for (let columns = 1; columns <= levels; columns++) {
      const rows = Math.ceil(levels / columns);
      const byWidth = ((width - LEVEL_GAP * (columns - 1)) / columns - GUTTER) / files;
      const byHeight = ((height - LEVEL_GAP * (rows - 1)) / rows - HEADING) / ranks;
      // A page that scrolls may exceed the height rather than make cells too small to tap.
      const usable = limited ? byHeight : Math.max(byHeight, Math.min(byWidth, MIN_CELL));
      const size = Math.floor(Math.min(byWidth, usable, MAX_CELL));
      if (size > best.size) best = { size, columns };
    }
    this.element.style.setProperty('--cell', `${best.size}px`);
    this.element.style.setProperty('--columns', best.columns);
  }

  #setFocusable(index) {
    this.#cells[this.#focused]?.setAttribute('tabindex', -1);
    this.#focused = index;
    this.#cells[index]?.setAttribute('tabindex', 0);
  }

  #keyDown(event) {
    const { board } = this.#variant;
    const { x, y, z } = toPoint(board, this.#focused);
    const forward = this.#flipped ? -1 : 1;
    const steps = {
      ArrowLeft: [-forward, 0, 0],
      ArrowRight: [forward, 0, 0],
      ArrowUp: [0, forward, 0],
      ArrowDown: [0, -forward, 0],
      PageUp: [0, 0, 1],
      PageDown: [0, 0, -1],
    };
    if (event.key === 'Escape') {
      this.#endDrag();
      this.#callbacks.onCell(null);
      return;
    }
    const step = steps[event.key];
    if (!step || event.ctrlKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    const next = [x + step[0], y + step[1], z + step[2]];
    if (contains(board, ...next)) this.#cells[toIndex(board, ...next)].focus();
  }

  #click(event) {
    if (this.#ignoreClick) {
      this.#ignoreClick = false;
      return;
    }
    const cell = event.target.closest('[data-cell]');
    this.#callbacks.onCell(cell ? Number(cell.dataset.cell) : null);
  }

  #pointerDown(event) {
    this.#ignoreClick = false;
    const cell = event.target.closest('[data-cell]');
    if (!cell || event.button !== 0 || !event.isPrimary) return;
    const from = Number(cell.dataset.cell);
    if (!this.#callbacks.canDrag(from)) return;
    this.#drag = { from, id: event.pointerId, x: event.clientX, y: event.clientY, ghost: null, over: null };
  }

  #pointerMove(event) {
    const drag = this.#drag;
    if (!drag || event.pointerId !== drag.id) return;
    if (!drag.ghost) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_THRESHOLD) return;
      this.element.setPointerCapture(event.pointerId);
      const piece = this.#state.position.cells[drag.from];
      drag.ghost = h('div', { class: 'ghost' }, pieceIcon(this.#variant, piece));
      drag.ghost.style.setProperty('--cell', this.element.style.getPropertyValue('--cell'));
      document.body.append(drag.ghost);
      this.#callbacks.onDragStart(drag.from);
      this.#cells[drag.from].classList.add('lifted');
    }
    drag.ghost.style.transform = `translate(${event.clientX}px, ${event.clientY}px) translate(-50%, -50%)`;
    const cell = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-cell]') ?? null;
    if (cell !== drag.over) {
      drag.over?.classList.remove('over');
      cell?.classList.add('over');
      drag.over = cell;
    }
    const over = cell ? Number(cell.dataset.cell) : null;
    const allowed = over === drag.from || this.#state.targets.get(over)?.playable;
    document.documentElement.dataset.dragging = allowed ? 'allowed' : 'refused';
  }

  #pointerUp(event) {
    const drag = this.#drag;
    if (!drag || event.pointerId !== drag.id) return;
    this.#endDrag();
    if (!drag.ghost) return;
    this.#ignoreClick = true;
    setTimeout(() => { this.#ignoreClick = false; });
    if (drag.over) this.#callbacks.onDrop(drag.from, Number(drag.over.dataset.cell));
  }

  #endDrag() {
    const drag = this.#drag;
    this.#drag = null;
    if (drag) delete document.documentElement.dataset.dragging;
    drag?.ghost?.remove();
    drag?.over?.classList.remove('over');
    if (drag) this.#cells[drag.from]?.classList.remove('lifted');
  }
}
