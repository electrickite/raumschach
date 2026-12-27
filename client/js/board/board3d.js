/**
 * The three-dimensional board: an orbiting camera around the stacked levels, with
 * picking, drag and drop, and coordinate labels drawn as HTML over the canvas.
 *
 * Takes the same callbacks and update() data as Board2D (see board2d.js). Frames
 * are drawn only when something changes.
 */
import { cellName, fileName, levelName, rankName, toPoint } from '../../shared/coords.js';
import { colorOf } from '../../shared/variant.js';
import { h } from '../lib/dom.js';
import { dot, lookAt, multiply, normalize, perspective, placement, project, rayBox } from './gl-math.js';
import { Renderer, parseMesh } from './gl-renderer.js';
import { cellShade } from './shading.js';
import { ringMesh, sphereMesh, tileMesh } from './shapes.js';

const MODELS = ['king', 'queen', 'rook', 'bishop', 'knight', 'unicorn', 'pawn'];
const FALLBACK_MODEL = 'pawn';
const FIELD_OF_VIEW = 0.6;
const PIECE_HEIGHT = { king: 1.34, queen: 1.13, rook: 0.71, bishop: 0.97, knight: 0.72, unicorn: 0.9, pawn: 0.65 };
const TILE_OPACITY = 0.46;
const DRAG_THRESHOLD = 6;
const HOME = { azimuth: -0.42, elevation: 0.42, zoom: 1 };
const ZOOM_LIMITS = [0.6, 4];
const ELEVATION_LIMITS = [-1.2, 1.5];
const MOVE_TIME = 260;

const clamp = (value, [low, high]) => Math.min(high, Math.max(low, value));
const modelFiles = new Map();

function loadModel(name) {
  if (!modelFiles.has(name)) {
    const loading = fetch(new URL(`models/${name}.mesh`, document.baseURI)).then(async (response) => {
      if (!response.ok) throw new Error(`Cannot load the ${name} model`);
      return parseMesh(await response.arrayBuffer());
    });
    loading.catch(() => modelFiles.delete(name));
    modelFiles.set(name, loading);
  }
  return modelFiles.get(name);
}

function parseColor(text, alpha = 1) {
  const hex = text.trim().replace('#', '');
  return [...[0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255), alpha];
}

export class Board3D {
  #variant;
  #callbacks;
  #canvas;
  #labels;
  #readout;
  #renderer = null;
  #meshes = {};
  #state = null;
  #camera = { ...HOME };
  #gap;
  #frame = 0;
  #pointers = new Map();
  #gesture = null;
  #hover = null;
  #drag = null;
  #animation = null;
  #colors = {};
  #cleanup = [];

  /** Also takes the level spacing, and callbacks.onGap(value) for when the player changes it. */
  constructor({ variant, gap, callbacks }) {
    this.#variant = variant;
    this.#gap = gap;
    this.#callbacks = callbacks;
    this.#canvas = h('canvas', {
      tabindex: 0,
      role: 'img',
      'aria-label':
        'Three-dimensional board. Arrow keys turn it, plus and minus zoom, zero resets the view. ' +
        'To choose cells with the keyboard, use the 2D board or the move form.',
    });
    this.#labels = h('div', { class: 'labels', 'aria-hidden': 'true' });
    this.#readout = h('p', { class: 'readout', 'aria-hidden': 'true' });
    this.element = h('div', { class: 'board3d' }, this.#canvas, this.#labels, this.#readout, this.#controls());
    this.#listen();
    this.#startRenderer();
  }

  destroy() {
    cancelAnimationFrame(this.#frame);
    for (const undo of this.#cleanup) undo();
    this.#cleanup = [];
  }

  update(state) {
    const previous = this.#state;
    this.#state = state;
    if (previous && previous.flipped !== state.flipped) this.#camera = { ...HOME };
    if (state.lastMove && previous && state.position !== previous.position && !this.#drag) {
      this.#startAnimation(state.lastMove);
    }
    this.#updateCursor();
    this.#draw();
  }

  #controls() {
    const button = (label, symbol, action) =>
      h('button', { type: 'button', class: 'icon-button', 'aria-label': label, title: label, onclick: action }, symbol);
    const gap = h('input', {
      type: 'range', min: 1.4, max: 4, step: 0.1, value: this.#gap,
      'aria-label': 'Level spacing', 'aria-orientation': 'vertical',
      oninput: () => {
        this.#gap = Number(gap.value);
        this.#callbacks.onGap(this.#gap);
        this.#draw();
      },
    });
    return h('div', { class: 'camera-controls', role: 'group', 'aria-label': 'Camera' },
      button('Turn left', '⟲', () => this.#turn(0.3, 0)),
      button('Turn right', '⟳', () => this.#turn(-0.3, 0)),
      button('Look from higher', '↑', () => this.#turn(0, 0.2)),
      button('Look from lower', '↓', () => this.#turn(0, -0.2)),
      button('Zoom in', '+', () => this.#zoom(1.2)),
      button('Zoom out', '−', () => this.#zoom(1 / 1.2)),
      button('Reset view', '⌂', () => this.#reset()),
      h('div', { class: 'gap-control', title: 'Level spacing' }, gap),
    );
  }

  #turn(azimuth, elevation) {
    this.#camera.azimuth += azimuth;
    this.#camera.elevation = clamp(this.#camera.elevation + elevation, ELEVATION_LIMITS);
    this.#draw();
  }

  #zoom(factor) {
    this.#camera.zoom = clamp(this.#camera.zoom * factor, ZOOM_LIMITS);
    this.#draw();
  }

  #reset() {
    this.#camera = { ...HOME };
    this.#draw();
  }

  async #startRenderer() {
    try {
      this.#renderer = new Renderer(this.#canvas);
      const names = new Set(Object.values(this.#variant.pieces).map((piece) => this.#modelName(piece)));
      const models = await Promise.all([...names].map(async (name) => [name, await loadModel(name)]));
      this.#meshes = Object.fromEntries(models.map(([name, data]) => [name, this.#renderer.createMesh(data)]));
      this.#meshes.tile = this.#renderer.createMesh(tileMesh(0.96, 0.05));
      this.#meshes.dot = this.#renderer.createMesh(sphereMesh(0.17));
      this.#meshes.ring = this.#renderer.createMesh(ringMesh(0.42, 0.055));
      this.#draw();
    } catch (error) {
      console.error(error);
      this.#renderer = null;
      this.element.replaceChildren(
        h('p', { class: 'notice' }, 'The 3D board cannot be shown in this browser. Please use the 2D board.'),
      );
    }
  }

  #modelName = (piece) => (MODELS.includes(piece.model) ? piece.model : FALLBACK_MODEL);

  #listen() {
    const canvas = this.#canvas;
    const on = (target, type, handler, options) => {
      target.addEventListener(type, handler, options);
      this.#cleanup.push(() => target.removeEventListener(type, handler, options));
    };
    on(canvas, 'pointerdown', (event) => this.#pointerDown(event));
    on(canvas, 'pointermove', (event) => this.#pointerMove(event));
    on(canvas, 'pointerup', (event) => this.#pointerUp(event));
    on(canvas, 'pointercancel', () => this.#cancelGesture());
    on(canvas, 'pointerleave', () => { if (!this.#gesture) this.#setHover(null); });
    on(canvas, 'wheel', (event) => {
      event.preventDefault();
      this.#zoom(Math.exp(-event.deltaY * 0.0012));
    }, { passive: false });
    on(canvas, 'keydown', (event) => this.#keyDown(event));
    on(canvas, 'webglcontextlost', (event) => event.preventDefault());
    on(canvas, 'webglcontextrestored', () => this.#startRenderer());

    const scheme = matchMedia('(prefers-color-scheme: dark)');
    on(scheme, 'change', () => this.#draw());
    const observer = new ResizeObserver(() => this.#draw());
    observer.observe(this.element);
    this.#cleanup.push(() => observer.disconnect());
  }

  #keyDown(event) {
    const actions = {
      ArrowLeft: () => this.#turn(0.15, 0),
      ArrowRight: () => this.#turn(-0.15, 0),
      ArrowUp: () => this.#turn(0, 0.12),
      ArrowDown: () => this.#turn(0, -0.12),
      '+': () => this.#zoom(1.15),
      '=': () => this.#zoom(1.15),
      '-': () => this.#zoom(1 / 1.15),
      0: () => this.#reset(),
      Escape: () => this.#cancelGesture(),
    };
    if (event.ctrlKey || event.metaKey || event.altKey || !Object.hasOwn(actions, event.key)) return;
    event.preventDefault();
    actions[event.key]();
  }

  // Pointer gestures: one pointer turns the board or drags a piece, two pinch to zoom.

  #pointerDown(event) {
    if (event.button !== 0) return;
    this.#canvas.setPointerCapture(event.pointerId);
    this.#pointers.set(event.pointerId, { x: event.offsetX, y: event.offsetY });
    if (this.#pointers.size > 1) {
      this.#cancelGesture(false);
      this.#gesture = { type: 'pinch' };
      return;
    }
    const cell = this.#pick(event.offsetX, event.offsetY);
    this.#gesture = { type: 'press', x: event.offsetX, y: event.offsetY, cell };
  }

  #pointerMove(event) {
    const { offsetX: x, offsetY: y } = event;
    const last = this.#pointers.get(event.pointerId);
    if (!last) {
      if (event.pointerType === 'mouse') this.#setHover(this.#pick(x, y));
      return;
    }
    if (this.#gesture?.type === 'pinch') {
      this.#pinch(event.pointerId, { x, y });
      return;
    }
    if (this.#gesture?.type === 'press') {
      const { x: startX, y: startY, cell } = this.#gesture;
      if (Math.hypot(x - startX, y - startY) < DRAG_THRESHOLD) return;
      if (cell !== null && this.#callbacks.canDrag(cell)) {
        this.#gesture = { type: 'drag' };
        this.#drag = { from: cell, to: null, x, y };
        this.#callbacks.onDragStart(cell);
      } else {
        this.#gesture = { type: 'turn' };
        this.#updateCursor();
      }
    }
    if (this.#gesture?.type === 'drag') {
      const to = this.#pick(x, y, true);
      this.#drag = { ...this.#drag, to, x, y };
      this.#setHover(to);
      this.#draw();
    } else if (this.#gesture?.type === 'turn') {
      this.#turn(-(x - last.x) * 0.008, (y - last.y) * 0.008);
    }
    this.#pointers.set(event.pointerId, { x, y });
  }

  #pinch(pointerId, position) {
    const before = [...this.#pointers.values()];
    this.#pointers.set(pointerId, position);
    const after = [...this.#pointers.values()];
    const spread = ([a, b]) => Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const middle = ([a, b]) => [(a.x + b.x) / 2, (a.y + b.y) / 2];
    this.#zoom(spread(after) / spread(before));
    this.#turn(-(middle(after)[0] - middle(before)[0]) * 0.008, (middle(after)[1] - middle(before)[1]) * 0.008);
  }

  #pointerUp(event) {
    this.#pointers.delete(event.pointerId);
    const gesture = this.#gesture;
    if (gesture?.type === 'pinch' && this.#pointers.size > 0) return;
    this.#gesture = null;
    if (gesture?.type === 'press') {
      this.#setHover(gesture.cell);
      this.#callbacks.onCell(gesture.cell);
    } else if (gesture?.type === 'drag') {
      const { from, to } = this.#drag;
      this.#drag = null;
      if (to !== null) this.#callbacks.onDrop(from, to);
      this.#draw();
    }
    this.#updateCursor();
  }

  #cancelGesture(clearPointers = true) {
    if (clearPointers) this.#pointers.clear();
    this.#gesture = null;
    this.#drag = null;
    this.#updateCursor();
    this.#draw();
  }

  #updateCursor() {
    let cursor = this.#callbacks.cursorFor(this.#hover);
    if (this.#gesture?.type === 'turn') cursor = 'move';
    if (this.#drag) {
      cursor = this.#drag.to === null ? 'no-drop' : 'grabbing';
    }
    this.#canvas.style.cursor = cursor;
  }

  #setHover(cell) {
    if (this.#hover === cell) return;
    this.#hover = cell;
    this.#updateCursor();
    const piece = cell === null ? null : this.#state?.position.cells[cell];
    this.#readout.textContent = cell === null
      ? ''
      : cellName(this.#variant.board, cell) + (piece ? ` · ${this.#callbacks.describe(piece)}` : '');
    this.#draw();
  }

  // Geometry

  #cellPosition(index) {
    const { x, y, z } = toPoint(this.#variant.board, index);
    return [x, y, z * this.#gap];
  }

  /** Camera matrices for the current orbit, at the closest distance that shows the whole board. */
  #view() {
    const { files, ranks, levels } = this.#variant.board;
    const aspect = this.#canvas.clientWidth / Math.max(1, this.#canvas.clientHeight);
    const top = (levels - 1) * this.#gap + 1;
    const target = [(files - 1) / 2, (ranks - 1) / 2, top / 2 - 0.1];
    const azimuth = this.#camera.azimuth + (this.#state?.flipped ? Math.PI : 0);
    const { elevation } = this.#camera;
    const direction = [
      Math.cos(elevation) * Math.sin(azimuth),
      -Math.cos(elevation) * Math.cos(azimuth),
      Math.sin(elevation),
    ];
    const axes = lookAt(direction, [0, 0, 0], [0, 0, 1]);
    const tangentY = Math.tan(FIELD_OF_VIEW / 2);
    const tangentX = tangentY * aspect;
    let distance = 1;
    for (const x of [-0.9, files - 0.1]) {
      for (const y of [-0.9, ranks - 0.1]) {
        for (const z of [-0.2, top]) {
          const offset = [x - target[0], y - target[1], z - target[2]];
          const depth = dot(offset, axes.back);
          distance = Math.max(
            distance,
            depth + Math.abs(dot(offset, axes.right)) / tangentX,
            depth + Math.abs(dot(offset, axes.above)) / tangentY,
          );
        }
      }
    }
    distance = (distance * 1.02) / this.#camera.zoom;
    const eye = target.map((value, i) => value + direction[i] * distance);
    const view = lookAt(eye, target, [0, 0, 1]);
    const camera = multiply(perspective(FIELD_OF_VIEW, aspect, 0.3, distance + 40), view.matrix);
    return { eye, view, camera, tangentX, tangentY };
  }

  #ray(x, y) {
    const { eye, view, tangentX, tangentY } = this.#view();
    const across = ((x / this.#canvas.clientWidth) * 2 - 1) * tangentX;
    const up = (1 - (y / this.#canvas.clientHeight) * 2) * tangentY;
    const direction = [0, 1, 2].map((i) => view.right[i] * across + view.above[i] * up - view.back[i]);
    return { eye, direction: normalize(direction) };
  }

  /**
   * The cell under a point. Levels are see-through, so empty cells that are not
   * possible targets are ignored; otherwise they would block the levels below.
   */
  #pick(x, y, targetsOnly = false) {
    if (!this.#state) return null;
    const { position, targets } = this.#state;
    const { eye, direction } = this.#ray(x, y);
    let nearest = Infinity;
    let result = null;
    position.cells.forEach((piece, index) => {
      const isTarget = targets.has(index);
      if (!isTarget && (targetsOnly || !piece)) return;
      const [cx, cy, cz] = this.#cellPosition(index);
      const height = piece ? PIECE_HEIGHT[this.#modelName(this.#variant.pieces[piece.toUpperCase()])] : 0.5;
      const reach = isTarget ? 0.46 : 0.34;
      const distance = rayBox(eye, direction, [cx - reach, cy - reach, cz - 0.05], [cx + reach, cy + reach, cz + height]);
      if (distance < nearest) {
        nearest = distance;
        result = index;
      }
    });
    return result;
  }

  #startAnimation({ from, to }) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.#animation = { from: this.#cellPosition(from), to, start: performance.now() };
  }

  /** Where to draw the piece on `index`, allowing for dragging and the move animation. */
  #piecePosition(index, time) {
    if (this.#drag?.from === index) {
      if (this.#drag.to !== null) return this.#cellPosition(this.#drag.to);
      const { eye, direction } = this.#ray(this.#drag.x, this.#drag.y);
      const start = this.#cellPosition(index);
      const distance = Math.hypot(...start.map((value, i) => value - eye[i]));
      const point = eye.map((value, i) => value + direction[i] * distance);
      return [point[0], point[1], point[2] - 0.35];
    }
    if (this.#animation?.to === index) {
      const progress = clamp((time - this.#animation.start) / MOVE_TIME, [0, 1]);
      const eased = 1 - (1 - progress) ** 3;
      const target = this.#cellPosition(index);
      const { from } = this.#animation;
      if (progress >= 1) this.#animation = null;
      return target.map((value, i) => from[i] + (value - from[i]) * eased);
    }
    return this.#cellPosition(index);
  }

  // Drawing

  #draw() {
    if (this.#frame) return;
    this.#frame = requestAnimationFrame((time) => {
      this.#frame = 0;
      this.#render(time);
      if (this.#animation) this.#draw();
    });
  }

  #readColors() {
    const style = getComputedStyle(this.element);
    const read = (name, alpha) => parseColor(style.getPropertyValue(`--${name}`), alpha);
    this.#colors = {
      cells: Object.fromEntries(
        ['light', 'dark', 'a', 'b', 'c', 'd'].map((shade) => [shade, read(`cell-${shade}`, TILE_OPACITY)]),
      ),
      white: { fill: read('piece-white'), line: read('piece-white-line') },
      black: { fill: read('piece-black'), line: read('piece-black-line') },
      selected: read('mark-selected', 0.95),
      last: read('mark-last', 0.85),
      check: read('mark-check', 0.95),
      move: read('mark-move'),
      preview: read('mark-preview'),
      markLine: read('mark-line'),
    };
  }

  #render(time) {
    const { clientWidth: width, clientHeight: height } = this.#canvas;
    if (!this.#renderer || !this.#state || !this.#meshes.tile || width === 0 || height === 0) return;
    const ratio = Math.min(devicePixelRatio, 2);
    const [pixelWidth, pixelHeight] = [Math.round(width * ratio), Math.round(height * ratio)];
    if (this.#canvas.width !== pixelWidth) this.#canvas.width = pixelWidth;
    if (this.#canvas.height !== pixelHeight) this.#canvas.height = pixelHeight;
    this.#readColors();

    const { eye, view, camera } = this.#view();
    const light = normalize([0, 1, 2].map((i) => view.back[i] * 0.5 + view.above[i] * 0.75 - view.right[i] * 0.45));
    this.#renderer.render({
      camera,
      eye,
      light,
      solid: this.#solidItems(time, ratio),
      translucent: this.#tileItems(eye),
    });
    this.#placeLabels(camera, width, height);
  }

  #solidItems(time, ratio) {
    const { position, targets } = this.#state;
    const colors = this.#colors;
    const items = [];
    position.cells.forEach((piece, index) => {
      if (!piece) return;
      const color = colorOf(piece);
      items.push({
        mesh: this.#meshes[this.#modelName(this.#variant.pieces[piece.toUpperCase()])],
        model: placement(this.#piecePosition(index, time), 1, color === 'white' ? 0 : Math.PI),
        color: colors[color].fill,
        outline: { color: colors[color].line, width: 1.4 * ratio },
      });
    });
    for (const [index, { capture, playable }] of targets) {
      const [x, y, z] = this.#cellPosition(index);
      const active = this.#hover === index;
      items.push({
        mesh: capture ? this.#meshes.ring : this.#meshes.dot,
        model: placement([x, y, z + (capture ? 0.08 : 0.2)], active ? 1.25 : 1),
        color: playable ? colors.move : colors.preview,
        outline: { color: colors.markLine, width: 1.6 * ratio },
      });
    }
    return items;
  }

  /** Tiles, ordered so that levels further from the camera's height are drawn first. */
  #tileItems(eye) {
    const { board } = this.#variant;
    const { selected, lastMove, checked, coloring } = this.#state;
    const colorFor = (index) => {
      if (index === selected) return this.#colors.selected;
      if (checked.includes(index)) return this.#colors.check;
      if (index === lastMove?.from || index === lastMove?.to) return this.#colors.last;
      return this.#colors.cells[cellShade(board, index, coloring)];
    };
    return Array.from({ length: board.size }, (_, index) => {
      const point = this.#cellPosition(index);
      return {
        depth: Math.abs(eye[2] - point[2]),
        mesh: this.#meshes.tile,
        model: placement(point),
        color: colorFor(index),
        lit: false,
      };
    }).sort((a, b) => b.depth - a.depth);
  }

  #placeLabels(camera, width, height) {
    const { files, ranks, levels } = this.#variant.board;
    const toScreen = (point) => {
      const { x, y, w } = project(camera, point);
      return { x: ((x + 1) / 2) * width, y: ((1 - y) / 2) * height, w };
    };
    const corners = [[-0.9, -0.9], [files - 0.1, -0.9], [-0.9, ranks - 0.1], [files - 0.1, ranks - 0.1]];
    const [left] = corners.map(([x, y]) => ({ x, y, screen: toScreen([x, y, 0]).x })).sort((a, b) => a.screen - b.screen);
    const nearest = (options) => options.sort((a, b) => toScreen(a).w - toScreen(b).w)[0];
    const [, frontY] = nearest([[(files - 1) / 2, -0.8, 0], [(files - 1) / 2, ranks - 0.2, 0]]);
    const [sideX] = nearest([[-0.8, (ranks - 1) / 2, 0], [files - 0.2, (ranks - 1) / 2, 0]]);

    const labels = [];
    for (let z = 0; z < levels; z++) labels.push([levelName(z), [left.x, left.y, z * this.#gap], 'level']);
    for (let x = 0; x < files; x++) labels.push([fileName(x), [x, frontY, 0], '']);
    for (let y = 0; y < ranks; y++) labels.push([rankName(y), [sideX, y, 0], '']);
    while (this.#labels.children.length < labels.length) this.#labels.append(h('span'));
    labels.forEach(([text, point, className], i) => {
      const element = this.#labels.children[i];
      const { x, y, w } = toScreen(point);
      element.textContent = text;
      element.className = className;
      element.hidden = w <= 0;
      element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
    });
  }
}
