/**
 * Application assembly: connects storage, game service, live updates, push and
 * static files to one HTTP or HTTPS server. Exports createApp(config), used by index.js
 * and by the tests.
 */
import { createApi } from './api.js';
import { GameService } from './games.js';
import { createServer } from './https.js';
import { createAuthenticator } from './identity.js';
import { notifyPlayers } from './notifications.js';
import { PushService } from './push.js';
import { serveStatic } from './static.js';
import { openStorage } from './storage/index.js';
import { SyncHub } from './sync.js';
import { acceptWebSocket } from './websocket.js';

const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

export async function createApp(config) {
  const storage = await openStorage(config.storage);
  if (config.storage.migrateOnStart) await storage.migrate();
  else if (await storage.needsMigration()) {
    throw new Error('The database schema is out of date. Run "npm run migrate" first.');
  }

  const authenticate = createAuthenticator(storage);
  const hub = new SyncHub(authenticate);
  const push = new PushService({ storage, config: config.push });
  await push.start();
  const games = new GameService({
    storage,
    config,
    onChange(game, event) {
      hub.broadcast(game, event);
      notifyPlayers({ game, event, hub, push }).catch((error) => console.error('Notification failed:', error));
    },
  });
  await games.start();
  const handleApi = createApi({ config, storage, games, push, authenticate });

  /** The request path relative to the base path, or null if it lies outside it. */
  function relativePath(request) {
    const [path] = request.url.split('?', 1);
    return path.startsWith(config.basePath) ? path.slice(config.basePath.length) : null;
  }

  async function handle(request, response) {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.setHeader(name, value);
    const path = relativePath(request);
    if (path === null && `${request.url.split('?', 1)[0]}/` === config.basePath) {
      return response.writeHead(308, { Location: config.basePath }).end();
    }
    if (path?.startsWith('api/')) return handleApi(request, response, path.slice('api/'.length));
    const readable = request.method === 'GET' || request.method === 'HEAD';
    if (path !== null && readable && (await serveStatic(request, response, path))) return undefined;
    return response.writeHead(readable ? 404 : 405, { 'Content-Type': 'text/plain' }).end('Not found\n');
  }

  const server = createServer(config.https, (request, response) => {
    handle(request, response).catch((error) => {
      console.error(error);
      if (!response.headersSent) response.writeHead(500);
      response.end();
    });
  });
  server.on('upgrade', (request, socket, head) => {
    socket.on('error', () => socket.destroy());
    if (relativePath(request) !== 'api/live') {
      socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      return;
    }
    const connection = acceptWebSocket(request, socket, head);
    if (connection) hub.add(connection);
  });

  return {
    server,
    async close() {
      games.stop();
      hub.closeAll();
      await new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      });
      await storage.close();
    },
  };
}
