/** Small DOM helpers: element creation, dialogs, toasts and clipboard. */

/**
 * Creates an element. Properties starting with "on" become listeners, "class" and
 * "data-*"/"aria-*" become attributes, and null or false children are skipped.
 */
export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (name.startsWith('on')) element.addEventListener(name.slice(2), value);
    else if (name === 'value') element.value = value;
    else element.setAttribute(name, value === true ? '' : value);
  }
  element.append(...children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false));
  return element;
}

export function svg(markup, viewBox, className = '') {
  const element = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  element.setAttribute('viewBox', viewBox);
  element.setAttribute('aria-hidden', 'true');
  element.setAttribute('focusable', 'false');
  if (className) element.setAttribute('class', className);
  element.innerHTML = markup;
  return element;
}

let nextId = 0;
export const uniqueId = (prefix) => `${prefix}-${++nextId}`;

/** A labelled form control. */
export function field(label, control, hint = null) {
  control.id ||= uniqueId('field');
  const hintElement = hint && h('p', { class: 'hint', id: `${control.id}-hint` }, hint);
  if (hintElement) control.setAttribute('aria-describedby', hintElement.id);
  return h('div', { class: 'field' }, h('label', { for: control.id }, label), control, hintElement);
}

/**
 * Shows a modal dialog and resolves with the value of the chosen action, or null
 * if it was dismissed. Actions are { label, value, kind }, kind being "primary" or "danger".
 */
export function openDialog({ title, body, actions = [{ label: 'Close', value: null }], className = '' }) {
  return new Promise((resolve) => {
    const titleId = uniqueId('dialog');
    let result = null;
    const dialog = h('dialog', { 'aria-labelledby': titleId, class: className },
      h('h2', { id: titleId }, title),
      h('div', { class: 'dialog-body' }, body),
      actions.length > 0 && h('div', { class: 'dialog-actions' }, actions.map(({ label, value, kind }) =>
        h('button', { type: 'button', class: `button ${kind ?? ''}`, onclick: () => { result = value; dialog.close(); } }, label))),
    );
    dialog.choose = (value) => { result = value; dialog.close(); };
    dialog.addEventListener('close', () => { dialog.remove(); resolve(result); });
    document.body.append(dialog);
    dialog.showModal();
  });
}

export const confirmDialog = (title, message, label, kind = 'danger') =>
  openDialog({
    title,
    body: h('p', {}, message),
    actions: [{ label: 'Go back', value: false }, { label, value: true, kind }],
  });

/** Asks for a line of text. Resolves with the text, "" for the skip button, or null if dismissed. */
export function promptDialog({ title, message, label, input, submit, skip }) {
  let dialog;
  const form = h('form', {
    onsubmit: (event) => {
      event.preventDefault();
      dialog.choose(input.value.trim());
    },
  },
  h('p', {}, message),
  field(label, input),
  h('div', { class: 'dialog-actions' },
    h('button', { type: 'button', class: 'button', onclick: () => dialog.choose('') }, skip),
    h('button', { type: 'submit', class: 'button primary' }, submit)));
  const answer = openDialog({ title, body: form, actions: [] });
  dialog = form.closest('dialog');
  input.focus();
  return answer;
}

const TOAST_TIME = 8000;

/** Shows a brief message, optionally with a link, in the page's live region. */
export function toast(message, { href = null, linkText = 'Open', error = false } = {}) {
  const region = document.getElementById('toasts');
  const item = h('div', { class: error ? 'toast error' : 'toast' },
    h('span', {}, message),
    href && h('a', { href, onclick: () => item.remove() }, linkText),
    h('button', { type: 'button', class: 'icon-button', 'aria-label': 'Dismiss message', onclick: () => item.remove() }, '✕'),
  );
  region.append(item);
  while (region.children.length > 3) region.firstChild.remove();
  setTimeout(() => item.remove(), TOAST_TIME);
}

/** Copies text, falling back to a selectable field where the clipboard is unavailable. */
export async function copyText(text, description) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${description} copied.`);
  } catch {
    const input = h('textarea', { readonly: true, rows: 3, class: 'code' });
    input.value = text;
    const shown = openDialog({ title: `Copy ${description.toLowerCase()}`, body: field('Select and copy this text', input) });
    input.select();
    await shown;
  }
}
