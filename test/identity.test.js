/** Tests that a player ID belongs to the first key that claims it. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAuthenticator, identify } from '../server/identity.js';
import { createStorage } from '../server/storage/sqlite.js';
import { newKey } from './server-helpers.js';

test('a second key with the same player ID is refused', async () => {
  const storage = createStorage({ file: ':memory:' });
  await storage.migrate();
  const authenticate = createAuthenticator(storage);
  const key = newKey();
  const { playerId } = identify(key);

  assert.equal(await authenticate(key), playerId);
  assert.equal(await storage.getPlayer(playerId), null, 'reading does not record the player');

  // Real keys that collide cannot be found, so another key's hash is recorded instead.
  await storage.registerPlayer(playerId, identify(newKey()).keyHash, 0);
  await assert.rejects(authenticate(key), { status: 409 });
  await assert.rejects(authenticate(key, { register: true }), { status: 409 });
  await storage.close();
});

test('the first key to register claims the player ID', async () => {
  const storage = createStorage({ file: ':memory:' });
  await storage.migrate();
  const authenticate = createAuthenticator(storage);
  const key = newKey();
  const { playerId, keyHash } = identify(key);
  assert.equal(await authenticate(key, { register: true }), playerId);
  assert.equal(await storage.getKeyHash(playerId), keyHash);
  assert.equal(await authenticate(key, { register: true }), playerId);
  await storage.close();
});
