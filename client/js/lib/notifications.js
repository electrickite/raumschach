/**
 * Device notifications. Uses Web Push where possible, so they arrive while the app
 * is closed. Without push they are shown by the page while it is in the background.
 */
import { api } from './api.js';
import { eventText } from './format.js';
import { live } from './live.js';
import { seatsOf, store } from './store.js';

const OPEN_ONLY = 'raumschach.notifyWhileOpen';

const supported = () => 'Notification' in window && 'serviceWorker' in navigator && isSecureContext;
const pushAvailable = () => 'PushManager' in window && Boolean(store.config?.pushKey);
const wait = (milliseconds) => new Promise((resolve) => setTimeout(() => resolve(null), milliseconds));

// serviceWorker.ready never settles if registration failed, so it is given a time limit.
const registration = () => Promise.race([navigator.serviceWorker.ready, wait(5000)]);
const subscription = async () => (await registration())?.pushManager?.getSubscription() ?? null;

/** One of "on", "open-only", "off", "blocked" or "unsupported". */
export async function notificationState() {
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  if (Notification.permission !== 'granted') return 'off';
  if (await subscription()) return 'on';
  return localStorage.getItem(OPEN_ONLY) ? 'open-only' : 'off';
}

export async function enableNotifications() {
  if ((await Notification.requestPermission()) !== 'granted') return;
  localStorage.setItem(OPEN_ONLY, 'yes');
  if (!pushAvailable()) return;
  try {
    const worker = await registration();
    const created = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: store.config.pushKey });
    try {
      await api('POST', 'me/push', created.toJSON());
    } catch (error) {
      await created.unsubscribe();
      throw error;
    }
  } catch (error) {
    throw new Error(`Notifications will only work while the app is open. ${error.message}`);
  }
}

export async function disableNotifications() {
  localStorage.removeItem(OPEN_ONLY);
  const current = await subscription();
  if (!current) return;
  await api('DELETE', 'me/push', { endpoint: current.endpoint });
  await current.unsubscribe();
}

/** Registers this browser's push subscription for the current player. */
export async function renewSubscription() {
  if (!supported() || Notification.permission !== 'granted') return;
  const current = await subscription();
  if (current) await api('POST', 'me/push', current.toJSON());
}

live.addEventListener('game', async ({ detail: { game, event } }) => {
  if (document.visibilityState === 'visible' || !localStorage.getItem(OPEN_ONLY) || !supported()) return;
  const seats = seatsOf(game, store.me.id);
  if (Notification.permission !== 'granted' || seats.length !== 1 || seats.includes(event.by) || (await subscription())) return;
  const worker = await registration();
  worker?.showNotification('Raumschach', {
    body: eventText(game, event), tag: game.id, icon: 'icons/icon-192.png', badge: 'icons/badge-96.png', data: { game: game.id },
  });
});
