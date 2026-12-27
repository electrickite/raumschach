/** Helpers that run the real server on a random port with an in-memory database. */
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { PROJECT_ROOT, loadConfig, normalizeBasePath } from '../server/config.js';

export const newKey = () => `rsk1_${randomBytes(32).toString('base64url')}`;

export async function startServer(changes = {}) {
  // No server.json there, so the tests see the defaults and not this installation's settings.
  const config = loadConfig(path.join(PROJECT_ROOT, 'test/server.json'));
  Object.assign(config, changes);
  config.basePath = normalizeBasePath(config.basePath);
  config.storage = { driver: 'sqlite', file: ':memory:', migrateOnStart: true, ...changes.storage };
  config.storage.directory ??= PROJECT_ROOT;
  const app = await createApp(config);
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const base = `http://127.0.0.1:${app.server.address().port}${config.basePath}`;

  return {
    app,
    base,
    /** Calls the API and returns { status, body }. */
    async call(method, route, { key, body } = {}) {
      const response = await fetch(`${base}api/${route}`, {
        method,
        headers: key ? { Authorization: `Bearer ${key}` } : {},
        body: body && JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    },
  };
}

/** Opens a live connection whose next(predicate) resolves with the next matching message. */
export async function connect(base, key) {
  const socket = new WebSocket(`${base.replace('http', 'ws')}api/live`);
  const messages = [];
  const waiting = [];
  socket.addEventListener('message', ({ data }) => {
    messages.push(JSON.parse(data));
    for (const check of [...waiting]) check();
  });
  await once(socket, 'open');
  const next = (predicate) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('No matching message arrived')), 3000);
      const check = () => {
        const index = messages.findIndex(predicate);
        if (index < 0) return;
        clearTimeout(timer);
        waiting.splice(waiting.indexOf(check), 1);
        resolve(messages.splice(index, 1)[0]);
      };
      waiting.push(check);
      check();
    });
  const send = (message) => socket.send(JSON.stringify(message));
  if (key) {
    send({ type: 'hello', key, visible: true });
    await next((message) => message.type === 'ready');
  }
  return { socket, next, send };
}
