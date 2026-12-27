/** Settings: name, player ID export and import, notifications, board options and installing. */
import { confirmDialog, copyText, field, h, openDialog, toast } from '../lib/dom.js';
import { createKey, findKey, getKey } from '../lib/identity.js';
import { canInstall, install, onInstallChange } from '../lib/install.js';
import { disableNotifications, enableNotifications, notificationState } from '../lib/notifications.js';
import { qrSvg } from '../lib/qr.js';
import { changeIdentity } from '../lib/session.js';
import { store } from '../lib/store.js';

const importLink = (key) => new URL(`#/import/${key}`, document.baseURI).href;

function downloadKey(key) {
  const url = URL.createObjectURL(new Blob([`${key}\n`], { type: 'text/plain' }));
  h('a', { href: url, download: 'raumschach-player-key.txt' }).click();
  setTimeout(() => URL.revokeObjectURL(url));
}

function exportKey() {
  const key = getKey();
  return openDialog({
    title: 'Export your player key',
    body: [
      h('p', {}, h('strong', {}, 'Keep this private.'), ' Anyone who has this key can play as you.'),
      h('p', {}, 'Scan this code with your other device, or copy the key and import it there.'),
      qrSvg(importLink(key), 'QR code that imports your player key on another device'),
      h('p', { class: 'code' }, key),
      h('div', { class: 'button-row' },
        h('button', { type: 'button', class: 'button primary', onclick: () => copyText(key, 'Player key') }, 'Copy key'),
        h('button', { type: 'button', class: 'button', onclick: () => downloadKey(key) }, 'Save as file')),
    ],
  });
}

/** Asks before replacing the key in this browser; also used for import links. Returns whether it was replaced. */
export async function importKey(key) {
  if (key === getKey()) {
    toast('This device already uses that player key.');
    return false;
  }
  const accepted = await confirmDialog(
    'Replace the player key on this device?',
    'This device will switch to the imported player. Your current player and its games will no longer be available here ' +
      'unless you exported that key first. Only import a key that you exported yourself.',
    'Import key',
  );
  if (!accepted) return false;
  try {
    await changeIdentity(key);
    toast(`Imported. You are now ${store.me.name ?? store.me.id}.`);
    return true;
  } catch (error) {
    toast(error.message, { error: true });
    return false;
  }
}

async function replaceKey() {
  const accepted = await confirmDialog(
    'Create a new player key?',
    'You will become a new player with a new ID, keeping only your display name. Your current player and its games ' +
      'will no longer be available on this device, and cannot be recovered unless you exported the current key first.',
    'Create new key',
  );
  if (!accepted) return false;
  const { name } = store.me;
  try {
    await changeIdentity(createKey());
    if (name) await store.setName(name);
    toast('You have a new player key and ID.');
    return true;
  } catch (error) {
    toast(error.message, { error: true });
    return false;
  }
}

function identitySection(rerender) {
  const name = h('input', { type: 'text', maxlength: 40, autocomplete: 'nickname', value: store.me.name ?? '' });
  const keyInput = h('textarea', { rows: 2, autocomplete: 'off', spellcheck: 'false', class: 'code' });
  const importText = async (text) => {
    const key = findKey(text);
    if (!key) {
      toast('No player key was found. A key starts with rsk1_.', { error: true });
      return;
    }
    if (await importKey(key)) rerender();
  };
  const file = h('input', { type: 'file', accept: '.txt,text/plain', onchange: async () => { if (file.files[0]) await importText(await file.files[0].text()); } });

  return [
    h('section', { class: 'card' },
      h('h2', {}, 'Your name'),
      h('form', {
        class: 'inline-form',
        onsubmit: async (event) => {
          event.preventDefault();
          try {
            await store.setName(name.value);
            name.value = store.me.name ?? '';
            toast('Name saved.');
          } catch (error) {
            toast(error.message, { error: true });
          }
        },
      }, field('Display name', name, 'Shown to opponents and spectators.'), h('button', { type: 'submit', class: 'button primary' }, 'Save name'))),
    h('section', { class: 'card' },
      h('h2', {}, 'Your player ID'),
      h('p', {}, 'Other players see this ID and can use it to check that they are playing you.'),
      h('p', { class: 'fingerprint' }, store.me.id),
      h('div', { class: 'button-row' },
        h('button', { type: 'button', class: 'button', onclick: () => copyText(store.me.id, 'Player ID') }, 'Copy ID')),
      h('h3', {}, 'Use this player on another device'),
      h('p', {}, 'Your games belong to a secret key stored in this browser. Export it to continue on another device, or to keep a backup.'),
      h('div', { class: 'button-row' }, h('button', { type: 'button', class: 'button', onclick: exportKey }, 'Export player key')),
      h('h3', {}, 'Import a player key'),
      h('form', { onsubmit: (event) => { event.preventDefault(); importText(keyInput.value); } },
        field('Player key', keyInput),
        h('button', { type: 'submit', class: 'button' }, 'Import key')),
      field('Or choose a saved key file', file),
      h('h3', {}, 'Start again with a new key'),
      h('p', {}, 'If someone else may have your key, replace it. Your games stay with the old key.'),
      h('div', { class: 'button-row' },
        h('button', { type: 'button', class: 'button danger', onclick: async () => { if (await replaceKey()) rerender(); } }, 'Create new key'))),
  ];
}

function notificationSection() {
  const text = h('p', { role: 'status' });
  const button = h('button', { type: 'button', class: 'button' });
  const refresh = async () => {
    const state = await notificationState();
    const messages = {
      on: 'Notifications are on for this device.',
      off: 'Get told when it is your move, even when the app is closed.',
      'open-only': 'Notifications are on while the app is open in the background.',
      blocked: 'Notifications are blocked. Allow them for this site in your browser settings.',
      unsupported: 'This browser cannot show notifications here. They need a secure (https) address, and on iPhone and iPad the app must be on the home screen.',
    };
    text.textContent = messages[state];
    button.hidden = state === 'blocked' || state === 'unsupported';
    button.textContent = state === 'off' ? 'Turn on notifications' : 'Turn off notifications';
    button.onclick = async () => {
      button.disabled = true;
      try {
        await (state === 'off' ? enableNotifications() : disableNotifications());
      } catch (error) {
        toast(error.message, { error: true });
      }
      button.disabled = false;
      await refresh();
    };
  };
  refresh();
  return h('section', { class: 'card' }, h('h2', {}, 'Notifications'), text, button);
}

function boardSection() {
  const view = h('select', { onchange: () => { store.setPreference('defaultView', view.value); store.view = view.value; } },
    h('option', { value: 'both' }, 'Both, side by side'),
    h('option', { value: '2d' }, '2D'),
    h('option', { value: '3d' }, '3D'));
  view.value = store.preferences.defaultView;
  const coloring = h('select', { onchange: () => store.setPreference('coloring', coloring.value) },
    h('option', { value: 'two' }, 'Two colours'),
    h('option', { value: 'four' }, 'Four colours'));
  coloring.value = store.preferences.coloring;
  const confirmMoves = h('input', {
    type: 'checkbox',
    checked: store.preferences.confirmMoves,
    onchange: () => store.setPreference('confirmMoves', confirmMoves.checked),
  });
  return h('section', { class: 'card' },
    h('h2', {}, 'Board'),
    field('Default view', view, 'Narrow screens show 2D in place of both.'),
    field('Cell colours', coloring,
      'With two colours, a bishop always stays on one colour. With four, a unicorn does. Only you see this choice.'),
    h('label', { class: 'choice' }, confirmMoves, h('span', {}, 'Ask me to confirm each move')));
}

function installSection() {
  const element = h('section', { class: 'card' },
    h('h2', {}, 'Install'),
    h('p', {}, 'Add Raumschach to this device to open it like any other app.'),
    h('button', { type: 'button', class: 'button', onclick: install }, 'Install app'));
  const refresh = () => { element.hidden = !canInstall(); };
  refresh();
  return { element, stop: onInstallChange(refresh) };
}

export async function openSettings(root) {
  let stop = () => {};
  const render = () => {
    stop();
    const installation = installSection();
    stop = installation.stop;
    root.replaceChildren(h('div', { class: 'page narrow' },
      h('h1', { tabindex: -1 }, 'Settings'),
      identitySection(rerender), notificationSection(), boardSection(), installation.element));
  };
  const rerender = () => {
    render();
    root.querySelector('h1').focus();
  };
  render();
  return { title: 'Settings', destroy: () => stop() };
}
