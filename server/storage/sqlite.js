/**
 * SQLite storage driver, built on Node's own node:sqlite module.
 *
 * Schema changes live in migrations/sqlite/NNN-name.sql and are applied in order,
 * each in its own transaction; PRAGMA user_version records the last one applied.
 * Methods are async to match the driver interface even though SQLite is not.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const MIGRATIONS = new URL('./migrations/sqlite/', import.meta.url);

const GAME_COLUMNS = {
  whiteId: 'white_id',
  blackId: 'black_id',
  status: 'status',
  result: 'result',
  reason: 'reason',
  drawOffer: 'draw_offer',
  startedAt: 'started_at',
  endedAt: 'ended_at',
  updatedAt: 'updated_at',
};

const toGame = (row) => ({
  id: row.id,
  variantHash: row.variant_hash,
  whiteId: row.white_id,
  blackId: row.black_id,
  status: row.status,
  result: row.result,
  reason: row.reason,
  timeControl: row.time_control ? JSON.parse(row.time_control) : null,
  drawOffer: row.draw_offer,
  createdAt: row.created_at,
  startedAt: row.started_at,
  endedAt: row.ended_at,
  updatedAt: row.updated_at,
});

export function createStorage({ file, directory }) {
  const location = file === ':memory:' ? file : path.resolve(directory, file);
  if (location !== ':memory:') fs.mkdirSync(path.dirname(location), { recursive: true });
  const db = new DatabaseSync(location);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

  const statements = new Map();
  const sql = (text) => {
    if (!statements.has(text)) statements.set(text, db.prepare(text));
    return statements.get(text);
  };

  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function updateGame(id, changes) {
    const keys = Object.keys(changes);
    const assignments = keys.map((key) => `${GAME_COLUMNS[key]} = ?`).join(', ');
    sql(`UPDATE games SET ${assignments} WHERE id = ?`).run(...keys.map((key) => changes[key]), id);
  }

  return {
    /** Applies pending migrations and returns the names of those applied. */
    async migrate() {
      const files = fs.readdirSync(MIGRATIONS).filter((name) => /^\d+-.*\.sql$/.test(name)).sort();
      const current = db.prepare('PRAGMA user_version').get().user_version;
      const latest = Number.parseInt(files.at(-1), 10);
      if (current > latest) {
        throw new Error(`The database schema (${current}) is newer than this version of the app (${latest}).`);
      }
      const pending = files.filter((name) => Number.parseInt(name, 10) > current);
      for (const name of pending) {
        transaction(() => {
          db.exec(fs.readFileSync(new URL(name, MIGRATIONS), 'utf8'));
          db.exec(`PRAGMA user_version = ${Number.parseInt(name, 10)}`);
        });
      }
      return pending;
    },

    async needsMigration() {
      const current = db.prepare('PRAGMA user_version').get().user_version;
      return fs.readdirSync(MIGRATIONS).some((name) => Number.parseInt(name, 10) > current);
    },

    async close() {
      db.close();
    },

    async getSetting(name) {
      return sql('SELECT value FROM settings WHERE name = ?').get(name)?.value ?? null;
    },

    async setSetting(name, value) {
      sql('INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value')
        .run(name, value);
    },

    /** Players recorded before key hashes were stored have none, so the first key to return claims the ID. */
    async registerPlayer(id, keyHash, now) {
      sql(`INSERT INTO players (id, key_hash, created_at) VALUES (?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET key_hash = excluded.key_hash WHERE key_hash IS NULL`)
        .run(id, keyHash, now);
    },

    async getKeyHash(id) {
      return sql('SELECT key_hash FROM players WHERE id = ?').get(id)?.key_hash ?? null;
    },

    async setPlayerName(id, name) {
      sql('UPDATE players SET name = ? WHERE id = ?').run(name, id);
    },

    async getPlayer(id) {
      const row = sql('SELECT id, name FROM players WHERE id = ?').get(id);
      return row ? { id: row.id, name: row.name } : null;
    },

    async saveVariant(hash, definition) {
      sql('INSERT INTO variants (hash, name, definition) VALUES (?, ?, ?) ON CONFLICT (hash) DO NOTHING')
        .run(hash, definition.name, JSON.stringify(definition));
    },

    async getVariant(hash) {
      const row = sql('SELECT definition FROM variants WHERE hash = ?').get(hash);
      return row ? JSON.parse(row.definition) : null;
    },

    async createGame(game) {
      sql(`INSERT INTO games
             (id, variant_hash, white_id, black_id, status, time_control, created_at, started_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(
          game.id,
          game.variantHash,
          game.whiteId,
          game.blackId,
          game.status,
          game.timeControl ? JSON.stringify(game.timeControl) : null,
          game.createdAt,
          game.startedAt,
          game.updatedAt,
        );
    },

    /** The game with its moves as [{ move, at }], or null. */
    async getGame(id) {
      const row = sql('SELECT * FROM games WHERE id = ?').get(id);
      if (!row) return null;
      const moves = sql('SELECT move, played_at FROM moves WHERE game_id = ? ORDER BY ply').all(id);
      return { ...toGame(row), moves: moves.map((m) => ({ move: m.move, at: m.played_at })) };
    },

    async updateGame(id, changes) {
      updateGame(id, changes);
    },

    async appendMove(id, ply, move, at, changes) {
      transaction(() => {
        sql('INSERT INTO moves (game_id, ply, move, played_at) VALUES (?, ?, ?, ?)').run(id, ply, move, at);
        updateGame(id, changes);
      });
    },

    /** Games the player takes part in, newest activity first, with moveCount instead of moves. */
    async listGames(playerId) {
      return sql(`SELECT games.*, variants.name AS variant_name, white.name AS white_name, black.name AS black_name,
                         (SELECT COUNT(*) FROM moves WHERE moves.game_id = games.id) AS move_count
                    FROM games
                    JOIN variants ON variants.hash = games.variant_hash
                    LEFT JOIN players AS white ON white.id = games.white_id
                    LEFT JOIN players AS black ON black.id = games.black_id
                   WHERE games.white_id = ?1 OR games.black_id = ?1
                   ORDER BY games.updated_at DESC`)
        .all(playerId)
        .map((row) => ({
          ...toGame(row),
          variantName: row.variant_name,
          whiteName: row.white_name,
          blackName: row.black_name,
          moveCount: row.move_count,
        }));
    },

    async listTimedGameIds() {
      return sql("SELECT id FROM games WHERE status = 'active' AND time_control IS NOT NULL").all().map((row) => row.id);
    },

    async saveSubscription(playerId, { endpoint, p256dh, auth }, now) {
      sql(`INSERT INTO push_subscriptions (endpoint, player_id, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (endpoint) DO UPDATE
             SET player_id = excluded.player_id, p256dh = excluded.p256dh, auth = excluded.auth`)
        .run(endpoint, playerId, p256dh, auth, now);
    },

    async listSubscriptions(playerId) {
      return sql('SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE player_id = ?')
        .all(playerId)
        .map((row) => ({ ...row }));
    },

    async deleteSubscription(endpoint) {
      sql('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint);
    },
  };
}
