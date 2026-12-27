/**
 * Live connection to the server. Reconnects by itself and dispatches:
 *   "game"       detail { game, event } when a game changes
 *   "connected"  when a connection is made, so views can catch up on missed changes
 *   "status"     detail true or false as the connection comes and goes
 */
import { getKey } from './identity.js';

const FIRST_DELAY = 1000;
const LONGEST_DELAY = 30_000;

class LiveConnection extends EventTarget {
  #socket = null;
  #delay = FIRST_DELAY;
  #timer = null;
  #watched = null;
  online = false;

  start() {
    this.#connect();
    document.addEventListener('visibilitychange', () => {
      this.#send({ type: 'visible', value: document.visibilityState === 'visible' });
      if (document.visibilityState === 'visible') this.#connectNow();
    });
    addEventListener('online', () => this.#connectNow());
  }

  /** Reconnects with the current key after the player's identity changes. */
  restart() {
    this.#socket?.close();
    this.#connectNow();
  }

  watch(gameId) {
    this.#watched = gameId;
    this.#send(gameId ? { type: 'watch', game: gameId } : { type: 'unwatch' });
  }

  #send(message) {
    if (this.#socket?.readyState === WebSocket.OPEN) this.#socket.send(JSON.stringify(message));
  }

  #connectNow() {
    if (this.#socket && this.#socket.readyState <= WebSocket.OPEN) return;
    this.#delay = FIRST_DELAY;
    this.#connect();
  }

  #connect() {
    clearTimeout(this.#timer);
    const url = new URL('api/live', document.baseURI);
    url.protocol = url.protocol.replace('http', 'ws');
    const socket = new WebSocket(url);
    this.#socket = socket;

    socket.addEventListener('open', () => {
      this.#delay = FIRST_DELAY;
      this.#send({ type: 'hello', key: getKey(), visible: document.visibilityState === 'visible' });
      if (this.#watched) this.watch(this.#watched);
      this.#setOnline(true);
      this.dispatchEvent(new Event('connected'));
    });
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data);
      if (message.type === 'game') this.dispatchEvent(new CustomEvent('game', { detail: message }));
    });
    socket.addEventListener('close', () => {
      if (socket !== this.#socket) return;
      this.#setOnline(false);
      this.#timer = setTimeout(() => this.#connect(), this.#delay);
      this.#delay = Math.min(this.#delay * 2, LONGEST_DELAY);
    });
  }

  #setOnline(online) {
    if (this.online === online) return;
    this.online = online;
    this.dispatchEvent(new CustomEvent('status', { detail: online }));
  }
}

export const live = new LiveConnection();
