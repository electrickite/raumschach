# Variants

Each JSON file in `config/variants` is one variant. Add a file and restart the server to offer it for new games. The server
checks every file at start and reports all problems it finds.

The variants in `config/default/variants` are part of the project. To change one, create a file of the same name in
`config/variants` with only the [values that differ](configuration.md). To withdraw one, let that file contain
`{ "enabled": false }`, and if it is the default, choose another with `defaultVariant`.

[standard.json](../config/default/variants/standard.json) contains the rules from the reference directory and is the best starting
point to copy.

Every game stores a copy of its variant, so editing or removing a file never affects games already created.

## Structure

```json
{
  "id": "standard",
  "name": "Standard Rules",
  "description": "Shown when creating a game and on the rules page.",
  "board": { "files": 5, "ranks": 5, "levels": 5 },
  "pieces": { "K": { }, "Q": { } },
  "setup": { "E": [ ], "A": [ ] },
  "rules": { "repetitionClaim": 3, "deadMaterial": [ ] }
}
```

- `id` uses lower-case letters, digits and hyphens, and must be unique.
- Each board dimension can be from 1 to 10.

## Pieces

Keys are single upper-case letters.

| Property | Meaning |
| --- | --- |
| `name` | Required. |
| `description` | How it moves, for the rules page. |
| `royal` | `true` for a piece that must not be captured. Each side needs at least one. |
| `icon` | 2D artwork: `king`, `queen`, `rook`, `bishop`, `knight`, `unicorn` or `pawn`. Anything else shows the letter. |
| `model` | 3D model, from the same names. Anything else uses the pawn model. |
| `moves` | List of move rules. The piece can use any of them. |
| `promotion` | `{ "to": ["Q", …], "zone": … }`. Promotion is compulsory on reaching the zone. |

### Move rules

| Property | Meaning |
| --- | --- |
| `directions` | Any of `face` (6 directions), `edge` (12) and `corner` (8). |
| `vectors` | Steps as `[file, rank, level]`. A step passes over whatever lies between its ends. |
| `symmetric` | `true` to add every reordering and sign change of the vectors. `[0, 1, 2]` becomes all 24 knight moves. |
| `range` | How often the step may be repeated until blocked: a number, or `"unlimited"`. Default 1. |
| `mode` | `"any"` (default), `"move"` for moves without capture only, or `"capture"` for captures only. |
| `from` | Limits the rule to a zone, such as a pawn's double step from its starting rank. |

Write vectors from White's side. For Black, the rank and level parts are reversed, so `[0, 1, 0]` is one step forward for
both players.

```json
{ "vectors": [[0, 1, 0]], "range": 2, "mode": "move",
  "from": { "white": { "ranks": [2] }, "black": { "ranks": [4] } } }
```

### Zones

A zone names cells for each colour by `levels`, `ranks` and `files`. A cell must match all that are given:

```json
{ "white": { "levels": ["E"], "ranks": [5] }, "black": { "levels": ["A"], "ranks": [1] } }
```

## Setup

For each level, list the ranks from the furthest to the nearest as seen by White, with one character per file: upper case
for White, lower case for Black and `.` for an empty cell. Levels left out are empty.

## Rules

- `repetitionClaim`: how many times a position must occur before a draw can be claimed, or `false` for never.
- `deadMaterial`: sets of pieces, besides one royal piece each, with which checkmate is impossible. The game is drawn when
  only these remain. Upper and lower case separate the two sides, and either colour may hold either side. Bare kings are
  always a draw. In the standard rules a king and a single rook cannot give checkmate, unlike in ordinary chess.

`npm run analyze:material -- config/variants/yours.json` works out this list by checking every placement of up to two extra
pieces.

## Not supported

Castling, en passant, passing a turn, more than two players, and goals other than checkmate.
