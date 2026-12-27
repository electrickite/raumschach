/** Tests that the SQLite driver migrates once and that games survive a restart. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createStorage } from '../server/storage/sqlite.js';
import { newKey, startServer } from './server-helpers.js';

test('migrations run once, and data survives a restart', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'raumschach-'));
  try {
    const storage = createStorage({ file: 'games.sqlite', directory });
    assert.equal(await storage.needsMigration(), true);
    assert.deepEqual(await storage.migrate(), ['001-initial.sql', '002-key-hash.sql']);
    assert.deepEqual(await storage.migrate(), []);
    await storage.close();

    const key = newKey();
    const options = { storage: { file: 'games.sqlite', directory } };
    const first = await startServer(options);
    const { body } = await first.call('POST', 'games', { key, body: { variant: 'standard', seat: 'both' } });
    await first.call('POST', `games/${body.id}/actions`, { key, body: { type: 'move', ply: 0, move: 'Ac2-Ac3' } });
    const vapid = (await first.call('GET', 'config')).body.pushKey;
    await first.app.close();

    // The variant has since been withdrawn, but the stored game must still be playable.
    const variants = new Map();
    const second = await startServer({ ...options, variants });
    assert.equal((await second.call('GET', 'config')).body.pushKey, vapid);
    const next = await second.call('POST', `games/${body.id}/actions`, {
      key,
      body: { type: 'move', ply: 1, move: 'Ec4-Ec3' },
    });
    assert.equal(next.body.moves.length, 2);
    await second.app.close();
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
