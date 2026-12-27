/**
 * The player's secret key, created on first visit and kept in this browser.
 * Whoever holds the key is the player; the server derives the public ID from it.
 */

const STORAGE_NAME = 'raumschach.key';
const KEY_PATTERN = /rsk1_[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/;

let created = false;

export function createKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const text = btoa(String.fromCharCode(...bytes));
  return `rsk1_${text.replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')}`;
}

export function getKey() {
  let key = localStorage.getItem(STORAGE_NAME);
  if (!key) {
    key = createKey();
    created = true;
    setKey(key);
  }
  return key;
}

export const setKey = (key) => localStorage.setItem(STORAGE_NAME, key);

/** Whether the key was made since the page was opened, so that nothing depends on it yet. */
export const keyIsNew = () => created;

/** Finds a key in pasted text, a file or an import link. */
export const findKey = (text) => KEY_PATTERN.exec(text)?.[0] ?? null;
