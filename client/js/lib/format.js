/** Wording shared by the views: names, outcomes, times and event messages. */

export const capitalize = (text) => text[0].toUpperCase() + text.slice(1);

export const playerName = (player) => player?.name ?? (player ? `Player ${player.id.slice(0, 4)}` : 'Open seat');

export const pieceName = (variant, piece) => {
  const color = piece === piece.toUpperCase() ? 'white' : 'black';
  return `${color} ${variant.pieces[piece.toUpperCase()].name.toLowerCase()}`;
};

const REASONS = {
  checkmate: 'by checkmate',
  resignation: 'by resignation',
  timeout: 'on time',
  stalemate: 'by stalemate',
  agreement: 'by agreement',
  repetition: 'by repetition',
  'dead-position': 'because neither side can give checkmate',
};

/** For example "White wins by checkmate". */
export function outcomeText({ result, reason }) {
  if (result === '*') return 'Game cancelled';
  if (result === '1/2-1/2') return `Draw ${REASONS[reason]}`;
  return `${result === '1-0' ? 'White' : 'Black'} wins ${REASONS[reason]}`;
}

/** The outcome as the last line of a list of moves, for example "1–0 White wins by checkmate". */
export const scoreText = (game) =>
  game.result === '*' ? outcomeText(game) : `${{ '1-0': '1–0', '0-1': '0–1', '1/2-1/2': '½–½' }[game.result]} ${outcomeText(game)}`;

/** The outcome from one player's side: "won", "lost", "draw" or null. */
export function outcomeFor(game, seats) {
  if (game.status !== 'finished' || game.result === '*' || seats.length !== 1) return null;
  if (game.result === '1/2-1/2') return 'draw';
  return (game.result === '1-0') === (seats[0] === 'white') ? 'won' : 'lost';
}

export function eventText(game, event) {
  const name = playerName(game.players[event.by]);
  switch (event.type) {
    case 'joined': return `${name} joined the game.`;
    case 'moved': return `${name} played ${event.notation}.${event.check ? ' Check!' : ''}`;
    case 'draw-offered': return `${name} offers a draw.`;
    case 'draw-declined': return `${name} declined the draw.`;
    case 'draw-withdrawn': return `${name} withdrew the draw offer.`;
    case 'finished': return `${outcomeText(game)}.`;
    default: return '';
  }
}

const RELATIVE = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
const UNITS = [['day', 86400], ['hour', 3600], ['minute', 60]];

export function timeAgo(timestamp) {
  const seconds = (timestamp - Date.now()) / 1000;
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return RELATIVE.format(Math.round(seconds / size), unit);
  }
  return 'just now';
}

export const dateTime = (timestamp) =>
  new Date(timestamp).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function clockText(milliseconds) {
  const total = Math.max(0, Math.ceil(milliseconds / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const pad = (value) => String(value).padStart(2, '0');
  if (days > 0) return `${days}d ${hours}h`;
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(total % 60)}` : `${minutes}:${pad(total % 60)}`;
}
