-- The full hash of each player's key, to refuse another key that has the same player ID.

ALTER TABLE players ADD COLUMN key_hash TEXT;
