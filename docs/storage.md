# Storage

## SQLite schema

| Table | Contents |
| --- | --- |
| `games` | Players, variant, status, outcome, time control and dates |
| `moves` | Each move and when it was made |
| `players` | Player ID, display name and the hash of the player's key |
| `variants` | A copy of every version of each variant |
| `push_subscriptions` | Where to send a player's notifications |
| `settings` | The key pair for notifications |

Games are never deleted, including cancelled ones. There are no access logs.

## Migrations

Schema changes are SQL files in `server/storage/migrations/sqlite`, named with a rising number: `002-add-something.sql`. Each
runs once, in a transaction. SQLite's `user_version` records the last one applied. They run at start, or with
`npm run migrate`.

Never change a migration that has been released. Add another.

## Writing a driver

Set `storage.driver` to the path of a module that exports `createStorage(options)`. `options` is the `storage` section of the
configuration plus `directory`, the config directory. Return an object with these methods, all asynchronous.
[sqlite.js](../server/storage/sqlite.js) is the reference.

| Method | Result |
| --- | --- |
| `migrate()` | Names of the migrations applied |
| `needsMigration()` | Boolean |
| `close()` | |
| `getSetting(name)`, `setSetting(name, value)` | String or null |
| `registerPlayer(id, keyHash, now)` | Creates the player if new. An existing player keeps their hash, unless they have none |
| `getKeyHash(id)` | String, or null if there is no such player or hash |
| `setPlayerName(id, name)`, `getPlayer(id)` | `{ id, name }` or null |
| `saveVariant(hash, definition)`, `getVariant(hash)` | Definition or null |
| `createGame(game)` | |
| `getGame(id)` | Game with `moves: [{ move, at }]`, or null |
| `updateGame(id, changes)` | |
| `appendMove(id, ply, move, at, changes)` | Both parts must succeed or fail together, and a repeated `ply` must fail |
| `listGames(playerId)` | Games with `moveCount`, `variantName`, `whiteName` and `blackName`, latest first |
| `listTimedGameIds()` | Active games with a time control |
| `saveSubscription(playerId, subscription, now)`, `listSubscriptions(playerId)`, `deleteSubscription(endpoint)` | |
