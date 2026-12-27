# API and live protocol

Addresses are relative to the base path. Requests and responses are JSON. Errors have a suitable status and
`{ "error": "message" }`, with a message fit to show to a player.

Routes marked 🔑 need `Authorization: Bearer <player key>`. A key is `rsk1_` followed by 32 random bytes in base64url. A key
whose player ID already belongs to another key is refused with status 409.

| Route | Purpose |
| --- | --- |
| `GET api/config` | Variants, time controls and the push key |
| `GET api/variants/:hash` | Definition of a variant used by a game, even if no longer offered |
| `GET api/me` 🔑 | `{ id, name }` |
| `PUT api/me` 🔑 | Set the name: `{ name }` |
| `GET api/me/games` 🔑 | The player's games, latest first, with `moveCount` in place of `moves` |
| `POST api/me/push` 🔑 | Save a push subscription |
| `DELETE api/me/push` 🔑 | Remove one: `{ endpoint }` |
| `POST api/games` 🔑 | Create: `{ variant, seat, timeControl }` |
| `GET api/games/:id` | A game |
| `POST api/games/:id/join` 🔑 | Take the free seat |
| `POST api/games/:id/actions` 🔑 | Act in a game |

`seat` is `white`, `black`, `random` or `both`. `timeControl` is the name of a configured one, or null.

## Actions

| `type` | Notes |
| --- | --- |
| `move` | Also `move`, such as `"Ac2-Ac3"` or `"Ec4-Ec5=Q"`, and `ply`, the number of moves already made |
| `resign` | |
| `draw-offer` | Accepts instead, if the opponent has already offered |
| `draw-accept` | |
| `draw-decline` | Also withdraws one's own offer |
| `draw-claim` | Claims a draw by repetition |
| `cancel` | Before an opponent has joined |

Status 409 means the game was not in the state the client expected, and 422 that the move is illegal.

## Game

```json
{
  "id": "k7m2-9qxd-4tzw",
  "variant": { "hash": "…", "id": "standard", "name": "Standard Rules" },
  "players": { "white": { "id": "7KQ2-…", "name": "Ada" }, "black": null },
  "status": "open",
  "result": null,
  "reason": null,
  "timeControl": null,
  "drawOffer": null,
  "createdAt": 1780000000000, "startedAt": null, "endedAt": null, "updatedAt": 1780000000000,
  "moves": [{ "move": "Ac2-Ac3", "at": 1780000000000 }],
  "serverTime": 1780000000000
}
```

- `status`: `open`, `active` or `finished`
- `result`: `1-0`, `0-1`, `1/2-1/2`, or `*` for a cancelled game
- `reason`: `checkmate`, `resignation`, `timeout`, `stalemate`, `dead-position`, `agreement`, `repetition` or `cancelled`

## Live updates

A WebSocket at `api/live` carries JSON text messages. It only reports changes; actions use HTTP.

| Client sends | Meaning |
| --- | --- |
| `{ "type": "hello", "key", "visible" }` | Identifies the player, to receive changes to all their games |
| `{ "type": "watch", "game" }` | Also receive changes to this game; replaces any earlier one |
| `{ "type": "unwatch" }` | |
| `{ "type": "visible", "value" }` | Whether the app is in view, which decides if push messages are sent |

| Server sends | Meaning |
| --- | --- |
| `{ "type": "ready", "player" }` | Reply to `hello` |
| `{ "type": "game", "game", "event" }` | The whole game after a change |

`event` has a `type` (`joined`, `moved`, `draw-offered`, `draw-declined`, `draw-withdrawn` or `finished`) and `by`, a colour.
Moves add `notation`, with a thin space (U+2009) after the piece letter, and `check`.
