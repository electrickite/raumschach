/** End-to-end tests of the HTTP API, static files and base path handling. */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { MATE_IN_SEVEN_PLIES } from './helpers.js';
import { newKey, startServer } from './server-helpers.js';

let server;
before(async () => { server = await startServer({ basePath: '/games/chess' }); });
after(() => server.app.close());

const act = (id, key, body) => server.call('POST', `games/${id}/actions`, { key, body });

async function newGame(options = {}) {
  const white = newKey();
  const black = newKey();
  const { body } = await server.call('POST', 'games', {
    key: white,
    body: { variant: 'standard', seat: 'white', ...options },
  });
  await server.call('POST', `games/${body.id}/join`, { key: black });
  return { id: body.id, white, black };
}

test('serves the client and shared code below the base path', async () => {
  const page = await fetch(server.base);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  const shared = await fetch(`${server.base}shared/engine.js`);
  assert.equal(shared.status, 200);
  const again = await fetch(`${server.base}shared/engine.js`, {
    headers: { 'If-None-Match': shared.headers.get('etag') },
  });
  assert.equal(again.status, 304);
  const redirect = await fetch(server.base.slice(0, -1), { redirect: 'manual' });
  assert.equal(redirect.headers.get('location'), '/games/chess/');
});

test('does not serve files outside the public directories', async () => {
  for (const path of ['..%2fpackage.json', 'shared/..%2f..%2fserver%2findex.js', '%2e%2e/config/server.json', '.git/config', 'nope.js']) {
    assert.equal((await fetch(server.base + path)).status, 404, path);
  }
  assert.equal((await fetch(new URL('/', server.base))).status, 404);
});

test('players can create, join and play, but only on their own turn', async () => {
  const { id, white, black } = await newGame();
  assert.equal((await act(id, black, { type: 'move', ply: 0, move: 'Ec4-Ec3' })).status, 409);
  assert.equal((await act(id, newKey(), { type: 'move', ply: 0, move: 'Ac2-Ac3' })).status, 403);
  assert.equal((await act(id, white, { type: 'move', ply: 0, move: 'Ac2-Ac5' })).status, 422);
  const played = await act(id, white, { type: 'move', ply: 0, move: 'Ac2-Ac3' });
  assert.equal(played.status, 200);
  assert.deepEqual(played.body.moves.map((m) => m.move), ['Ac2-Ac3']);
  assert.equal((await act(id, white, { type: 'move', ply: 1, move: 'Ab2-Ab3' })).status, 409);
  assert.equal((await act(id, black, { type: 'move', ply: 0, move: 'Ec4-Ec3' })).status, 409);
  assert.equal((await act(id, black, { type: 'move', ply: 1, move: 'Ec4-Ec3' })).status, 200);
});

test('simultaneous copies of one move are applied once', async () => {
  const { id, white } = await newGame();
  const results = await Promise.all(
    Array.from({ length: 5 }, () => act(id, white, { type: 'move', ply: 0, move: 'Ac2-Ac3' })),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409, 409, 409]);
});

test('anyone can view a game, but a third player cannot join', async () => {
  const { id } = await newGame();
  assert.equal((await server.call('GET', `games/${id}`)).status, 200);
  assert.equal((await server.call('POST', `games/${id}/join`, { key: newKey() })).status, 409);
  assert.equal((await server.call('GET', 'games/aaaa-bbbb-cccc')).status, 404);
});

test('player keys are never exposed, and IDs are stable', async () => {
  const { id, white } = await newGame();
  const game = await server.call('GET', `games/${id}`);
  const me = await server.call('GET', 'me', { key: white });
  assert.equal(game.body.players.white.id, me.body.id);
  assert.match(me.body.id, /^([0-9A-Z]{4}-){4}[0-9A-Z]{4}$/);
  assert.ok(!JSON.stringify(game.body).includes(white));
  assert.equal((await server.call('GET', 'me')).status, 401);
  assert.equal((await server.call('GET', 'me', { key: 'short' })).status, 401);
});

test('draw offers can be declined, lapse on a move, and be accepted', async () => {
  const { id, white, black } = await newGame();
  assert.equal((await act(id, white, { type: 'draw-offer' })).body.drawOffer, 'white');
  assert.equal((await act(id, white, { type: 'draw-accept' })).status, 409);
  assert.equal((await act(id, black, { type: 'draw-decline' })).body.drawOffer, null);
  await act(id, black, { type: 'draw-offer' });
  assert.equal((await act(id, white, { type: 'move', ply: 0, move: 'Ac2-Ac3' })).body.drawOffer, null);
  await act(id, white, { type: 'draw-offer' });
  const done = await act(id, black, { type: 'draw-accept' });
  assert.deepEqual([done.body.result, done.body.reason], ['1/2-1/2', 'agreement']);
  assert.equal((await act(id, black, { type: 'resign' })).status, 409);
});

test('resignation, cancellation and repetition claims', async () => {
  const resigned = await newGame();
  const result = await act(resigned.id, resigned.black, { type: 'resign' });
  assert.deepEqual([result.body.result, result.body.reason], ['1-0', 'resignation']);

  const key = newKey();
  const open = await server.call('POST', 'games', { key, body: { variant: 'standard', seat: 'black' } });
  assert.equal(open.body.status, 'open');
  assert.equal((await act(open.body.id, key, { type: 'cancel' })).body.reason, 'cancelled');

  const { id, white, black } = await newGame();
  const cycle = ['Ab1-Ac3', 'Eb5-Ec3', 'Ac3-Ab1', 'Ec3-Eb5'];
  assert.equal((await act(id, white, { type: 'draw-claim' })).status, 409);
  for (const [ply, move] of [...cycle, ...cycle].entries()) {
    assert.equal((await act(id, ply % 2 ? black : white, { type: 'move', ply, move })).status, 200);
  }
  assert.equal((await act(id, white, { type: 'draw-claim' })).body.reason, 'repetition');
});

test('checkmate finishes the game', async () => {
  const { id, white, black } = await newGame();
  let last;
  for (const [ply, move] of MATE_IN_SEVEN_PLIES.entries()) {
    last = await act(id, ply % 2 ? black : white, { type: 'move', ply, move });
  }
  assert.deepEqual([last.body.status, last.body.result, last.body.reason], ['finished', '1-0', 'checkmate']);
  assert.equal((await act(id, black, { type: 'move', ply: 7, move: 'Ec5-Ec4' })).status, 409);
});

test('one player can play both sides', async () => {
  const key = newKey();
  const { body } = await server.call('POST', 'games', { key, body: { variant: 'standard', seat: 'both' } });
  assert.equal(body.status, 'active');
  assert.equal((await act(body.id, key, { type: 'move', ply: 0, move: 'Ac2-Ac3' })).status, 200);
  assert.equal((await act(body.id, key, { type: 'move', ply: 1, move: 'Ec4-Ec3' })).status, 200);
  assert.equal((await server.call('GET', 'me/games', { key })).body.length, 1);
});

test('names are cleaned and shown to others', async () => {
  const { id, white } = await newGame();
  await server.call('PUT', 'me', { key: white, body: { name: '  Ada\u202e \n Lovelace ' } });
  assert.equal((await server.call('GET', `games/${id}`)).body.players.white.name, 'Ada Lovelace');
  assert.equal((await server.call('PUT', 'me', { key: white, body: { name: 'x'.repeat(41) } })).status, 400);
});

test('bad input is rejected cleanly', async () => {
  const key = newKey();
  const create = (body) => server.call('POST', 'games', { key, body });
  assert.equal((await create({ variant: 'nope', seat: 'white' })).status, 400);
  assert.equal((await create({ variant: 'standard', seat: 'purple' })).status, 400);
  assert.equal((await create({ variant: 'standard', seat: 'white', timeControl: 'forever' })).status, 400);
  assert.equal((await create({ variant: 'x'.repeat(20000), seat: 'white' })).status, 413);
  assert.equal((await server.call('PATCH', 'config')).status, 405);
});

test('push subscriptions are limited to known push services', async () => {
  const keys = { p256dh: Buffer.alloc(65, 4).toString('base64url'), auth: Buffer.alloc(16).toString('base64url') };
  const subscribe = (endpoint) => server.call('POST', 'me/push', { key: newKey(), body: { endpoint, keys } });
  assert.equal((await subscribe('https://fcm.googleapis.com/fcm/send/abc')).status, 200);
  for (const endpoint of ['http://fcm.googleapis.com/x', 'https://localhost/x', 'https://evilfcm.googleapis.com.example/x', 'nonsense']) {
    assert.equal((await subscribe(endpoint)).status, 400, endpoint);
  }
});
