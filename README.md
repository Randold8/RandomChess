# Random Chess

## Run the multiplayer server

Use Node.js 24 or later.

```sh
pnpm install --frozen-lockfile
node server.mjs
```

Open [Random Chess](http://127.0.0.1:4173/) in two tabs or browser windows. Create a publicly listed room with an optional password and join it from the other window. Claim opposite colors and lock in. Other windows can join the same room as spectators. Closing a seated player's connection returns the room to waiting and opens their seat. After a game, both players can vote to rematch, or either can end the match and return the room to waiting.

The server listens on `127.0.0.1:4173` by default. Set `HOST` and `PORT` for your deployment. For example, use `HOST=0.0.0.0 PORT=4173 node server.mjs` in a POSIX shell to listen on all interfaces. If using an HTTPS reverse proxy, preserve the browser's Host header and forward WebSocket upgrades at `/play-socket`. Rooms and matches live in memory on one server process and reset when it restarts.

Lobby commands use JSON. Turns use the versioned binary protocol in `src/multiplayer/packets.ts`. An ordinary move uses five bytes of application data while the match generation and ply each fit in one byte. The server validates the move and broadcasts the accepted action and any random rolls it consumed. New spectators replay accepted turns without animating the history, then receive live turns on the same connection.

## Play on one device

Open [local play](http://127.0.0.1:4173/local) to share one board. Each side starts with one copy of every prototype card in both online and local games. Click a piece and then a highlighted destination, or drag the piece onto its destination. Select a card to highlight its targets. Select one or two adjacent pawns for Onslaught, then click Play card. Topsy Turvy plays as soon as you choose a friendly pawn. Telekinesis asks for the pawn and then its destination. The arrow keys move focus around the board and Enter selects a square.

The board and pieces are rendered in 3D when WebGL is available. Hold the right mouse button and drag over the 3D board to look around. Release the button to ease the camera back into the playing position. Scroll over the board to adjust zoom at any time. Reduced-motion mode applies board changes and camera resets immediately.

## Kings and Matriarchy

Kings can be captured. A player stays in the game while they have at least one king. Losing the last king is checkmate. An ordinary move or jump must leave at least one of your kings safe after the turn resolves. Castling also requires a safe king at the start and while crossing. Cards can leave all of your kings exposed or remove your last king outright. Taking the opposing last king wins immediately if you still have a king. A player who still has a king but has no legal move or card is stalemated.

Select **Matriarchy** and click one of your queens to turn it into a king on the same square. This uses your turn and preserves the piece’s ID, effects, and move history.

## Three-Ring Circus

Select Three-Ring Circus and click Play card. The board turns 90° clockwise at the end of this turn and the next three turns. The board carries every piece, while move directions and promotion ranks stay aligned with the player’s view. For example, a pawn still moves toward the opponent’s side of the screen after the board turns.

Rotating keeps piece IDs, effects, and movement history. Castling becomes available again when the board returns to its starting orientation if the original pieces have kept their rights. A turn that rotates the board clears en passant.

## Expansion

Select **Expansion** and click a dashed tile preview. Each play adds one normal tile that shares a side with the board, including tiles placed by an earlier Expansion. Adding a tile zooms out only if the board needs more room. Camera movement and board rotation keep the selected zoom. Sliding moves stop at gaps, and moving or jumping to a tile with void straight ahead on the far side triggers promotion or crowning.

## Holy Hell

Play **Holy Hell** once to activate it for your side for the rest of the game. Each en passant capture you complete destroys one randomly chosen enemy king. Holy Hell triggers on the capture itself. An opposing double-step still uses ordinary king-safety checks and shows no warning from this card. In 3D, the king fills with golden light for two seconds, then shatters. Its fragments ricochet off the board and nearby pieces. Reduced-motion mode removes the king immediately.

## Jail

Select **Jail** and choose a piece of either color. White sends it to **j5** and Black sends it to **−b4**. The card creates the tile on first use, and its destination must be empty. Knights can leap across the void in either direction. Expansion can build a bridge to a jail tile, and Three-Ring Circus rotates it with the rest of the board.

## Raised and lowered tiles

Choose **Raised & lowered** under **Next board**, then click **New game**. Gold tiles are raised platforms and blue-green tiles are lowered pits. In any game, play **Raise Tile** or **Lower Tile** and choose a highlighted square to change its elevation by one level. The tile slides up or down in 3D and carries any piece sitting on it.

- A raised tile stops a move that follows a path from regular height. Entering one uses a legal adjacent move and ends the turn. From a raised tile, normal moves can travel across terrain at the same height and can land on ordinary or lowered tiles.
- Lowered tiles leave paths open. A piece in a lowered tile can only leave with a legal adjacent move. Pieces with distinct move and capture patterns, including pawns and jumpers, cannot capture or give check from below. A jump chain ends if it lands in a lowered tile.
- An adjacent move must follow the piece’s usual geometry, which means a knight can leap past a raised tile, can land in a lowered tile, and then has no adjacent exit. Castling requires ordinary tiles. Three-Ring Circus turns the terrain and pieces together.

Use `terrain` and `extraTiles` in the options for `createPosition` to set up a custom layout. Card plans can supply `addTiles` and terrain changes alongside piece changes. Within the original 8×8, squares keep their algebraic names. `squareAt(file, rank)` addresses the entire grid using zero-based coordinates, with `a1` at `(0, 0)`. Custom pieces can use `board.offset` to find a playable tile on the current layout.

## Rules engine

The TypeScript rules engine runs on Node.js 24+ with no dependencies. Run `node --test` to check the rules, binary packets, and room lifecycle over WebSockets.

```ts
import { applyAction, createGame, gameStatus, legalActions } from './src/engine.ts';

const start = createGame({ white: ['jumper'] });
const next = applyAction(start, { type: 'playCard', card: 'jumper', target: 'd2' });

console.log(gameStatus(next));
console.log(legalActions(next));
```

`createPosition` sets up a board for testing. `pieceAt` reads an algebraic square. Every accepted action returns a new state and advances the turn once. `legalActions` and `gameStatus` consider moves, jumps, and available card plays.

An uncrowned jumper steps into an empty square diagonally forward or jumps over an opposing piece into an empty square. Starting a capture is optional. Once a jump starts, submit the full capture chain as an ordered list of landing squares. Reaching the far rank crowns the jumper and finishes the action. Crowned jumpers can step and jump in either direction. A jumper can capture kings mid-chain as it would any other enemy piece.

A pawn can double-step on its first move from any square with a clear path and destination. Effects that move the pawn for it leave that move available. A straight double-step that ends as a pawn can be captured en passant on the next turn.

The engine handles standard chess moves, castling, en passant, promotion, checkmate, and stalemate. This version takes starting hands explicitly. Decks, card draws, and additional draw conditions are outside the current implementation.

## Legacy cards

| Card | Effect |
| --- | --- |
| Onslaught | Advance one friendly pawn or two adjacent friendly pawns one square into empty squares. Pawns can be adjacent by a side or a corner. |
| Polymorph | Turn a bishop or rook of either color into a knight. |
| Bizarre Mutation | Turn a pawn of either color into a jumper. |
| Draught | Turn a rook, bishop, or knight of either color into a jumper. |
| Telekinesis | Move an enemy pawn one square orthogonally into an empty square. |
| Topsy Turvy | Permanently give one of your unmarked pawns diagonal forward movement and straight-ahead captures. A pawn taking its first move can take a clear two-square diagonal step. |

The prototype’s staged targeting now uses the engine’s legal actions for both highlights and final validation. Card changes resolve together. Transformations keep piece IDs and effects, and Topsy Turvy stays attached when the pawn moves. Onslaught and Telekinesis keep the legacy behavior of leaving a pawn on the board when a card pushes it to its promotion rank. Ordinary moves still use the promotion picker.

For engine calls, use `target` for a transformation, `target` and `choices: [destination]` for Telekinesis, and `choices` for the pawn squares in Onslaught or the single pawn square in Topsy Turvy. Onslaught accepts either selection order. `legacyCardIds` supplies the six card IDs for starting hands.

## Extending the rules

- Add a subclass of `Piece` and implement `moves` and `attacks`. Movement returns plans containing the action and its square changes. Attacks are queried separately for check and castling. Pass an instance of your class to `createPosition` to try it in a match.
- Each piece has a match-local `id`. Ordinary moves reuse the instance, and promotion, crowning, and the Jumper card preserve its ID and effects on a new instance. Use `board.squareOf(id)` to follow a piece across turns. `board.hasTakenTurn(id)` records when that piece was chosen for a move or jump. The board rejects duplicate IDs.
- Build a match-specific ruleset with `standardRules.with({ cards, pieceEffects, scheduledEffects })`. A card proposes target choices and atomic square changes. Use `piece.withEffects(...)` to make a copy with new effect data. Registered effects can modify the piece’s moves and threats.
- Card plans can grant a registered `playerEffect` that stays with the casting side. Its `afterEnPassant` hook runs on committed captures. `applyAction` accepts an optional random source returning a value in `[0, 1)` for reproducible tests.
- A card can also schedule an effect for an absolute `afterPly`. The engine runs due effects in queue order after the action for that ply. The final board determines whether either player has lost their last king. If both players lose their last king on a single turn, the game is a draw. Card planners, piece hooks, and scheduled handlers should produce the same result for the same input, since the engine also runs them while evaluating legal actions.

The tests in `test/extensions.test.ts` demonstrate a custom piece, a multi-piece card that blocks check, and an effect that follows a moving piece by ID. These extension examples are test fixtures.
