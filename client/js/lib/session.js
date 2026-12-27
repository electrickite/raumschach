/** Switching this browser to another player key, and everything that depends on it. */
import { api } from './api.js';
import { getKey, setKey } from './identity.js';
import { live } from './live.js';
import { renewSubscription } from './notifications.js';
import { store } from './store.js';

export async function changeIdentity(key) {
  const previous = getKey();
  setKey(key);
  try {
    await api('GET', 'me');
  } catch (error) {
    setKey(previous);
    throw error;
  }
  store.forgetLastGame();
  await store.load();
  live.restart();
  await renewSubscription();
}
