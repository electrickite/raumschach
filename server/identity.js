/**
 * Player identity.
 *
 * A player is whoever holds a secret key created by the client. The server never
 * stores the key: it derives a public player ID from it, which doubles as the
 * fingerprint shown to other players.
 *
 * The ID is a shortened hash, so two keys could in principle share one. The full hash
 * is stored with the player, and a second key with the same ID is refused.
 */
import { createHash, randomInt } from 'node:crypto';
import { HttpError } from './errors.js';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const KEY_PATTERN = /^rsk1_[A-Za-z0-9_-]{43}$/;
const ID_LENGTH = 20;

/**
 * The 100-bit player ID for a key, e.g. "7KQ2-M0XD-…", and the full hash it was
 * taken from. Returns null if the key is malformed.
 */
export function identify(key) {
  if (typeof key !== 'string' || !KEY_PATTERN.test(key)) return null;
  const digest = createHash('sha256').update(key).digest();
  let bits = 0n;
  for (const byte of digest) bits = (bits << 8n) | BigInt(byte);
  let id = '';
  for (let i = 0; i < ID_LENGTH; i++) id += ALPHABET[Number((bits >> BigInt(251 - i * 5)) & 31n)];
  return { playerId: id.match(/.{4}/g).join('-'), keyHash: digest.toString('base64url') };
}

/**
 * Returns a function that gives the player ID for a key, or throws HttpError. With
 * `register` the player is recorded, which claims the ID for that key.
 */
export function createAuthenticator(storage) {
  return async function authenticate(key, { register = false } = {}) {
    const identity = identify(key);
    if (!identity) throw new HttpError(401, 'A valid player key is required.');
    const { playerId, keyHash } = identity;
    if (register) await storage.registerPlayer(playerId, keyHash, Date.now());
    const owner = await storage.getKeyHash(playerId);
    if (owner !== null && owner !== keyHash) {
      throw new HttpError(409, 'This player key has the same player ID as another player’s key, so it cannot be used.');
    }
    return playerId;
  };
}

/** A 60-bit game ID that is easy to read aloud, e.g. "k7m2-9qxd-4tzw". */
export function createGameId() {
  const characters = Array.from({ length: 12 }, () => ALPHABET[randomInt(32)]);
  return characters.join('').toLowerCase().match(/.{4}/g).join('-');
}

export const isGameId = (text) => /^[0-9a-z]{4}(-[0-9a-z]{4}){2}$/.test(text);
