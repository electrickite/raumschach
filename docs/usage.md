# Using the app

## Starting and joining a game

1. Choose **New**, pick a colour, rules and an optional time control, then **Create game**.
2. Send your friend the link, the game ID or the QR code. The first person to join takes the free colour. The app asks them
   for a display name if they have not set one.
3. To join a game you were invited to, open the link, or enter the ID on the **Games** page.

Choose **Both sides** to play alone or to share one device. If nobody has joined your game yet, you can also take the
second colour from the invitation panel.

Anyone else who opens the link can watch, live or after the game has ended.

You can play any number of games at once. The **Games** page groups them into *Your move*, *Waiting*, *Watching* and
*Finished*, and the number beside **Games** shows how many are waiting for you. **Current game** returns to the game you
opened last.

## The board

- **2D** shows each level side by side with the top level first. **3D** shows the stack. **Both** is offered on wide
  screens. The app starts with both, or with the default view chosen in *Settings*; narrow screens show 2D in place of both.
- **Flip** turns the board round. Black sees it from Black's side to begin with.
- Choose any piece, of either colour, to see where it can go. A dot marks a move and a ring marks a capture. Filled red
  marks are moves you can make now; purple marks show what a piece could do if it were its turn.
- With a mouse, the pointer shows what you can do: an open hand over a piece you can move, a pointing finger over a cell it
  can move to, and a crossed circle where choosing something will not make a move.
- In 3D, drag empty space to turn the board, and pinch or scroll to zoom. The slider below the camera buttons sets the space
  between levels.
- **Cell colours** in *Settings* offers two colours, or four that show which cells each unicorn can reach. Like all settings,
  it applies to your device only, not to the game.

## Making a move

Use whichever suits you:

- choose a piece, then a marked cell;
- drag a piece to a marked cell, in 2D or 3D;
- open *Make a move* and use the **Piece** and **To** lists.

**Settings** has an option to confirm each move before it is sent. Moves cannot be taken back.

### Keyboard

| Where | Keys |
| --- | --- |
| 2D board | Arrows move within a level, Page Up and Page Down change level, Enter selects, Escape clears |
| 3D board | Arrows turn the board, `+` and `-` zoom, `0` resets the view |

## Notation

A move is written as piece, starting cell, `-` or `x` for a capture, and target cell: `N Ab1-Bb3`, `B Ba1xEa4`. Pawns have
no letter. `=Q` shows a promotion, `+` check and `#` checkmate. The list of moves ends with the result and how it came about.

## Ending a game

*Actions* holds resigning and offering, accepting, declining or withdrawing a draw. Making a move declines your opponent's
offer. When a position has occurred three times, **Claim draw by repetition** appears. Checkmate, stalemate, running out of
time and positions where neither side has enough pieces to give checkmate end the game automatically.

## Time controls

Clocks start once both players have made their first move. A game has either a bank of time for each player, which may grow
with every move, or a fixed time for every move.

## Your identity

There are no accounts. On your first visit the app creates a secret **player key** and keeps it in the browser.

- **Player ID.** A public fingerprint of the key. Names can be copied but IDs cannot, so compare IDs (the person and key
  icon beside a player's name) to be sure who you are playing.
- **Export** (in *Settings*) shows the key as text, a file or a QR code. Anyone who has it can play as you.
- **Import** makes another device the same player. It replaces the key on that device, so export that one first if it has
  games you want to keep.
- **Create new key** makes you a new player with a new ID, for example if someone else may have your key. Your display name
  is kept, but your games stay with the old key.

Clearing the browser's site data deletes the key. Without an export, access to those games cannot be recovered.

## Installing and notifications

- On Android and desktop Chrome or Edge, use **Install app** in *Settings* or the browser's own menu. On iPhone and iPad,
  use *Share > Add to Home Screen*.
- **Turn on notifications** in *Settings* tells you about moves, draw offers and results while the app is closed. You are not
  notified while the app is open in front of you. On iPhone and iPad, install the app first.

Both need the server to be reached over HTTPS (or `localhost`).
