/** Decides which players to notify about a game event and what the message says. */

const REASONS = {
  checkmate: 'by checkmate',
  resignation: 'by resignation',
  timeout: 'on time',
  stalemate: 'by stalemate',
  agreement: 'by agreement',
  repetition: 'by repetition',
  'dead-position': 'because neither side can win',
};

const nameOf = (player) => player.name ?? `Player ${player.id.slice(0, 4)}`;

function describe(game, event, color) {
  const opponent = nameOf(game.players[color === 'white' ? 'black' : 'white']);
  switch (event.type) {
    case 'joined':
      return `${opponent} joined your game. ${color === 'white' ? 'It is your move.' : 'White moves first.'}`;
    case 'moved':
      return `${opponent} played ${event.notation}. ${event.check ? 'You are in check.' : 'It is your move.'}`;
    case 'draw-offered':
      return `${opponent} offers a draw.`;
    case 'draw-declined':
      return `${opponent} declined your draw offer.`;
    case 'finished': {
      const how = REASONS[game.reason] ?? '';
      if (game.result === '1/2-1/2') return `Your game with ${opponent} is a draw ${how}.`;
      const won = (game.result === '1-0') === (color === 'white');
      return `You ${won ? 'won' : 'lost'} against ${opponent} ${how}.`;
    }
    default:
      return null;
  }
}

/** Sends a push message to the opponent unless they already have the app in view. */
export async function notifyPlayers({ game, event, hub, push }) {
  const { white, black } = game.players;
  if (!white || !black || white.id === black.id) return;
  // A timeout is not caused by either player, so both hear about it.
  const recipients = ['white', 'black'].filter((color) => game.reason === 'timeout' || color !== event.by);
  for (const color of recipients) {
    const body = describe(game, event, color);
    const { id } = game.players[color];
    if (body && !hub.isVisible(id)) await push.notify(id, { game: game.id, title: 'Raumschach', body });
  }
}
