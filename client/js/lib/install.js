/** Offers installation as an app where the browser supports asking for it. */

let deferred = null;
const listeners = new Set();
const changed = () => listeners.forEach((listener) => listener());

addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferred = event;
  changed();
});
addEventListener('appinstalled', () => {
  deferred = null;
  changed();
});

export const canInstall = () => deferred !== null;

export async function install() {
  await deferred?.prompt();
  deferred = null;
  changed();
}

/** Calls listener when canInstall() changes; returns a function that stops it. */
export function onInstallChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
