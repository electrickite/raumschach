/**
 * HTTP API routes. Each route is [method, path pattern, handler]; handlers receive
 * { playerId, params, body } and return the JSON response. See docs/api.md.
 */
import { HttpError } from './errors.js';
import { isGameId } from './identity.js';

const MAX_BODY = 16 * 1024;
const MAX_NAME = 40;

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, 'The request is too large.');
    chunks.push(chunk);
  }
  if (size === 0) return {};
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'The request is not valid JSON.');
  }
  if (body === null || typeof body !== 'object') throw new HttpError(400, 'Expected a JSON object.');
  return body;
}

/** Trims a display name and removes control and invisible formatting characters. */
export function cleanName(name) {
  if (typeof name !== 'string') throw new HttpError(400, 'A name is required.');
  const clean = name.normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim();
  if ([...clean].length > MAX_NAME) throw new HttpError(400, `Names can be up to ${MAX_NAME} characters long.`);
  return clean || null;
}

export function createApi({ config, storage, games, push, authenticate }) {
  const routes = [
    ['GET', 'config', async () => ({
      variants: [...config.variants.values()],
      timeControls: config.timeControls,
      pushKey: push.publicKey,
    })],
    ['GET', 'variants/:hash', ({ params }) => games.variantDefinition(params.hash)],

    ['GET', 'me', async ({ playerId }) => (await storage.getPlayer(playerId)) ?? { id: playerId, name: null }, true],
    ['PUT', 'me', async ({ playerId, body }) => {
      const name = cleanName(body.name);
      await storage.setPlayerName(playerId, name);
      return storage.getPlayer(playerId);
    }, true],
    ['GET', 'me/games', ({ playerId }) => games.list(playerId), true],
    ['POST', 'me/push', async ({ playerId, body }) => {
      await push.subscribe(playerId, body);
      return {};
    }, true],
    ['DELETE', 'me/push', async ({ body }) => {
      await push.unsubscribe(body.endpoint);
      return {};
    }, true],

    ['POST', 'games', ({ playerId, body }) => games.create(playerId, body), true],
    ['GET', 'games/:id', ({ params }) => games.get(params.id)],
    ['POST', 'games/:id/join', ({ playerId, params }) => games.join(params.id, playerId), true],
    ['POST', 'games/:id/actions', ({ playerId, params, body }) => games.act(params.id, playerId, body), true],
  ].map(([method, path, handler, authenticated = false]) => ({
    method,
    handler,
    authenticated,
    pattern: new RegExp(`^${path.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`),
  }));

  async function dispatch(request, path) {
    const matching = routes.filter((route) => route.pattern.test(path));
    if (matching.length === 0) throw new HttpError(404, 'Not found.');
    const route = matching.find(({ method }) => method === request.method);
    if (!route) throw new HttpError(405, 'Method not allowed.');
    const params = { ...route.pattern.exec(path).groups };
    if (path.startsWith('games/') && !isGameId(params.id)) throw new HttpError(404, 'There is no game with that ID.');
    // Reading does not record a player, so that visitors who never play leave no trace.
    const key = /^Bearer (\S+)$/.exec(request.headers.authorization ?? '')?.[1];
    const playerId = route.authenticated ? await authenticate(key, { register: request.method !== 'GET' }) : null;
    const body = request.method === 'GET' ? {} : await readBody(request);
    return route.handler({ playerId, params, body });
  }

  return async function handleApi(request, response, path) {
    let status = 200;
    let result;
    try {
      result = await dispatch(request, path);
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error);
      status = error instanceof HttpError ? error.status : 500;
      result = { error: error instanceof HttpError ? error.message : 'Something went wrong on the server.' };
    }
    const body = Buffer.from(JSON.stringify(result));
    response.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
    });
    response.end(body);
  };
}
