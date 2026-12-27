/** The form for starting a new game. */
import { api } from '../lib/api.js';
import { field, h, toast } from '../lib/dom.js';
import { store } from '../lib/store.js';

const SEATS = [
  ['white', 'White', 'You move first.'],
  ['black', 'Black', 'Your opponent moves first.'],
  ['random', 'Random', 'The app picks a colour for you.'],
  ['both', 'Both sides', 'Play on your own, or share one device.'],
];

export async function openNewGame(root) {
  const { variants, timeControls } = store.config;
  const name = h('input', { type: 'text', maxlength: 40, autocomplete: 'nickname', value: store.me.name ?? '' });
  const about = h('p', { class: 'hint', id: 'variant-about' });
  const variant = h('select', { 'aria-describedby': 'variant-about', onchange: () => describe() },
    variants.map(({ definition }) => h('option', { value: definition.id }, definition.name)));
  const describe = () => {
    about.textContent = variants.find(({ definition }) => definition.id === variant.value)?.definition.description ?? '';
  };
  const time = h('select', {},
    h('option', { value: '' }, 'No time limit'),
    timeControls.map((control) => h('option', { value: control.name }, control.name)));
  const seats = h('fieldset', {},
    h('legend', {}, 'Your colour'),
    SEATS.map(([value, label, hint], i) =>
      h('label', { class: 'choice' },
        h('input', { type: 'radio', name: 'seat', value, checked: i === 0 }),
        h('span', {}, h('strong', {}, label), h('span', { class: 'hint' }, hint)))));
  const submit = h('button', { type: 'submit', class: 'button primary large' }, 'Create game');

  root.replaceChildren(h('div', { class: 'page narrow' },
    h('h1', { tabindex: -1 }, 'New game'),
    h('form', {
      onsubmit: async (event) => {
        event.preventDefault();
        submit.disabled = true;
        try {
          if (name.value.trim() !== (store.me.name ?? '')) await store.setName(name.value);
          const game = await api('POST', 'games', {
            variant: variant.value,
            seat: seats.querySelector(':checked').value,
            timeControl: time.value || null,
          });
          store.mergeGame(game);
          location.hash = `#/game/${game.id}`;
        } catch (error) {
          submit.disabled = false;
          toast(error.message, { error: true });
        }
      },
    },
    field('Your display name', name, 'Shown to your opponent and to anyone watching. Optional.'),
    seats,
    field('Rules', variant), about,
    field('Time control', time, 'Clocks start after each player has made a first move.'),
    submit)));
  describe();
  return { title: 'New game' };
}
