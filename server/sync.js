/**
 * Live updates: the JSON message protocol spoken over WebSocket connections.
 *
 * Client to server: { type: "hello", key, visible }, { type: "watch", game },
 *                   { type: "unwatch" }, { type: "visible", value }.
 * Server to client: { type: "ready", player }, { type: "game", game, event }.
 *
 * A connection receives updates for its player's own games and for the one game
 * it is watching. Moves and other actions are sent over HTTP, not here.
 */
export class SyncHub {
  #clients = new Set();
  #authenticate;

  /** `authenticate` turns a player key into a player ID, or rejects. */
  constructor(authenticate) {
    this.#authenticate = authenticate;
  }

  add(connection) {
    const client = { connection, player: null, game: null, visible: false };
    this.#clients.add(client);
    connection.on('close', () => this.#clients.delete(client));
    connection.on('message', (text) => this.#receive(client, text));
  }

  broadcast(game, event) {
    const message = JSON.stringify({ type: 'game', game, event });
    const playerIds = [game.players.white?.id, game.players.black?.id];
    for (const { connection, player, game: watched } of this.#clients) {
      if (watched === game.id || (player && playerIds.includes(player))) connection.send(message);
    }
  }

  /** True when the player has the app open in the foreground on some device. */
  isVisible(playerId) {
    return [...this.#clients].some((client) => client.player === playerId && client.visible);
  }

  closeAll() {
    for (const { connection } of this.#clients) connection.close(1001);
  }

  async #identify(client, key) {
    client.player = await this.#authenticate(key).catch(() => null);
    client.connection.send(JSON.stringify({ type: 'ready', player: client.player }));
  }

  #receive(client, text) {
    let message;
    try {
      message = JSON.parse(text);
    } catch {
      return client.connection.close(1007);
    }
    switch (message?.type) {
      case 'hello':
        client.visible = message.visible === true;
        this.#identify(client, message.key);
        break;
      case 'watch':
        client.game = String(message.game);
        break;
      case 'unwatch':
        client.game = null;
        break;
      case 'visible':
        client.visible = message.value === true;
        break;
    }
  }
}
