# Architecture

## Layout

```
client/            Front end, served as it is
  index.html         Application shell
  sw.js              Service worker: offline files and push messages
  css/app.css        All styles, with light and dark colour tokens
  js/main.js         Start-up and routing
  js/views/          One module per page
  js/board/          2D board, 3D board and WebGL renderer
  js/lib/            API, live connection, state, identity, QR codes, notifications
  icons/, models/    Generated from the reference models
server/            Back end
  index.js, app.js   Entry point and assembly
  config.js          Defaults merged with this installation's settings
  https.js           Chooses HTTP or HTTPS
  identity.js        Player and game IDs
  api.js             HTTP routes
  games.js           Game service: every rule about who may do what, and clocks
  sync.js            Live update protocol
  websocket.js       WebSocket endpoint
  push.js            Web Push encryption and delivery
  notifications.js   Who is told about what
  static.js          Static files
  storage/           Storage drivers and migrations
shared/            Code used by both sides
  coords.js, variant.js, engine.js, game.js, clock.js
config/            This installation's settings and variants
  default/           The defaults, which are part of the project
scripts/           Asset generation and material analysis
test/              Automated tests
reference/         Source material, not used at run time
```

## Technologies

Vanilla HTML, CSS and JavaScript modules in the client, and Node.js built-in modules in the server. The project has **no
npm dependencies**. Four parts might usually come from a library:

| Part | Approach |
| --- | --- |
| Database | Node's `node:sqlite` |
| 3D graphics | A small WebGL2 renderer (`gl-renderer.js`), limited to what the board needs |
| WebSockets | The server side of RFC 6455 for short text messages (`websocket.js`) |
| QR codes, Web Push | Implementations of the published standards, tested against their examples |

`node:sqlite` is marked experimental in Node 22, so `npm start` turns off that one warning.

## Rules engine

`shared/` is the only place that knows the rules. `variant.js` compiles a variant's JSON, `engine.js` generates legal moves,
and `game.js` replays a list of moves into a *timeline* of positions, notation and outcome.

The server uses it to accept or reject moves. The client uses the same code to show possible moves and step through history,
so neither needs to ask the other. Positions are never stored or sent; the list of moves is the game.

## How a move travels

1. The client sends the move with its number in the game over HTTP.
2. `GameService` queues changes per game. It checks the player, turn and move number, so a repeated or late request cannot be
   applied twice, then validates the move and saves it with any outcome.
3. `SyncHub` sends the whole updated game to both players and anyone watching. Sending all of it keeps clients correct even if
   they missed a message, and games are small.
4. If the opponent does not have the app in view, a push message is sent.

A client that was offline fetches the current game when it reconnects. Real-time and take-your-time play are therefore the
same thing.

## Clocks

Only the time of each move is stored. Both sides calculate the clocks from those times. The server also sets a timer for each
running clock, and restores them at start, so a game ends on time with nobody connected.

## Identity and security

- The client creates a random 256-bit key and sends it as a bearer token. The server hashes it to get the 100-bit player ID
  and never stores or logs the key.
- Two keys with the same ID would be the same player to everyone. That needs around 2^50 players to become likely, but the
  server still stores the full hash of the key that first claimed an ID, and refuses any other key that leads to it. A new
  visitor's browser then simply makes another key.
- Knowing a game ID allows viewing, and joining if a seat is free. IDs are random (60 bits) and are never listed publicly.
- Links to games and exported keys use the part of the address after `#`, which browsers do not send to servers.
- The server sends push messages only to configured services, so a subscription cannot point it at another address.
- A Content Security Policy allows only the app's own files to run.

## Accessibility

- The 2D board is a set of labelled grids that works with keyboard and screen readers. The 3D canvas offers nothing that
  cannot also be done in 2D or with the move form.
- Moves, checks and results are announced through live regions.
- Marks differ in shape as well as colour, and every piece has an outline of the opposite tone. `test/contrast.test.js`
  enforces 4.5:1 for text and 3:1 for everything else.
- Dragging is always optional, and animation follows the system's reduced motion setting.
