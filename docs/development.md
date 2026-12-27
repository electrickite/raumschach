# Development

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run the server, restarting when server or shared files change |
| `npm test` | Run all tests with Node's test runner |
| `npm run build:assets` | Regenerate models and icons from `reference/pieces` |
| `npm run analyze:material` | Find [material that cannot give checkmate](variants.md#rules) |

Client files are served as they are, so reload the page to see a change.

## Tests

| File | Covers |
| --- | --- |
| `engine.test.js` | Movement, check, mate and draws, using the examples in the reference rules |
| `variant.test.js` | Variant checking and unusual boards |
| `clock.test.js` | Time controls |
| `config.test.js` | Merging configuration files, and HTTPS |
| `identity.test.js` | Player IDs that clash |
| `server.test.js` | The API, permissions and static files, in a subdirectory |
| `live.test.js` | Live updates, clocks running out and the WebSocket protocol |
| `storage.test.js` | Migrations and restarts |
| `push.test.js`, `qr.test.js` | Comparison with the published standards |
| `contrast.test.js` | Colour contrast in both schemes |

The client's pages have no automated tests in the project. Check changes in a browser, in both colour schemes, at phone and
desktop widths, and with the keyboard alone.

## Generated assets

`build-models.js` turns the STL files into compact `.mesh` files, whose layout is described at the top of that script. It
turns the knight and unicorn to face the opponent, adds a cross to the king, lengthens the points of the queen's crown and
makes the pawn smaller. `build-icons.js`
renders the app icons from the same models. The 2D pieces are drawn by hand in `client/js/lib/pieces.js`.

The results are committed, so running the app does not need these scripts.

## Conventions

- Every source file starts with a comment saying what it is for. Other comments only explain what is not obvious.
- Client addresses are relative, so the app works in a subdirectory. Never start one with `/`.
- Rules belong in `shared/`, never in the client or server alone.
- Prefer platform features. Add a dependency only for something hard that it does well without dependencies of its own.
- After changing `client/`, no version number needs updating: the service worker always tries the network first.
