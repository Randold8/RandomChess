# Random Chess

Modeling and previewing assets in Blender is covered in the [Blender workflow](art/blender/README.md).

## Run the multiplayer server

Use Node.js 24 or later.

```sh
pnpm install --frozen-lockfile
node server.mjs
```

Open [Random Chess](http://127.0.0.1:4173/) in two tabs or browser windows. Create a publicly listed room with an optional password and join it from the other window. Claim opposite colors and lock in. Other windows can join the same room as spectators. Closing a seated player's connection returns the room to waiting and opens their seat. After a game, both players can vote to rematch, or either can end the match and return the room to waiting.

Use **Copy room link** in a room to share its four-character, case-sensitive code. Opening a link such as `/random-chess/#Az-_` joins the room directly. You can claim an open seat before a match begins, or watch as a spectator once it has started. Password-protected rooms still ask for their password.

The server listens on `127.0.0.1:4173` by default. Set `HOST` and `PORT` to change the listener. Set `BASE_PATH` to mount the game at a path such as `/random-chess`. If using an HTTPS reverse proxy, preserve the browser's Host header and forward WebSocket upgrades at `/play-socket` under that base path. Rooms and matches live in memory on one server process and reset when it restarts.

**Testing** starts both players with one copy of every room card. **Random** starts with empty hands. Each player votes for the number of their own turns between draws when locking in. The match uses the mean of the votes and flips a coin if the mean falls between two integers. Players draw privately from one shared deck without replacement. The first refill swaps the players’ previous card pools. When those pools run out, the next refill opens a fresh shared deck and repeats the cycle.

Lobby commands use JSON. Match actions use the versioned binary protocol in `src/multiplayer/packets.ts`. An ordinary move uses five bytes of application data while the match generation and action sequence each fit in one byte. The server validates and broadcasts accepted actions and any random rolls they consumed. A scheduled draw adds a card ID to the drawing player’s copy of the packet. New spectators replay accepted actions without animating the history, then receive live actions on the same connection.

## Deploy under a homepage with Coolify

Create a separate application from the Random Chess Git repository using these settings.

| Setting | Value |
| --- | --- |
| Branch | `main` |
| Build pack | Dockerfile |
| Base directory | `/` |
| Dockerfile location | `/Dockerfile` |
| Ports Exposes | `4173` |
| Domains | `https://website.tech/random-chess` |
| Advanced → Proxy → Path prefixes | Keep paths as-is |
| Runtime environment variable | `BASE_PATH=/random-chess` |

Use your own domain and link to `/random-chess/` from your homepage. After deployment, open the game in two tabs and join the same room to verify the WebSocket route at `/random-chess/play-socket`. Local play is available at `/random-chess/local`.

For updates, push a commit to the configured branch and select **Redeploy**. With a GitHub App connection, select **Deploy on push (webhooks)** under **Advanced → Deployment** to deploy new commits automatically. Redeploy between matches because replacing the game container clears active rooms.

## Play on one device

Open [local play](http://127.0.0.1:4173/local) to share one board. Each side starts with one copy of every prototype card in local play and online Testing. Click a piece and then a highlighted destination, or drag the piece onto its destination. Hover over a tile or focus it with the keyboard to see its profile and any piece on it. Hover over a card on the shelf to enlarge it, then click to select its targets. A complete selection plays the card. When a card allows fewer targets, choose them and click Play card to confirm. The arrow keys move focus around the board and Enter selects a square.

Edit the pawn names and titles in [ui/piece-names.ts](ui/piece-names.ts).

The board and pieces are rendered in 3D when WebGL is available. Hold the right mouse button and drag over the 3D board to look around. Release the button to ease the camera back into the playing position. Scroll over the board to adjust zoom at any time. Reduced-motion mode applies board changes and camera resets immediately.

## Kings and Matriarchy

Kings can be captured. A player stays in the game while they have at least one king. Losing the last king is checkmate. An ordinary move or jump must leave at least one of your kings safe after the turn resolves. Castling also requires a safe king at the start and while crossing. Cards can leave all of your kings exposed or remove your last king outright. Taking the opposing last king wins immediately if you still have a king. If no move or card is legal, pass the turn.

Select **Matriarchy** and click one of your queens to give her king status. She keeps her queen moves, ID, effects, and move history. Crowning her uses your turn.

- **Prince and Pauper** turns one of your pawns into a king and one of your existing kings into a pawn in the same turn.
- **Secret Handshake** grants king status to the rook after your next legal castle. The rook keeps its movement and capture rules.
- **Guts and Glory** grants king status to one of your rooks that has already captured a piece. The rook keeps its movement and capture rules.
- **Vow of Absolution** grants king status to one of your bishops. The bishop can still move diagonally to empty squares and can no longer capture or threaten a king.

Pieces with king status count toward check and king elimination. Any piece with king status and a different movement type wears a floating crown.

## Ultimatum

Select a friendly queen and aim with the cursor. Queen symbols preview the line, and clicking any tile on it commits the card. At the end of your next turn, if the same queen is still on her starting tile, she captures the first piece on the line if it is an enemy she can reach. You can clear a friendly blocker on that turn or use the turn to do something elsewhere. The line travels with the tiles during Three-Ring Circus. The captured piece tumbles and ricochets off pieces in its way.

## Chessdle

Select **Chessdle** and choose any enemy piece, including a king. Fill five slots with symbols in your color. Each slot can use any of the six standard chess pieces, including repeats.

Your opponent starts the challenge before taking their turn. The two-minute timer starts when they press **Start**, and they have five guesses. Green marks an exact match and yellow marks a symbol that belongs in another slot. In online play, the challenger can watch the submitted guesses and their scores as they come in. The solver can press **Forfeit** at any time before the result. The answer is revealed at the end. The solver can then return to the board immediately, or play resumes automatically after eight seconds. On a loss, the selected piece is destroyed as play resumes.

## Graveyards and Actual Zombies

White’s graveyard is below the inspector on the left, and Black’s is below the match panel on the right. Each piece symbol represents a type that side has lost. A circled number shows how many of that type are in the graveyard.

**Actual Zombies** raises one to three pawns from your graveyard. Choose empty tiles on rank 2 for White or rank 7 for Black, then play the card. Raised pieces have a green tint and keep their zombie status through promotion. A zombie dies as soon as it captures, and its graveyard records the piece type it was when it died.

**Grave Robbery** takes one copy of the highest-value piece from your opponent’s graveyard. Choose an empty tile on your back rank to raise it as a zombie of your color. It uses the game’s piece values, with ties between three-point pieces resolved in king, bishop, knight order.

**Three Pawns in a Trenchcoat** combines three of your non-royal pawns. Choose the pawn that will wear the disguise and two friendly pawns adjacent to it. The disguise moves and counts as a king. When a piece captures it, the three original pawns reappear on the nearest open tiles. Any pawn with no available tile goes to the graveyard.

## Precious Silver, Stars, and Mind Control

- **Precious Silver** sacrifices one of your bishops to convert an enemy one square away horizontally or vertically. The converted piece keeps its type and statuses.
- **Stars** links one of your rooks to an enemy piece. The rook can capture only that enemy, even if it moves. After a quiet move, choose a one-tile orthogonal step when one is available. The step can capture the marked piece. The effect ends when the target leaves the board.
- **Mind Control** spends your turn on a move by an enemy piece using its own color and movement rules. You can choose a promotion or complete a jump chain when the piece can make one.

## Three-Ring Circus

Select **Three-Ring Circus**, click **Play card**, and choose a clockwise or counterclockwise quarter-turn. On your next two turns you choose a quarter-turn before playing and again after choosing your move or card. The board returns to its original orientation after six completed turns, counting the cast. Move directions and promotion ranks stay aligned with the player’s view as tiles and pieces rotate.

Rotating keeps piece IDs, effects, and movement history. Castling becomes available again when the board returns to its starting orientation if the original pieces have kept their rights. A turn that rotates the board clears en passant.

## Expansion

Select **Expansion** and point to or focus a preview to highlight its entire row or column. Click anywhere on the highlighted strip to build it. A partially built edge fills its gaps before growing farther out. Adding tiles zooms out only if the board needs more room. Sliding moves stop at gaps.

## Promotion and Move the Goalpost

Pawns promote on rank 8 for White and rank 1 for Black. Tiles added alongside those ranks or farther toward enemy territory promote pieces for the same side. A pawn can become a queen, rook, bishop, knight, king, or crowned jumper. An uncrowned jumper crowns automatically when it lands on one of its side’s promotion tiles.

**Move the Goalpost** moves your promotion line one rank toward your side. The original promotion tiles stay eligible, and any of your pawns already on the added rank promote at the start of your next turn. The promotion lines stay fixed when Three-Ring Circus rotates the board, and any pawn that has already earned a promotion keeps it through the rotation.

## Holy Hell

Play **Holy Hell** once to activate it for your side for the rest of the game. Each en passant capture you complete destroys one randomly chosen enemy king. Holy Hell triggers on the capture itself. An opposing double-step still uses ordinary king-safety checks and shows no warning from this card. In 3D, the king fills with golden light for two seconds, then shatters. Its fragments ricochet off the board and nearby pieces. Reduced-motion mode removes the king immediately.

## Jail

Select **Jail** and choose a non-royal piece of either color. The card creates the caster’s jail tile on first use. It must be empty. The prisoner cannot move or be captured for the next six completed turns. It returns to its original tile if available, or to the nearest available tile. Three-Ring Circus rotates both the jail and the return location with the board.

## Raised and lowered tiles

Choose **Raised & lowered** under **Next board**, then click **New game**. Gold tiles are raised platforms and blue-green tiles are lowered pits. **Raise Tile** raises one tile one level. **Lower Tile** lowers a tile one level per selection and gives you two selections. You can select the same tile twice if it still exists after the first selection. Lowering a pit removes the tile and any piece on it.

- A raised tile stops a move that follows a path from regular height. Entering one uses a legal adjacent move and ends the turn. From a raised tile, normal moves can travel across terrain at the same height and can land on ordinary or lowered tiles.
- Lowered tiles leave paths open. A piece in a lowered tile can only leave with a legal adjacent move. Pieces with distinct move and capture patterns, including pawns and jumpers, cannot capture or give check from below. A jump chain ends if it lands in a lowered tile.
- A knight can leap past a raised tile. From a lowered tile, it can step or capture one square orthogonally. Castling requires ordinary tiles. Three-Ring Circus turns the terrain and pieces together.

Use `terrain` and `extraTiles` in the options for `createPosition` to set up a custom layout. Card plans can supply `addTiles`, `removeTiles`, and terrain changes alongside piece changes. Within the original 8×8, squares keep their algebraic names. `squareAt(file, rank)` addresses the entire grid using zero-based coordinates, with `a1` at `(0, 0)`. Custom pieces can use `board.offset` to find a playable tile on the current layout.

## Rules engine

The TypeScript rules engine runs on Node.js 24+ with no dependencies. Run `node --test` to check the rules, binary packets, and room lifecycle over WebSockets.

```ts
import { applyAction, createGame, gameStatus, legalActions } from './src/engine.ts';

const start = createGame({ white: ['bizarreMutation'] });
const next = applyAction(start, { type: 'playCard', card: 'bizarreMutation', target: 'd2' });

console.log(gameStatus(next));
console.log(legalActions(next));
```

`createPosition` sets up a board for testing. `pieceAt` reads an algebraic square. Every accepted action returns a new state. A start-of-turn `promote` action advances the action sequence and keeps the same player and ply. `legalActions` offers promotions in order before allowing normal play.

An uncrowned jumper steps one square diagonally forward or jumps over an adjacent enemy into the empty square beyond. Landing on a promotion tile crowns it and finishes the action. A crowned jumper can slide any distance along a clear diagonal. To capture, it jumps over the first enemy on the diagonal and may land on any reachable empty tile beyond that piece. Starting a capture is optional. Once a jump starts, submit the full chain as an ordered list of landing squares. A jumper can capture kings mid-chain as it would any other enemy piece.

A pawn can double-step on its first move from any square with a clear path and destination. Effects that move the pawn for it leave that move available. A straight double-step that ends as a pawn can be captured en passant on the next turn.

The engine handles standard chess moves, castling, en passant, promotion, and king elimination. This version takes starting hands explicitly.

## Legacy cards

| Card | Effect |
| --- | --- |
| Onslaught | Advance one friendly pawn or two adjacent friendly pawns one square into empty squares. Pawns can be adjacent by a side or a corner. |
| Polymorph | Turn a bishop or rook of either color into a knight. |
| Bizarre Mutation | Turn a pawn of either color into a jumper. |
| Draught | Turn a rook, bishop, or knight of either color into a jumper. |
| Telekinesis | Move an enemy pawn one square orthogonally into an empty square. |
| Topsy Turvy | Permanently give an unmarked pawn of either color diagonal forward movement and straight-ahead captures. A pawn taking its first move can take a clear two-square diagonal step. |

The prototype’s staged targeting uses the engine’s legal actions for highlights and final validation. Card changes resolve together. Transformations keep piece IDs and effects, and Topsy Turvy stays attached when the pawn moves. Onslaught and Telekinesis queue a promotion for each pawn pushed onto a promotion tile. Its owner chooses each promotion in turn at the start of their next turn, before moving or playing a card. Pawns that reach a promotion tile on their own move use the picker as part of that move.

For engine calls, use `target` for a transformation, `target` and `choices: [destination]` for Telekinesis, and `choices` for the pawn squares in Onslaught or the single pawn square in Topsy Turvy. Onslaught accepts either selection order. `legacyCardIds` supplies the six card IDs for starting hands.

## Extending the rules

- Each piece exposes its material value in pawns as `piece.materialValue`. Set an explicit value with the setup field `materialValueOverride` or create an updated piece with `piece.withMaterialValue(value)`. An explicit value follows the piece through transformations. Calling `withMaterialValue()` restores the current kind’s default.

- Add a subclass of `Piece` and implement `moves` and `attacks`. Movement returns plans containing the action and its square changes. Attacks are queried separately for check and castling. Pass an instance of your class to `createPosition` to try it in a match.
- Each piece has a match-local `id`. Ordinary moves reuse the instance, and promotion, crowning, and Bizarre Mutation preserve its ID and effects on a new instance. Use `board.squareOf(id)` to follow a piece across turns. `board.hasTakenTurn(id)` records when that piece was chosen for a move or jump. The board rejects duplicate IDs.
- Build a match-specific ruleset with `standardRules.with({ cards, pieceEffects, scheduledEffects })`. A card proposes target choices and atomic square changes. Use `piece.withEffects(...)` to make a copy with new effect data. Registered effects can modify the piece’s moves and threats.
- Card plans can grant a registered `playerEffect` that stays with the casting side. Its `afterEnPassant` hook runs on committed captures. `applyAction` accepts an optional random source returning a value in `[0, 1)` for reproducible tests.
- A card can also schedule an effect for an absolute `afterPly`. The engine runs due effects in queue order after the action for that ply. The final board determines whether either player has lost their last king. If both players lose their last king on a single turn, the game is a draw. Card planners, piece hooks, and scheduled handlers should produce the same result for the same input, since the engine also runs them while evaluating legal actions.

The tests in `test/extensions.test.ts` demonstrate a custom piece, a multi-piece card that blocks check, and an effect that follows a moving piece by ID. These extension examples are test fixtures.
