-- Initial schema: settings, players, variant snapshots, games, moves and push subscriptions.

CREATE TABLE settings (
  name  TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;

CREATE TABLE players (
  id         TEXT PRIMARY KEY,
  name       TEXT,
  created_at INTEGER NOT NULL
) STRICT;

-- Each distinct version of a variant is kept so that old games stay replayable
-- after an administrator edits or removes the variant file.
CREATE TABLE variants (
  hash       TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  definition TEXT NOT NULL
) STRICT;

CREATE TABLE games (
  id           TEXT PRIMARY KEY,
  variant_hash TEXT NOT NULL REFERENCES variants (hash),
  white_id     TEXT REFERENCES players (id),
  black_id     TEXT REFERENCES players (id),
  status       TEXT NOT NULL CHECK (status IN ('open', 'active', 'finished')),
  result       TEXT CHECK (result IN ('1-0', '0-1', '1/2-1/2', '*')),
  reason       TEXT,
  time_control TEXT,
  draw_offer   TEXT CHECK (draw_offer IN ('white', 'black')),
  created_at   INTEGER NOT NULL,
  started_at   INTEGER,
  ended_at     INTEGER,
  updated_at   INTEGER NOT NULL
) STRICT;

CREATE INDEX games_white ON games (white_id, updated_at);
CREATE INDEX games_black ON games (black_id, updated_at);
CREATE INDEX games_timed ON games (status) WHERE time_control IS NOT NULL;

CREATE TABLE moves (
  game_id   TEXT NOT NULL REFERENCES games (id),
  ply       INTEGER NOT NULL,
  move      TEXT NOT NULL,
  played_at INTEGER NOT NULL,
  PRIMARY KEY (game_id, ply)
) STRICT, WITHOUT ROWID;

CREATE TABLE push_subscriptions (
  endpoint   TEXT PRIMARY KEY,
  player_id  TEXT NOT NULL REFERENCES players (id),
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;

CREATE INDEX push_player ON push_subscriptions (player_id);
