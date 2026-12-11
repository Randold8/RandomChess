import {
  actualZombiesCard, adjacent, applyAction, areAdjacent, boardRotationCard, charlieHorseCard, checkedKingSquares, chessdleCard, darkBargainCard, expansionCard, gameStatus, graveRobberyCard, graveRobberyPiece, gutsAndGloryCard, holyHellCard, ilVaticanoCard, isSquare, kingMeCard, opponent,
  jailCard, jailSquares, Jumper, legalActions, lowerTileCard, lowerTileOnce, matriarchyCard, mindControlCard, moveTheGoalpostCard, offWithTheirHeadsCard, paintedRoseSquares, paintTheRosesCard, pieceAt, piggybackCard, preciousSilverCard, princeAndPauperCard, raiseTileCard, rotateSquare,
  secretHandshakeCard, squareAt, squareCoordinates, starredRookTarget, starsCard, suddenlyBishopCard, threePawnsInATrenchcoatCard, throughTheLookingGlassCard, topsyTurvyEffect, ultimatumCard, ultimatumRay, ultimatumSquares, ultimatumStrikeRay,
  endRotationChoices, timewayAidCard, timewayDeadline, vowAbstentionEffect, vowOfAbsolutionCard,
} from '../src/engine.ts';
import type { Action, Board, Card, CardAction, Color, EffectBurst, EffectMove, GameState, Movement, Piece, PieceColor, PieceView, Promotion, RotationDirection, ScheduledEffect, Square, TerrainChanges } from '../src/engine.ts';
import { connectBoardDrag, connectCameraDrag } from './board-drag.ts';
import type { SettleDrop } from './board-drag.ts';
import { illustration } from './illustrations.ts';
import { assignPieceNames } from './piece-names.ts';
import { pieceProfile, profileCenter, profileRadius } from './piece-profile.ts';
import { createBoardScene, knightIrisColor, tileScreenShift, yellowEntranceDuration } from './board-scene.ts';
import type { BoardFrame, DisplayPiece, PieceTravel, TileHighlight, TileTarget } from './board-scene.ts';
import { starsSeed } from './stars-motion.ts';
import { gameTopsyMaterial, setPawnCoatStyle } from './topsy-material.ts';
import { ultimatumDuration, ultimatumHeading, ultimatumMotion } from './ultimatum-motion.ts';
import { pawnSpillDuration, pawnSpillPose, trenchcoatSpills } from './trenchcoat-motion.ts';
import type { PawnSpill } from './trenchcoat-motion.ts';
import { headPopDuration, headPopTiming, paradoxBlastDuration, simulateCaptureKnockback, simulateHeadRoll, simulateKingShatter } from './king-shatter.ts';
import { terrainHeight } from './board-meshes.ts';
import type { FragmentMesh } from './board-meshes.ts';
import { advanceKnightAppearances, advanceKnightMove, knightLastYaw, knightMoveDuration, knightRoute } from './knight-motion.ts';
import type { KnightAppearances } from './knight-motion.ts';
import { buildStrikeLeg, buildTravelLegs, flatTravelKeyframes, sampleLeg, sampleLegIntervals, unwrappedLegs } from './wrap-motion.ts';
import type { TravelLeg } from './wrap-motion.ts';
import { newMatch, replayTurn, turnsUntilDraw } from '../src/multiplayer/game.ts';
import type { RandomMatchView } from '../src/multiplayer/game.ts';
import type { AcceptedPacket } from '../src/multiplayer/packets.ts';
import type { ChessdleReply } from '../src/multiplayer/rooms.ts';
import { ChessdleRound } from '../src/rules/chessdle.ts';
import type { ChessdlePattern, ChessdleView } from '../src/rules/chessdle.ts';
import { createChessdleDialog } from './chessdle.ts';

const symbols: Readonly<Record<string, string | undefined>> = {
  king: '♚', queen: '♛', rook: '♜', bishop: '♝', knight: '♞', pawn: '♟︎',
  jumper: '⛂', crownedJumper: '⛃',
};
const pieceNames: Readonly<Record<string, string | undefined>> = {
  king: 'king', queen: 'queen', rook: 'rook', bishop: 'bishop', knight: 'knight', pawn: 'pawn',
  jumper: 'jumper', crownedJumper: 'crowned jumper',
};
type CardInfo = {
  name: string; targetHint?: string; nextTargetHint?: string; description: string;
  targeting: 'single' | 'sequence' | 'batch' | 'confirm';
  pointerAim?: true;
  fixedTarget?: true;
};
const cardInfo: Readonly<Record<string, CardInfo | undefined>> = {
  onslaught: { name: 'Onslaught', description: 'Advance one friendly pawn or two adjacent friendly pawns one square.', targeting: 'batch' },
  polymorph: { name: 'Polymorph', description: 'Turn any bishop or rook into a knight.', targeting: 'single' },
  bizarreMutation: { name: 'Bizarre Mutation', description: 'Turn any pawn into a jumper.', targeting: 'single' },
  draught: { name: 'Draught', description: 'Turn any rook, bishop, or knight into a jumper.', targeting: 'single' },
  telekinesis: {
    name: 'Telekinesis', targeting: 'sequence', pointerAim: true,
    targetHint: 'Choose an enemy pawn to move.', nextTargetHint: 'Choose the pawn’s highlighted destination.',
    description: 'Move an enemy pawn one square orthogonally.',
  },
  topsyTurvy: { name: 'Topsy Turvy', targetHint: 'Choose an unmarked pawn of either color.', description: 'Make a pawn of either color move diagonally and capture straight ahead.', targeting: 'single' },
  [raiseTileCard]: { name: 'Raise Tile', targetHint: 'Choose a highlighted tile to raise.', description: 'Raise a tile by one level.', targeting: 'single' },
  [lowerTileCard]: { name: 'Lower Tile', targetHint: 'Choose the first tile to lower.', nextTargetHint: 'Choose the second tile to lower.', description: 'Select a tile to lower, twice. Lowering a pit removes it and any piece on it.', targeting: 'sequence' },
  [holyHellCard]: { name: 'Holy Hell', targetHint: 'Play the card to activate Holy Hell for the rest of the game.', description: 'For the rest of the game, each en passant capture you make destroys a random enemy king.', targeting: 'confirm' },
  [jailCard]: { name: 'Jail', description: 'Jail a non-royal piece for six turns. It returns to its original tile or the nearest available tile.', targeting: 'single' },
  [expansionCard]: { name: 'Expansion', targetHint: 'Choose a row or column to build.', description: 'Add a full row along an edge, filling gaps in any partial row.', targeting: 'single' },
  [moveTheGoalpostCard]: { name: 'Move the Goalpost', description: 'Extend the zone of promotion for your pieces by one tile toward your side of the board.', targeting: 'confirm' },
  [matriarchyCard]: { name: 'Matriarchy', targetHint: 'Choose one of your queens to crown.', description: 'Give one of your queens king status. She keeps her queen moves.', targeting: 'single' },
  [princeAndPauperCard]: { name: 'Prince and Pauper', targetHint: 'Choose one of your pawns to promote.', nextTargetHint: 'Choose one of your kings to turn into a pawn.', description: 'Turn one of your pawns into a king and one of your kings into a pawn.', targeting: 'sequence' },
  [secretHandshakeCard]: { name: 'Secret Handshake', targetHint: 'Play the card to crown the rook the next time you castle.', description: 'The next time you castle, the rook gains king status and keeps its rook moves.', targeting: 'confirm' },
  [gutsAndGloryCard]: { name: 'Guts and Glory', targetHint: 'Choose one of your rooks that has made a capture.', description: 'Crown one of your rooks that has captured a piece this game.', targeting: 'single' },
  [vowOfAbsolutionCard]: { name: 'Vow of Absolution', targetHint: 'Choose one of your bishops to crown.', description: 'Crown one of your bishops. It can no longer capture or give check.', targeting: 'single' },
  [ultimatumCard]: {
    name: 'Ultimatum', targeting: 'sequence', pointerAim: true, targetHint: 'Choose one of your queens.',
    nextTargetHint: 'Aim the queen’s strike, then choose a tile on the line.',
    description: 'Mark a line from your queen. At the end of your next turn, if she’s still in place, she captures the first enemy on the line if she can reach it.',
  },
  [offWithTheirHeadsCard]: {
    name: 'Off With Their Heads!', targeting: 'single',
    targetHint: 'Choose an enemy threatening one of your queens.',
    description: 'Destroy a non-king enemy piece that threatens one of your queens.',
  },
  [paintTheRosesCard]: {
    name: 'Paint the Roses', targeting: 'batch', fixedTarget: true,
    description: 'Paint one or two tiles next to your queen red. Enemies can pass over them but cannot land there until she moves.',
  },
  [boardRotationCard]: { name: 'Three-Ring Circus', targetHint: 'Play the card to choose your first rotation.', description: 'For six turns, choose a quarter-turn at the start and end of your turns. The board then returns to normal.', targeting: 'confirm' },
  [chessdleCard]: { name: 'Chessdle', targetHint: 'Choose an enemy piece to put at stake.', description: 'Your opponent has five guesses to solve your pattern and save the piece you choose.', targeting: 'single' },
  [actualZombiesCard]: { name: 'Actual Zombies', description: 'Raise up to three pawns from your graveyard as zombie pawns on their starting line. They die upon capturing.', targeting: 'batch' },
  [threePawnsInATrenchcoatCard]: {
    name: 'Three Pawns in a Trenchcoat', targeting: 'batch', fixedTarget: true,
    description: 'Merge three friendly pawns into a king. Choose the pawn that will wear the disguise and two pawns next to it. When captured, the pawns spill onto the nearest empty tiles.',
  },
  [graveRobberyCard]: {
    name: 'Grave Robbery', targeting: 'single', targetHint: 'Choose an empty tile on your back rank.',
    description: 'Steal the highest-value piece from your opponent’s graveyard and raise it as a zombie on your back rank.',
  },
  [preciousSilverCard]: { name: 'Precious Silver', description: 'Sacrifice a bishop to turn an orthogonally adjacent enemy piece to your color.', targetHint: 'Choose a bishop to sacrifice.', nextTargetHint: 'Choose an adjacent enemy piece to convert.', targeting: 'sequence' },
  [starsCard]: { name: 'Stars', description: 'Mark an enemy for one of your rooks. The rook may capture only that piece and takes a one-tile orthogonal step after moving until the marked piece is gone.', targetHint: 'Choose one of your rooks.', nextTargetHint: 'Choose an enemy piece to mark.', targeting: 'sequence' },
  [mindControlCard]: { name: 'Mind Control', description: 'Make a move as an enemy piece.', targetHint: 'Choose an enemy piece to move.', nextTargetHint: 'Choose a highlighted destination.', targeting: 'sequence' },
  [darkBargainCard]: {
    name: 'Dark Bargain', targeting: 'single', targetHint: 'Choose an empty tile on your back rank.',
    description: 'Summon a rook or bishop to summon on your back rank. At the start of your next turn, pay a terrible price.',
  },
  [piggybackCard]: {
    name: 'Piggyback', targeting: 'sequence', targetHint: 'Choose the pawn to promote.', nextTargetHint: 'Choose an adjacent friendly pawn to merge into it.',
    description: 'Select a friendly pawn. Promote it to a knight by merging an adjacent friendly pawn into it.',
  },
  [timewayAidCard]: {
    name: 'Timeway Aid', targeting: 'single', targetHint: 'Choose an empty tile on your back rank or pawn starting rank.',
    description: 'Receive a queen from the future on your back rank or pawn starting rank. In five turns, send it into the past, or suffer a time paradox!',
  },
  [ilVaticanoCard]: {
    name: 'Il Vaticano', targeting: 'sequence',
    targetHint: 'Choose one of your bishops.', nextTargetHint: 'Choose the partner bishop across the two enemies.',
    description: 'Swap two of your bishops on a rank or file with two adjacent non-king enemy pieces between them, destroying both enemies.',
  },
  [kingMeCard]: {
    name: 'King Me!', targeting: 'single', targetHint: 'Choose one of your jumpers to crown.',
    description: 'Crown one of your jumpers and grant it king status.',
  },
  [suddenlyBishopCard]: {
    name: 'Suddenly Bishop', targeting: 'sequence',
    targetHint: 'Choose one of your threatened pawns.', nextTargetHint: 'Choose an empty neighboring tile for the bishop.',
    description: 'Choose one of your pawns threatened by an enemy piece and summon a bishop onto an empty tile beside it.',
  },
  [throughTheLookingGlassCard]: {
    name: 'Through the Looking-Glass', targeting: 'confirm',
    targetHint: 'Play the card to connect the left and right edges for your pieces.',
    description: 'For the rest of the game, the left and right edges of the board connect for your pieces.',
  },
  [charlieHorseCard]: {
    name: 'Charlie horse! Charlie horse!', targeting: 'single', targetHint: 'Choose a knight of either color.',
    description: 'Select a knight. Whenever your turn starts, it makes a random legal move.',
  },
};

const moveLetters: Record<Promotion, string> = { queen: 'Q', rook: 'R', bishop: 'B', knight: 'N', king: 'K', crownedJumper: 'CJ' };

function byId<Element extends HTMLElement = HTMLElement>(id: string): Element {
  const element = document.getElementById(id);
  if (!element) throw new Error('Missing element: ' + id);
  return element as Element;
}

const board = byId('board');
const boardLayout = byId<HTMLSelectElement>('board-layout');
const stage = byId('board-stage');
const canvas = byId<HTMLCanvasElement>('board-canvas');
const playCard = byId<HTMLButtonElement>('play-card');
const passTurn = byId<HTMLButtonElement>('pass-turn');
const cancelSelection = byId<HTMLButtonElement>('cancel-selection');
const cardContent = byId('card-content');
const cardPreview = byId('card-preview');
const playedCard = byId('played-card');
const pieceProfilePanel = byId('piece-profile');
const tileProfilePanel = byId('tile-profile');
const moveHistory = byId('move-history');
const historyScroll = byId('history-scroll');
const whiteGraveyard = byId('graveyard-white');
const blackGraveyard = byId('graveyard-black');
const promotionDialog = byId<HTMLDialogElement>('promotion');
const promotionTitle = byId('promotion-title');
const promotionOptions = byId('promotion-options');
const rotationDialog = byId<HTMLDialogElement>('circus-rotation');
const cancelPromotion = byId<HTMLButtonElement>('cancel-promotion');
const chessdleDialog = createChessdleDialog(byId<HTMLDialogElement>('chessdle'));

const terrainLayout: TerrainChanges = { c4: 'raised', f5: 'raised', d4: 'lowered', e5: 'lowered' };

function startingState() {
  const terrain = boardLayout.value === 'terrain' ? terrainLayout : undefined;
  return newMatch(terrain);
}

type OnlineControls = {
  color: Color | null;
  matchSeed: string;
  draw?: RandomMatchView;
  canSubmit(): boolean;
  submit(action: Action): void;
  createChessdle(target: Square, pattern: ChessdlePattern, endRotation?: RotationDirection): void;
  replyChessdle(sequence: number, command: ChessdleReply): void;
};
let online: OnlineControls | null = null;
let localChessdle: ChessdleRound | null = null;
let chessdleUpdate: { sequence: number; view: ChessdleView } | null = null;
let localMatchSeed = Math.random().toString(36);
let knightAppearances: KnightAppearances = new Map();
let state = startingState();
const personalNames = new Map<string, string>();
assignPieceNames(personalNames, state.board, localMatchSeed);
let actions = legalActions(state);
let status = gameStatus(state);
let orientation: Color = 'white';
let turnMotion: 'fitting' | 'moving' | 'striking' | 'beheading' | 'shattering' | 'sliding' | 'rotating' | 'summoning' | null = null;
let finishTurnMotion: (() => void) | null = null;
let cancelFlatTravel: (() => void) | null = null;
let deferredTurn: (() => void) | null = null;
let cameraMotion: 'held' | 'returning' | null = null;
let pendingDrop: ReturnType<SettleDrop> | undefined;
const boardBusy = () => turnMotion !== null || cameraMotion !== null || pendingDrop !== undefined;
const canPlayTurn = () => !online || (online.color === state.turn && online.canSubmit());
let selected: Square | null = null;
let focusedSquare: Square = 'e2';
let cardSelected: Card | null = null;
let selectedCardIndex: string | null = null;
let cardSelection: Square[] = [];
let lowerTilePreview: { square: Square; board: Board; animating: boolean; queued?: CardAction } | null = null;
let aimPointer: { x: number; y: number; square?: Square } | null = null;
let inspectedSquare: Square | null = null;
let handPreview: HTMLButtonElement | null = null;
let playedCardTimer: ReturnType<typeof setTimeout> | undefined;
const playedCards: { card: Card; actor: Color }[] = [];
let aimedSquares: readonly Square[] = [];
let flatAimArrow: HTMLElement | null = null;
let jumpPath: Square[] = [];
let rookStepFrom: Square | null = null;
let lastSquares: Square[] = [];
const history: string[] = [];
let builtView: Color | undefined;
let focusUpdate = 0;
const squares = new Map<Square, HTMLButtonElement>();
let scene = createBoardScene(canvas, () => {
  cancelDrag();
  cancelCameraDrag();
  scene = null;
  turnMotion = null;
  cameraMotion = null;
  canvas.hidden = true;
  stage.classList.remove('has-3d');
  if (finishTurnMotion) finishTurnMotion();
  else renderGame();
  playDeferredTurn();
}, { fillViewport: true });
if (scene) {
  stage.classList.add('has-3d');
  canvas.hidden = false;
}

function displayName(color: PieceColor): string {
  return color[0].toUpperCase() + color.slice(1);
}

function pieceClass(piece: PieceView): string {
  const jumperClass = piece.kind === 'jumper' || piece.kind === 'crownedJumper' ? ' jumper' : '';
  return 'piece ' + piece.color + jumperClass + (piece.isZombie ? ' zombie' : '');
}

function pieceSymbol(piece: PieceView): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = pieceClass(piece);
  if (piece.isKing && piece.kind !== 'king') span.classList.add('royal-piece');
  span.textContent = symbols[piece.kind] ?? '?';
  span.setAttribute('aria-hidden', 'true');
  return span;
}

function coordinate(text: string, axis: 'rank' | 'file'): HTMLSpanElement {
  const label = document.createElement('span');
  label.className = 'coordinate ' + axis;
  label.textContent = text;
  label.setAttribute('aria-hidden', 'true');
  return label;
}

function fileLabel(file: number): string {
  if (file < 0) return '−' + fileLabel(-file - 1);
  const letter = String.fromCharCode(97 + file % 26);
  return file < 26 ? letter : fileLabel(Math.floor(file / 26) - 1) + letter;
}

function squareLabel(square: Square): string {
  const [file, rank] = squareCoordinates(square);
  return fileLabel(file) + String(rank + 1);
}

function buildBoard(visible: readonly Square[]) {
  if (builtView === orientation && visible.length === squares.size && visible.every(square => squares.has(square))) return;
  const entries = visible.map(square => {
    const [file, rank] = squareCoordinates(square);
    return orientation === 'white' ? { square, column: file, row: 7 - rank }
      : { square, column: 7 - file, row: rank };
  }).sort((a, b) => a.row - b.row || a.column - b.column);
  const minColumn = Math.min(...entries.map(entry => entry.column));
  const maxColumn = Math.max(...entries.map(entry => entry.column));
  const minRow = entries[0].row;
  const maxRow = entries[entries.length - 1].row;
  stage.style.setProperty('--columns', String(maxColumn - minColumn + 1));
  stage.style.setProperty('--rows', String(maxRow - minRow + 1));
  board.style.setProperty('--grid-center-x', String((minColumn + maxColumn) / 2 - 3.5));
  board.style.setProperty('--grid-center-y', String((minRow + maxRow) / 2 - 3.5));
  const keepFocus = board.contains(document.activeElement);
  if (!visible.includes(focusedSquare)) focusedSquare = state.board.tiles[0];
  builtView = orientation;
  squares.clear();
  const contents = document.createDocumentFragment();
  for (const { square, column, row } of entries) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'square';
    button.dataset.square = square;
    button.tabIndex = focusedSquare === square ? 0 : -1;
    button.style.gridColumn = String(column - minColumn + 1);
    button.style.gridRow = String(row - minRow + 1);
    const stamp = document.createElement('span');
    stamp.className = 'ultimatum-marker';
    stamp.textContent = symbols.queen!;
    stamp.setAttribute('aria-hidden', 'true');
    button.append(stamp);
    const [file, rank] = squareCoordinates(square);
    if (column === 0 && row >= 0 && row < 8) button.append(coordinate(String(rank + 1), 'rank'));
    if (row === 7 && column >= 0 && column < 8) button.append(coordinate(fileLabel(file), 'file'));
    if (column < 0 || column > 7 || row < 0 || row > 7) button.append(coordinate(squareLabel(square), 'file'));
    squares.set(square, button);
    contents.append(button);
  }
  board.replaceChildren(contents);
  if (keepFocus) squares.get(focusedSquare)?.focus({ preventScroll: true });
  queueBoardFocus();
}

function queueBoardFocus() {
  if (focusUpdate || (!scene && cardSelected !== expansionCard)) return;
  focusUpdate = requestAnimationFrame(() => {
    focusUpdate = 0;
    const active = document.activeElement;
    const focused = active instanceof HTMLButtonElement && active.matches('[data-square]:focus-visible') && board.contains(active)
      ? active : null;
    if (scene) scene.focusSquare(focused ? focused.dataset.square as Square : null);
    else if (cardSelected === expansionCard) {
      const hovered = board.querySelector<HTMLButtonElement>('[data-expansion-edge]:hover');
      const edge = hovered?.dataset.expansionEdge ?? focused?.dataset.expansionEdge;
      for (const button of squares.values()) {
        button.classList.toggle('expansion-aim', edge !== undefined && button.dataset.expansionEdge === edge);
      }
    }
  });
}

function setBoardFocus(square: Square, focus = false) {
  const old = squares.get(focusedSquare);
  if (old) old.tabIndex = -1;
  focusedSquare = square;
  const next = squares.get(square);
  if (next) {
    next.tabIndex = 0;
    if (focus) next.focus({ preventScroll: true });
  }
}

function clearSelection() {
  cancelDrag();
  if (lowerTilePreview?.animating) {
    scene?.cancelAnimation();
    finishTurnMotion = null;
  }
  lowerTilePreview = null;
  selected = null;
  cardSelected = null;
  selectedCardIndex = null;
  cardSelection = [];
  jumpPath = [];
  rookStepFrom = null;
}

function refreshActions() {
  actions = legalActions(state);
  status = gameStatus(state);
}

function nextJumpStep(action: Action, from: Square | null): Square | undefined {
  if (action.type !== 'jump' || action.from !== from) return;
  if (!jumpPath.every((square, i) => action.path[i] === square)) return;
  return action.path[jumpPath.length];
}

function cardSquares(action: CardAction): Square[] {
  if (action.move) return movementSquares(action.move);
  const choices = action.choices?.filter(isSquare) ?? [];
  return action.target ? [action.target, ...choices] : choices;
}

function movementSquares(move: Movement): Square[] {
  return move.type === 'jump' ? [move.from, ...move.path] : move.step ? [move.from, move.to, move.step] : [move.from, move.to];
}

function cardTargeting(card: Card): CardInfo['targeting'] {
  return cardInfo[card]?.targeting ?? 'single';
}

function matchingCardActions(): CardAction[] {
  if (!cardSelected) return [];
  const batch = cardTargeting(cardSelected) === 'batch';
  const fixedTarget = cardInfo[cardSelected]?.fixedTarget;
  return actions.filter((action): action is CardAction => {
    if (action.type !== 'playCard' || action.card !== cardSelected) return false;
    const targets = cardSquares(action);
    return cardSelection.every((square, index) => batch && (!fixedTarget || index > 0)
      ? targets.slice(fixedTarget ? 1 : 0).includes(square) : targets[index] === square);
  });
}

function completeCardSelection(): CardAction | undefined {
  return matchingCardActions().find(action => cardSquares(action).length === cardSelection.length);
}

function cardInstruction(card: Card): string {
  switch (cardTargeting(card)) {
    case 'sequence':
      return (cardSelection.length ? cardInfo[card]?.nextTargetHint : cardInfo[card]?.targetHint) ?? 'Choose a highlighted square.';
    case 'batch':
      if (card === threePawnsInATrenchcoatCard) {
        if (!cardSelection.length) return 'Choose a friendly pawn to wear the disguise.';
        return cardSelection.length === 1 ? 'Choose the first neighboring pawn.' : 'Choose the second neighboring pawn.';
      }
      if (card === actualZombiesCard) {
        if (!cardSelection.length) return 'Choose an empty square on your pawn starting rank.';
        return targetOptions().size ? 'Choose another square or play the card.' : 'Play the card to raise your selection.';
      }
      if (card === paintTheRosesCard) {
        if (!cardSelection.length) return 'Choose one of your queens.';
        if (cardSelection.length === 1) return 'Choose a neighboring tile to paint.';
        return cardSelection.length === 2 ? 'Choose another tile or play the card.' : 'Play the card to paint both tiles.';
      }
      if (!cardSelection.length) return 'Choose a pawn to advance.';
      return targetOptions().size ? 'Choose an adjacent pawn or play the card.' : 'Play the card to advance your selection.';
    case 'confirm':
      return cardInfo[card]?.targetHint ?? 'Play the card to confirm.';
    case 'single': {
      if (card === graveRobberyCard) {
        const kind = graveRobberyPiece(state);
        if (kind) return 'Choose an empty back-rank tile for your zombie ' + (pieceNames[kind] ?? kind) + '.';
      }
      if (card === jailCard) return 'Choose a non-royal piece to send to ' + squareLabel(rotateSquare(jailSquares[state.turn], state.board.orientation)) + '.';
      const hint = cardInfo[card]?.targetHint ?? 'Choose a highlighted piece.';
      return card === expansionCard && scene ? hint + ' Scroll to zoom out if needed.' : hint;
    }
  }
}

function playerBoard(displayBoard = state.board, color: PieceColor = state.turn): Board {
  return state.rules.boardFor(displayBoard, color, state.playerEffects);
}

function targetOptions(): Map<Square, Action[]> {
  const targets = new Map<Square, Action[]>();
  function add(square: Square, action: Action) {
    const choices = targets.get(square) ?? [];
    choices.push(action);
    targets.set(square, choices);
  }
  if (cardSelected) {
    const batch = cardTargeting(cardSelected) === 'batch';
    const fixedTarget = cardInfo[cardSelected]?.fixedTarget;
    const view = playerBoard();
    for (const action of matchingCardActions()) {
      const squares = cardSquares(action);
      if (batch && (!fixedTarget || cardSelection.length)) {
        for (const square of squares.slice(fixedTarget ? 1 : 0)) {
          if (!cardSelection.includes(square)) add(square, action);
        }
      } else {
        const square = squares[cardSelection.length];
        if (!square) continue;
        if (cardSelected === ultimatumCard && cardSelection.length === 1) {
          for (const tile of ultimatumRay(view, cardSelection[0], square)) add(tile, action);
        } else add(square, action);
      }
    }
  } else if (selected) {
    for (const action of actions) {
      if (action.type === 'move' && action.from === selected && jumpPath.length === 0) {
        const square = rookStepFrom ? (rookStepFrom === action.to ? action.step : undefined) : action.to;
        if (square) add(square, action);
      }
      if (!rookStepFrom && action.type === 'jump') {
        const square = nextJumpStep(action, selected);
        if (square) add(square, action);
      }
    }
  }
  return targets;
}

function cardAimSource(): Square | undefined {
  if (!cardSelected || !cardInfo[cardSelected]?.pointerAim || cardSelection.length !== 1 || boardBusy() || !canPlayTurn()) return;
  return cardSelection[0];
}

function previewUltimatumRay(source: Square, hovered: Square | undefined, dx: number, dz: number): readonly Square[] {
  const view = playerBoard();
  // A tile hit along a ray takes precedence over angle rounding on raised or lowered tiles.
  if (hovered && hovered !== source) {
    const [file, rank] = squareCoordinates(source);
    const [targetFile, targetRank] = squareCoordinates(hovered);
    const x = targetFile - file;
    const y = targetRank - rank;
    if (x === 0 || y === 0 || Math.abs(x) === Math.abs(y)) {
      const heading = view.offset(source, Math.sign(x), Math.sign(y));
      const exact = heading && ultimatumRay(view, source, heading);
      if (exact && exact.includes(hovered)) return exact;
    }
    if (view.wraps) {
      for (const [stepX, stepY] of adjacent) {
        const heading = view.offset(source, stepX, stepY);
        const exact = heading && ultimatumRay(view, source, heading);
        if (exact && exact.includes(hovered)) return exact;
      }
    }
  }
  const direction = ultimatumHeading(dx, dz);
  const heading = direction && view.offset(source, ...direction);
  return heading ? ultimatumRay(view, source, heading) : [];
}

function updateCardAim() {
  const source = cardAimSource();
  const button = source ? squares.get(source) : undefined;
  let ray: readonly Square[] = [];
  if (source && button && aimPointer) {
    const bounds = button.getBoundingClientRect();
    const screenX = aimPointer.x - bounds.left - bounds.width / 2;
    const screenY = aimPointer.y - bounds.top - bounds.height / 2;
    const side = orientation === 'white' ? 1 : -1;
    const dx = side * screenX / Math.max(1, bounds.width);
    const dz = side * screenY / Math.max(1, bounds.height);
    if (cardSelected === ultimatumCard) ray = previewUltimatumRay(source, aimPointer.square, dx, dz);
    if (scene) {
      scene.setCardAim({ source, dx, dz, ultimatumRay: ray });
    } else {
      if (!flatAimArrow) {
        flatAimArrow = document.createElement('span');
        flatAimArrow.className = 'card-aim-arrow';
        flatAimArrow.setAttribute('aria-hidden', 'true');
      }
      if (flatAimArrow.parentElement !== button) button.append(flatAimArrow);
      flatAimArrow.style.width = Math.min(Math.hypot(screenX, screenY), bounds.width * 0.88) + 'px';
      flatAimArrow.style.transform = 'translateY(-50%) rotate(' + Math.atan2(screenY, screenX) + 'rad)';
    }
  } else {
    scene?.setCardAim(null);
    flatAimArrow?.remove();
    flatAimArrow = null;
  }
  for (const square of aimedSquares) {
    if (!ray.includes(square)) squares.get(square)?.classList.remove('ultimatum-preview');
  }
  for (const square of ray) squares.get(square)?.classList.add('ultimatum-preview');
  aimedSquares = ray;
}

function between(from: Square, to: Square): Square {
  const [file, rank] = squareCoordinates(from);
  const [targetFile, targetRank] = squareCoordinates(to);
  return squareAt((file + targetFile) / 2, (rank + targetRank) / 2);
}

function boardPreview(): Map<Square, Piece | null> {
  const changes = new Map<Square, Piece | null>();
  const control = cardSelected === mindControlCard ? matchingCardActions()[0]?.move : undefined;
  const origin = control?.from ?? selected;
  const path = control ? cardSelection.slice(1) : jumpPath;
  const stepFrom = control?.type === 'move' ? path[0] : rookStepFrom;
  if (!origin || (!stepFrom && !path.length)) return changes;
  const piece = pieceAt(state, origin);
  if (!piece) return changes;
  if (stepFrom) return new Map([[origin, null], [stepFrom, piece]]);
  const pieceView = playerBoard(state.board, piece.color);
  const captures = piece instanceof Jumper ? piece.jumpCaptures(pieceView, origin, path)
    : path.map((landing, index) => between(path[index - 1] ?? origin, landing));
  if (!captures) return changes;
  changes.set(origin, null);
  for (const square of captures) changes.set(square, null);
  changes.set(path[path.length - 1], piece);
  return changes;
}

function starsOnBoard(board: Board) {
  const rooks = new Map<string, Square>();
  const targets = new Set<string>();
  for (const [, piece] of board.entries()) {
    const target = starredRookTarget(board, piece);
    if (!target) continue;
    rooks.set(piece.id, target);
    const markedPiece = board.at(target);
    if (markedPiece) targets.add(markedPiece.id);
  }
  return { rooks, targets };
}

function displayPiece(piece: Piece, square: Square, appearances = knightAppearances, marks?: ReturnType<typeof starsOnBoard>): DisplayPiece {
  const topsyTurvy = piece.kind === 'pawn' && piece.effects.some(effect => effect.kind === topsyTurvyEffect);
  const knight = appearances.get(piece.id);
  const irisColor = piece.kind === 'knight'
    ? knightIrisColor(online?.matchSeed ?? localMatchSeed, piece.id, knight?.birthPly)
    : undefined;
  const rook = marks?.rooks.has(piece.id) ?? false;
  const target = marks?.targets.has(piece.id) ?? false;
  const stars = rook || target ? { rook, target, seed: starsSeed(piece.id) } : undefined;
  return { square, kind: piece.kind, color: piece.color, isKing: piece.isKing, isZombie: piece.isZombie,
    topsyTurvy, irisColor, knightHeading: knight?.heading, stars };
}

function sceneFrame(board: Board, effects: readonly ScheduledEffect[] = state.scheduledEffects, appearances = knightAppearances): BoardFrame {
  const marks = starsOnBoard(board);
  const pieces = Array.from(board.entries(), ([square, piece]) => displayPiece(piece, square, appearances, marks));
  return { pieces, tiles: board.tiles, terrain: board.terrain, orientation: board.orientation, view: orientation,
    ultimatum: ultimatumSquares(board, effects), paintedRoses: paintedRoseSquares(board) };
}

function renderFlatStars(button: HTMLButtonElement, piece: DisplayPiece | null) {
  const previous = button.querySelector<HTMLElement>('.stars-effects');
  if (scene || !piece?.stars || piece.color === 'yellow') {
    previous?.remove();
    return;
  }
  const { stars } = piece;
  const color = opponent(piece.color);
  const key = `${stars.seed}-${stars.rook}-${stars.target}-${color}`;
  if (previous?.dataset.stars === key) return;
  previous?.remove();
  const overlay = document.createElement('span');
  overlay.className = 'stars-effects';
  overlay.dataset.stars = key;
  overlay.dataset.color = color;
  overlay.setAttribute('aria-hidden', 'true');
  const phase = stars.seed % 831;
  function addParticles(className: string, count: number, cycle?: number) {
    const particles = document.createElement('span');
    particles.className = className;
    const spacing = cycle ? cycle / count : 573;
    const elapsed = cycle ? performance.now() % cycle : 0;
    if (cycle) particles.style.setProperty('--meteor-cycle', cycle + 'ms');
    for (let index = 0; index < count; index++) {
      const particle = document.createElement('span');
      particle.style.setProperty('--star-delay', -(phase + elapsed + index * spacing) + 'ms');
      particles.append(particle);
    }
    overlay.append(particles);
  }
  if (stars.rook) addParticles('stars-sparkles', 5);
  if (stars.target) addParticles('stars-meteors', 4, 3440);
  button.append(overlay);
}

function renderBoard(displayBoard = lowerTilePreview?.board ?? state.board, effects = status.type === 'playing' ? state.scheduledEffects : []) {
  const display: DisplayPiece[] = [];
  const tileTargets: TileTarget[] = [];
  const highlights = !boardBusy() ? new Map<Square, TileHighlight>() : undefined;
  const targets = targetOptions();
  const aimingQueen = cardSelected === ultimatumCard ? cardSelection[0] : undefined;
  const activeView = playerBoard(displayBoard);
  const ultimatum = ultimatumSquares(displayBoard, effects);
  const paintedRoses = new Set(paintedRoseSquares(displayBoard));
  const marks = starsOnBoard(displayBoard);
  if (cardSelected === paintTheRosesCard) {
    for (const square of cardSelection.slice(1)) paintedRoses.add(square);
  }
  const expansionRows = cardSelected === expansionCard
    ? displayBoard.expansionRows().filter(row => row.tiles.some(square => targets.has(square))) : [];
  const expansionTargets = new Map(expansionRows.flatMap(({ tiles, horizontal }, edge) => {
    const [file, rank] = squareCoordinates(tiles[0]);
    const label = horizontal ? 'Build row ' + (rank + 1) : 'Build column ' + fileLabel(file);
    const reversed = horizontal ? orientation === 'black' : orientation === 'white';
    const last = tiles.length - 1;
    return tiles.map((square, index) => [square, {
      edge, label, direction: horizontal ? 'row' : 'column',
      leading: index === (reversed ? last : 0), trailing: index === (reversed ? 0 : last),
    }] as const);
  }));
  const visible = expansionRows.length ? [...displayBoard.tiles, ...expansionRows.flatMap(row => row.missing)] : displayBoard.tiles;
  buildBoard(visible);
  const preview = boardPreview();
  const pending = actions[0];
  const promotingSquare = pending?.type === 'promote' && canPlayTurn() ? pending.square : null;
  const activeSquare = promotingSquare ?? rookStepFrom ?? jumpPath.at(-1) ?? selected;
  const dragSources = new Set<Square>();
  if (!boardBusy() && canPlayTurn() && status.type === 'playing' && !cardSelected) {
    const landing = rookStepFrom ?? jumpPath.at(-1);
    if (landing) dragSources.add(landing);
    else {
      for (const action of actions) {
        if ('from' in action) dragSources.add(action.from);
      }
    }
  }
  const checkedKings = new Set(displayBoard === state.board || displayBoard === lowerTilePreview?.board
    ? (status.type === 'playing' && status.inCheck ? checkedKingSquares(state)
      : status.type === 'checkmate' ? [...checkedKingSquares(state, 'white'), ...checkedKingSquares(state, 'black')] : [])
    : []);
  for (const [square, button] of squares) {
    const piece = preview.has(square) ? preview.get(square) : displayBoard.at(square);
    const selectable = targets.has(square);
    const expansion = expansionTargets.get(square);
    const highlighted = selectable && (!aimingQueen || activeView.areAdjacent(aimingQueen, square));
    const isSelected = activeSquare === square || cardSelection.includes(square);
    const model = piece ? displayPiece(piece, square, knightAppearances, marks) : null;
    const [file, rank] = squareCoordinates(square);
    const ghost = !displayBoard.hasTile(square);
    const last = lastSquares.includes(square);
    const inCheck = checkedKings.has(square);
    if (highlights && !ghost && (isSelected || last || inCheck)) {
      highlights.set(square, { selected: isSelected, last, inCheck });
    }
    if (highlights && highlighted && !expansion) {
      tileTargets.push({ square, kind: cardSelected ? 'card' : 'move', occupied: Boolean(piece) });
    }
    if (expansion) {
      button.dataset.expansionEdge = String(expansion.edge);
      button.dataset.expansionDirection = expansion.direction;
    } else {
      delete button.dataset.expansionEdge;
      delete button.dataset.expansionDirection;
      button.classList.remove('expansion-aim');
    }
    button.classList.toggle('expansion-leading', expansion?.leading ?? false);
    button.classList.toggle('expansion-trailing', expansion?.trailing ?? false);
    const terrain = displayBoard.terrainAt(square);
    button.dataset.terrain = terrain;
    button.style.setProperty('--tile-shift', tileScreenShift(terrain) + '%');
    button.classList.toggle('dark', (file + 7 - rank + displayBoard.orientation) % 2 !== 0);
    button.classList.toggle('tile-preview', ghost);
    button.classList.toggle('selected', isSelected);
    button.classList.toggle('target', highlighted && !expansion);
    button.classList.toggle('occupied', Boolean(piece));
    button.classList.toggle('can-drag', dragSources.has(square));
    button.classList.toggle('card-target', Boolean(cardSelected && highlighted));
    button.classList.toggle('last', last);
    button.classList.toggle('in-check', inCheck);
    button.classList.toggle('ultimatum', ultimatum.has(square));
    button.classList.toggle('painted-rose', paintedRoses.has(square));
    const starsTarget = piece && marks.rooks.get(piece.id);
    renderFlatStars(button, model);

    let label = squareLabel(square) + ', ' + (piece ? piece.color + ' ' + (pieceNames[piece.kind] ?? piece.kind) : ghost ? 'unbuilt' : 'empty');
    if (piece && personalNames.has(piece.id)) label += ', ' + personalNames.get(piece.id);
    if (model?.isKing && model.kind !== 'king') label += ', king status';
    if (model?.isZombie) label += ', zombie';
    if (starsTarget) label += ', Stars rook, captures only ' + squareLabel(starsTarget);
    if (model?.stars?.target) label += ', marked by Stars';
    if (piece?.effects.some(effect => effect.kind === vowAbstentionEffect)) label += ', cannot capture';
    if (inCheck) label += ', in check';
    if (ultimatum.has(square)) label += ', on an Ultimatum line';
    if (paintedRoses.has(square)) label += ', painted red';
    if (terrain !== 'normal') label += ', ' + terrain + ' tile';
    for (const color of ['white', 'black'] as const) {
      if (displayBoard.isPromotionLine(square, color)) label += ', ' + color + ' promotion line';
      else if (displayBoard.isPromotionTile(square, color)) label += ', ' + color + ' promotion zone';
    }
    if (expansion) label += ', ' + expansion.label;
    else if (selectable) label += cardSelected ? ', card target' : ', legal destination';
    if (model?.topsyTurvy) label += ', Topsy Turvy';
    if (isSelected) label += ', selected';
    button.setAttribute('aria-label', label);
    button.querySelector('.piece')?.remove();
    if (model) {
      const glyph = pieceSymbol(model);
      if (model.topsyTurvy && model.color !== 'yellow') {
        glyph.classList.add('topsy-turvy');
        setPawnCoatStyle(glyph, model.color, gameTopsyMaterial);
      }
      button.prepend(glyph);
      display.push(model);
    }
  }
  scene?.show({
    pieces: display, targets: tileTargets, highlights, ultimatum, paintedRoses, tiles: displayBoard.tiles, terrain: displayBoard.terrain,
    expansionRows: highlights ? expansionRows : undefined,
    orientation: displayBoard.orientation, view: orientation,
  });
  if (expansionRows.length) queueBoardFocus();
}

function renderStatus() {
  const kingColor = status.type === 'checkmate' ? status.winner : state.turn;
  byId('turn-piece').className = 'turn-piece ' + pieceClass({ color: kingColor, kind: 'king' });
  const displayPly = status.type === 'playing' ? state.ply : Math.max(0, state.ply - 1);
  byId('turn-number').textContent = 'Move ' + (Math.floor(displayPly / 2) + 1);
  const title = byId('turn-title');
  const detail = byId('turn-detail');
  detail.hidden = true;
  if (status.type === 'checkmate') {
    title.textContent = displayName(status.winner) + ' wins';
    const noKingsLeft = !state.board.kingSquares('white').length || !state.board.kingSquares('black').length;
    detail.textContent = noKingsLeft && status.winner !== 'yellow' ? 'Checkmate · No kings remaining' : 'Checkmate';
    detail.hidden = false;
  } else if (status.type === 'draw') {
    title.textContent = 'Draw';
    detail.textContent = 'Both players lost their last king';
    detail.hidden = false;
  } else {
    title.textContent = displayName(state.turn) + ' to move';
    const notes: string[] = [];
    if (status.inCheck) notes.push('In check');
    if (state.playerEffects[state.turn].includes(secretHandshakeCard)) notes.push('Secret Handshake ready');
    if (state.playerEffects[state.turn].includes(throughTheLookingGlassCard)) notes.push('Looking-Glass active');
    const circus = state.scheduledEffects.find(effect => effect.kind === boardRotationCard);
    if (circus) {
      const remaining = circus.afterPly - state.ply;
      notes.push('Three-Ring Circus · ' + remaining + (remaining === 1 ? ' turn left' : ' turns left'));
    }
    if (notes.length) {
      detail.textContent = notes.join(' · ');
      detail.hidden = false;
    }
  }
}

function cardFace(card: Card): HTMLElement[] {
  const info = cardInfo[card];
  const name = document.createElement('strong');
  name.className = 'card-name';
  name.textContent = info?.name ?? card;
  const art = illustration(card);
  art.className = 'card-illustration';
  const description = document.createElement('span');
  description.className = 'card-description';
  description.textContent = info?.description ?? '';
  return [name, art, description];
}

function renderHand() {
  previewHandCard(null);
  const draw = online?.draw;
  const countdown = byId('draw-countdown');
  countdown.hidden = !draw || status.type !== 'playing';
  if (draw && draw.color === null) {
    byId('hand-title').textContent = 'Cards';
    byId('card-count').textContent = '';
    countdown.textContent = 'One card every ' + draw.drawEvery + (draw.drawEvery === 1 ? ' turn per player.' : ' turns per player.');
    const privateNote = document.createElement('p');
    privateNote.className = 'empty-hand';
    privateNote.textContent = 'Each player sees their own draws.';
    cardContent.replaceChildren(privateNote);
    return;
  }
  if (draw?.color) {
    const remaining = turnsUntilDraw(state.ply, draw.color, draw.drawEvery);
    countdown.textContent = remaining === 1 ? 'Draw after your next turn.' : 'Draw after ' + remaining + ' of your turns.';
  }
  const owner = online?.color ?? state.turn;
  const hand = state.hands[owner];
  byId('hand-title').textContent = displayName(owner) + '’s hand';
  byId('card-count').textContent = hand.length + (hand.length === 1 ? ' card' : ' cards');
  if (hand.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty-hand';
    empty.textContent = 'No cards in hand.';
    cardContent.replaceChildren(empty);
    return;
  }

  const previousScroll = cardContent.querySelector('.card-list')?.scrollLeft ?? 0;
  const list = document.createElement('div');
  list.className = 'card-list';
  const playable = new Set(actions.flatMap(action => action.type === 'playCard' ? [action.card] : []));
  const active = !boardBusy() && canPlayTurn();
  for (const [index, card] of hand.entries()) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'card card-face';
    button.dataset.card = card;
    button.dataset.handIndex = String(index);
    button.setAttribute('aria-disabled', String(!active || !playable.has(card)));
    button.setAttribute('aria-pressed', 'false');
    button.append(...cardFace(card));
    list.append(button);
  }
  cardContent.replaceChildren(list);
  list.scrollLeft = previousScroll;
}

function profileDiagram(piece: Piece, kind: 'move' | 'capture', highlights: ReadonlySet<Square>): HTMLElement {
  const figure = document.createElement('figure');
  figure.className = 'profile-diagram';
  const caption = document.createElement('figcaption');
  caption.textContent = kind === 'move' ? 'Moves' : 'Captures';
  const grid = document.createElement('div');
  grid.className = 'profile-grid profile-grid-' + kind;
  grid.setAttribute('role', 'img');
  const [file, rank] = squareCoordinates(profileCenter);
  const side = orientation === 'white' ? 1 : -1;
  const directions: string[] = [];
  for (let y = -profileRadius; y <= profileRadius; y++) {
    for (let x = -profileRadius; x <= profileRadius; x++) {
      const cell = document.createElement('span');
      cell.className = 'profile-cell' + ((x + y) % 2 ? ' dark' : '');
      if (!x && !y) {
        cell.classList.add('profile-origin');
        cell.append(pieceSymbol(piece));
      } else if (highlights.has(squareAt(file + x * side, rank - y * side))) {
        cell.classList.add('profile-highlight');
        const column = x ? Math.abs(x) + (x < 0 ? ' left' : ' right') : '';
        const row = y ? Math.abs(y) + (y < 0 ? ' up' : ' down') : '';
        directions.push([column, row].filter(Boolean).join(' and '));
      }
      grid.append(cell);
    }
  }
  grid.setAttribute('aria-label', directions.length
    ? caption.textContent + ' relative to the piece. ' + directions.join(', ')
    : 'No ' + (kind === 'move' ? 'move' : 'capture') + ' tiles marked.');
  figure.append(grid, caption);
  return figure;
}

function renderInspection() {
  const square = inspectedSquare;
  const board = state.board;
  const piece = square && board.at(square);
  pieceProfilePanel.hidden = !piece;
  if (piece && square) {
    const type = displayName(piece.color) + ' ' + (pieceNames[piece.kind] ?? piece.kind);
    const heading = document.createElement('h2');
    heading.textContent = personalNames.get(piece.id) ?? type;
    const subtitle = document.createElement('p');
    subtitle.className = 'profile-type';
    const image = pieceSymbol(piece);
    image.classList.add('piece-portrait');
    const { moves, captures, statuses, materialValue } = pieceProfile(state, square, piece, squareLabel);
    subtitle.textContent = type + ' · ' + materialValue + (materialValue === 1 ? ' pawn' : ' pawns');
    if (starsOnBoard(board).targets.has(piece.id)) statuses.push('Marked by Stars.');
    const deadline = timewayDeadline(state.scheduledEffects, piece.id);
    if (deadline !== undefined) {
      const remaining = deadline - state.ply;
      statuses.push('From the future. Due back in ' + remaining + (remaining === 1 ? ' turn.' : ' turns.'));
    }
    const details = document.createElement('div');
    details.className = 'profile-diagrams';
    details.append(profileDiagram(piece, 'move', moves), profileDiagram(piece, 'capture', captures));
    const notes = statuses.map(status => {
      const note = document.createElement('p');
      note.className = 'profile-status';
      note.textContent = status;
      return note;
    });
    pieceProfilePanel.replaceChildren(heading, subtitle, image, details, ...notes);
  } else pieceProfilePanel.replaceChildren();

  const tile = document.createElement(square ? 'h2' : 'p');
  tile.textContent = square ? squareLabel(square) : 'Hover over a tile or focus it with the keyboard to inspect it.';
  const notes: string[] = [];
  if (square) {
    if (!board.hasTile(square)) notes.push('Unbuilt tile.');
    const terrain = board.terrainAt(square);
    if (terrain === 'raised') notes.push('Raised. Pieces can only enter from an adjacent tile. Blocks sliding pieces on lower ground.');
    if (terrain === 'lowered') notes.push('Lowered. A piece can only leave for an adjacent tile. Pawns and jumpers cannot capture from here.');
    for (const color of ['white', 'black'] as const) {
      if (board.isPromotionLine(square, color)) notes.push(displayName(color) + ' promotion line.');
      else if (board.isPromotionTile(square, color)) notes.push(displayName(color) + ' promotion zone.');
    }
    for (const mark of board.landingRestrictions) {
      if (mark.tiles.includes(square)) notes.push('Painted red. ' + displayName(mark.blocked) + ' can pass over it but cannot land here.');
    }
    if (ultimatumSquares(board, state.scheduledEffects).has(square)) notes.push('On an Ultimatum strike line.');
  }
  tileProfilePanel.replaceChildren(tile, ...notes.map(text => {
    const note = document.createElement('p');
    note.textContent = text;
    return note;
  }));
}

function inspectSquare(square: Square) {
  if (square === inspectedSquare) return;
  inspectedSquare = square;
  renderInspection();
}

function showPlayedCard(card: Card, actor: Color) {
  playedCards.push({ card, actor });
  if (playedCard.hidden) showNextPlayedCard();
}

function showNextPlayedCard() {
  const next = playedCards.shift();
  if (!next) {
    playedCard.hidden = true;
    if (state.chessdle || actions[0]?.type === 'promote' || actions[0]?.type === 'rotateBoard') renderSelection();
    return;
  }
  const label = document.createElement('p');
  label.textContent = displayName(next.actor) + ' played';
  const face = document.createElement('div');
  face.className = 'card-face';
  face.append(...cardFace(next.card));
  playedCard.replaceChildren(label, face);
  playedCard.hidden = false;
  playedCardTimer = setTimeout(showNextPlayedCard, 6000);
}

function renderSelection() {
  stage.classList.toggle('looking-around', cameraMotion === 'held');
  board.setAttribute('aria-busy', String(boardBusy()));
  board.setAttribute('aria-label', cardSelected ? cardInstruction(cardSelected) : 'Board squares');
  if (!cancelFlatTravel) renderBoard();
  updateCardAim();
  cancelSelection.hidden = boardBusy() || !canPlayTurn() || (!cardSelected && !rookStepFrom && jumpPath.length === 0);
  const mode = cardSelected ? cardTargeting(cardSelected) : null;
  playCard.hidden = boardBusy() || !canPlayTurn() || (mode !== 'batch' && mode !== 'confirm');
  playCard.disabled = playCard.hidden || !completeCardSelection();
  passTurn.hidden = boardBusy() || !canPlayTurn() || !actions.some(action => action.type === 'pass');
  for (const button of cardContent.querySelectorAll<HTMLButtonElement>('button[data-card]')) {
    button.setAttribute('aria-pressed', String(button.dataset.handIndex === selectedCardIndex));
  }
  const challenge = state.chessdle;
  const watchingChessdle = online?.color === opponent(state.turn);
  if (challenge && chessdleUpdate?.sequence === challenge.sequence && playedCard.hidden && !boardBusy() && (canPlayTurn() || watchingChessdle)) {
    chessdleDialog.show({
      sequence: challenge.sequence, color: opponent(state.turn), view: chessdleUpdate.view,
      reply: watchingChessdle ? undefined : command => replyChessdle(challenge.sequence, command),
    });
  } else chessdleDialog.show(null);
  if (!promotionDialog.open && playedCard.hidden && !boardBusy() && canPlayTurn() && actions[0]?.type === 'promote') pickPromotion(actions);
  if (!rotationDialog.open && playedCard.hidden && !boardBusy() && canPlayTurn() && actions[0]?.type === 'rotateBoard') {
    pickRotation('Rotate at the start of your turn', [-1, 1], direction => submitAction({ type: 'rotateBoard', direction }));
  }
}

function renderHistory() {
  const content = document.createDocumentFragment();
  for (let index = 0; index < history.length; index += 2) {
    const row = document.createElement('tr');
    for (const value of [String(index / 2 + 1), history[index], history[index + 1] ?? '']) {
      const cell = document.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    content.append(row);
  }
  moveHistory.replaceChildren(content);
  historyScroll.hidden = history.length === 0;
  byId('empty-history').hidden = history.length > 0;
  historyScroll.scrollTop = historyScroll.scrollHeight;
}

function renderGame() {
  renderStatus();
  renderHand();
  renderSelection();
  renderGraveyards();
  renderHistory();
  renderInspection();
}

function renderGraveyards() {
  for (const [panel, color] of [[whiteGraveyard, 'white'], [blackGraveyard, 'black']] as const) {
    const title = displayName(color) + ' graveyard';
    panel.setAttribute('aria-label', title);
    const heading = document.createElement('span');
    heading.className = 'graveyard-title';
    heading.textContent = title;
    heading.setAttribute('aria-hidden', 'true');
    const pieces = document.createElement('div');
    pieces.className = 'graveyard-pieces';
    for (const [kind, count] of Object.entries(state.graveyards[color])) {
      if (!count) continue;
      const entry = document.createElement('span');
      entry.className = 'graveyard-piece';
      const name = pieceNames[kind] ?? kind;
      entry.setAttribute('role', 'img');
      entry.setAttribute('aria-label', count + ' ' + name + (count === 1 ? '' : 's'));
      entry.append(pieceSymbol({ kind, color }));
      if (count > 1) {
        const badge = document.createElement('span');
        badge.className = 'graveyard-count';
        badge.textContent = String(count);
        badge.setAttribute('aria-hidden', 'true');
        entry.append(badge);
      }
      pieces.append(entry);
    }
    pieces.setAttribute('role', pieces.childElementCount ? 'group' : 'img');
    pieces.setAttribute('aria-label', pieces.childElementCount ? 'Lost pieces' : 'Empty');
    panel.replaceChildren(pieces, heading);
  }
}

function describeAction(action: Action, next: GameState): string {
  if (action.type === 'pass') return 'Pass';
  if (action.type === 'rotateBoard') return action.direction === 1 ? 'Rotate clockwise' : 'Rotate counterclockwise';
  if (action.type === 'resolveChessdle') return action.won ? 'Chessdle solved' : 'Chessdle lost';
  if (action.type === 'playCard') {
    const name = cardInfo[action.card]?.name ?? action.card;
    if (action.move) return name + ' · ' + describeMovement(action.move, next);
    if (action.summon && action.target) return name + ' · ' + moveLetters[action.summon] + squareLabel(action.target);
    if (action.card === graveRobberyCard && action.target) {
      const kind = graveRobberyPiece(state);
      if (kind) return name + ' · Zombie ' + (pieceNames[kind] ?? kind) + ' on ' + squareLabel(action.target);
    }
    if (action.card === jailCard && action.target) {
      return name + ' · ' + squareLabel(action.target) + ' → ' + squareLabel(rotateSquare(jailSquares[state.turn], state.board.orientation));
    }
    const squares = cardSquares(action);
    const separator = cardTargeting(action.card) === 'sequence' ? '–' : ', ';
    return squares.length ? name + ' · ' + squares.map(squareLabel).join(separator) : name;
  }
  if (action.type === 'promote') return squareLabel(action.square) + '=' + moveLetters[action.promotion];
  return describeMovement(action, next);
}

function describeMovement(action: Movement, next: GameState): string {
  if (action.type === 'jump') return movementSquares(action).map(squareLabel).join('×');
  const source = pieceAt(state, action.from);
  const [fromFile, fromRank] = squareCoordinates(action.from);
  const [toFile] = squareCoordinates(action.to);
  const fileDistance = toFile - fromFile;
  if (source?.kind === 'king' && Math.abs(fileDistance) === 2) return fileDistance > 0 ? 'O-O' : 'O-O-O';
  const adjacent = state.enPassant === action.to && source?.kind === 'pawn'
    ? pieceAt(state, squareAt(toFile, fromRank))
    : null;
  const capture = pieceAt(state, action.to) || (adjacent && !next.board.squareOf(adjacent.id));
  const promotion = action.promotion ? '=' + moveLetters[action.promotion] : '';
  const move = squareLabel(action.from) + (capture ? '×' : '–') + squareLabel(action.to) + promotion;
  if (!action.step) return move;
  const across = pieceAt(state, action.step);
  return move + (across && across.color !== source?.color ? '×' : '–') + squareLabel(action.step);
}

function recordTurn(action: Action, next: GameState) {
  const previous = state.board;
  const previousKnights = knightAppearances;
  const description = describeAction(action, next);
  const delta = next.board.orientation - previous.orientation;
  const turns = (delta + 6) % 4 - 2;
  const yellowMoves = next.effectMoves.filter(event => event.effect === darkBargainCard);
  const charlieMoves = next.effectMoves.filter(event => event.effect === charlieHorseCard);
  const beforeCharlieBoard = charlieMoves[0]?.before ?? next.board;
  const beforeRotation = beforeCharlieBoard.rotated(-turns);
  const result = gameStatus(next);
  const shattered = next.effectRemovals.filter(event => event.effect === holyHellCard && event.piece.isKing)
    .map(({ piece, square }) => displayPiece(piece, rotateSquare(square, -turns)));
  const beheading = next.effectRemovals.find(event => event.effect === offWithTheirHeadsCard);
  const headVictim = beheading && displayPiece(beheading.piece, rotateSquare(beheading.square, -turns));
  const strikes = next.effectRemovals.filter(event => event.effect === ultimatumCard);
  const paradoxes = next.effectBursts.filter(event => event.effect === timewayAidCard);
  const timewayRemovals = next.effectRemovals.filter(event => event.effect === timewayAidCard);
  const yellowArrivals = beforeCharlieBoard.kingSquares('yellow').filter(square => {
    const king = beforeCharlieBoard.at(square);
    return king && previous.squareOf(king.id) === undefined;
  });
  if (action.type === 'playCard') {
    lastSquares = beforeRotation.tiles.filter(square => !previous.hasTile(square) || previous.at(square) !== beforeRotation.at(square)
      || previous.terrainAt(square) !== beforeRotation.terrainAt(square));
    if (action.card === paintTheRosesCard) lastSquares.push(...cardSquares(action).slice(1));
    if (action.move) lastSquares.push(...movementSquares(action.move));
  } else if (action.type === 'jump' || action.type === 'move') lastSquares = movementSquares(action);
  else if (action.type === 'promote') lastSquares = [action.square];
  else if (action.type === 'resolveChessdle') lastSquares = next.effectRemovals.map(event => event.square);
  else lastSquares = [];
  lastSquares.push(...shattered.map(piece => piece.square));
  lastSquares.push(...strikes.map(strike => rotateSquare(strike.square, -turns)));
  if (turns) {
    lastSquares = lastSquares.map(square => rotateSquare(square, turns));
    if (!next.board.hasTile(focusedSquare)) focusedSquare = rotateSquare(focusedSquare, turns);
  }
  lastSquares.push(...yellowArrivals, ...yellowMoves.flatMap(move => [move.from, move.to]));
  lastSquares.push(...charlieMoves.flatMap(move => [move.from, move.to]));
  lastSquares.push(...timewayRemovals.map(event => event.square));
  if (next.chessdle) {
    const target = next.board.squareOf(next.chessdle.targetId);
    if (target) lastSquares.push(target);
  }
  if (action.type === 'playCard' && action.card === moveTheGoalpostCard) {
    lastSquares.push(...next.board.tiles.filter(square => next.board.isPromotionTile(square, state.turn)
      && !previous.isPromotionTile(square, state.turn)));
  }
  const moveAction = action.type === 'playCard' ? action.move ?? action : action;
  const beforeCharlieKnights = advanceKnightAppearances(previousKnights, previous, moveAction, next, false);
  knightAppearances = charlieMoves.reduce(
    (appearances, move) => advanceKnightMove(appearances, move.before, move.from, move.to),
    beforeCharlieKnights,
  );
  const ply = state.ply;
  state = next;
  assignPieceNames(personalNames, next.board, online?.matchSeed ?? localMatchSeed);
  if (action.type === 'resolveChessdle') chessdleUpdate = null;
  status = result;
  const suffix = result.type === 'checkmate' ? '#' : result.type === 'playing' && result.inCheck ? '+' : '';
  const yellowNotes = [
    ...yellowMoves.map(move => 'Yellow king ' + squareLabel(move.from) + (move.before.at(move.to) ? '×' : '–') + squareLabel(move.to)),
    ...yellowArrivals.map(square => 'Yellow king appears on ' + squareLabel(square)),
  ];
  const charlieNotes = charlieMoves.map(move =>
    'Charlie horse ' + squareLabel(move.from) + (move.before.at(move.to) ? '×' : '–') + squareLabel(move.to));
  const rotation = 'endRotation' in action ? action.endRotation : undefined;
  const entry = description + suffix + (rotation ? rotation === 1 ? ' · Rotate clockwise' : ' · Rotate counterclockwise' : '')
    + (shattered.length ? ' · Holy Hell' : '') + (strikes.length ? ' · Ultimatum' : '')
    + (paradoxes.length ? ' · Time paradox!' : timewayRemovals.length ? ' · Queen returned to the past' : '')
    + [...yellowNotes, ...charlieNotes].map(note => ' · ' + note).join('');
  history[ply] = history[ply] ? history[ply] + ' · ' + entry : entry;
  return {
    previous, previousKnights, beforeCharlieKnights, beforeRotation, turns, shattered, headVictim,
    yellowMoves, yellowArrivals, charlieMoves, paradoxes,
  };
}

function movementPaths(
  action: Action, before: Board, after: Board, actor: Color, playerEffects = state.playerEffects,
): PieceTravel[] {
  const travel: PieceTravel[] = [];
  const movement = action.type === 'playCard' ? action.move : action;
  const heightAt = (square: Square) => terrainHeight(before.terrain[square]);
  const vaticano = action.type === 'playCard' && action.card === ilVaticanoCard ? action : undefined;
  for (const [from, piece] of before.entries()) {
    const swapDestination = from === vaticano?.target ? vaticano.choices?.[0]
      : from === vaticano?.choices?.[0] ? vaticano.target : undefined;
    const destination = after.squareOf(piece.id) ?? swapDestination;
    const route = movement && 'from' in movement && movement.from === from && (movement.type === 'jump' || movement.step)
      ? movementSquares(movement) : undefined;
    if (!destination || (destination === from && !route)) continue;
    const wrapColor = action.type === 'playCard' && !action.move ? actor : piece.color;
    const view = state.rules.boardFor(before, wrapColor, playerEffects);
    const jump = movement?.type === 'jump' && movement.from === from;
    const knightMove = piece.kind === 'knight' && movement?.type === 'move' && movement.from === from && movement.to === destination;
    const knight = knightMove ? knightRoute(from, destination, view) : undefined;
    const leap = jump || (piece.kind === 'knight' && (!knightMove || knight !== undefined));
    const waypoints = knight?.path ?? route ?? [from, destination];
    const legs = buildTravelLegs(view, piece, waypoints, heightAt, {
      card: action.type === 'playCard' ? action.card : undefined,
      vaticanoTarget: vaticano?.target,
      jump,
      knight,
    });
    travel.push({ path: waypoints, leap, knight, legs });
  }
  return travel;
}

function moveFlatPieces(travel: readonly PieceTravel[], done: () => void): boolean {
  const moving: { source: HTMLButtonElement; glyph: HTMLElement; animation: Animation }[] = [];
  const side = orientation === 'white' ? 1 : -1;
  for (const { path, knight, legs } of travel) {
    const source = squares.get(path[0]);
    const original = source?.querySelector<HTMLElement>('.piece');
    if (!source || !original?.animate) continue;
    const box = source.getBoundingClientRect();
    if (!box.width || !box.height) continue;
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const [startFile, startRank] = squareCoordinates(path[0]);
    const resolvedLegs = legs ?? unwrappedLegs(path, () => 0);
    const keyframes = flatTravelKeyframes(resolvedLegs, Boolean(knight)).map(({ file, rank, offset, easing }): Keyframe => ({
      transform: 'translate(-50%, -50%) translate('
        + ((file - startFile) * box.width * side) + 'px, '
        + ((startRank - rank) * box.height * side) + 'px)',
      offset,
      ...(easing ? { easing } : {}),
    }));
    if (!keyframes.length) continue;
    const glyph = original.cloneNode(true) as HTMLElement;
    const stars = source.querySelector('.stars-effects');
    if (stars) glyph.append(stars.cloneNode(true));
    const style = getComputedStyle(original);
    glyph.classList.add('floating-piece');
    glyph.style.fontSize = style.fontSize;
    glyph.style.left = x + 'px';
    glyph.style.top = y + 'px';
    source.classList.add('drag-source');
    document.body.append(glyph);
    const duration = knight ? knightMoveDuration : 310 + (resolvedLegs.length - 1) * 170;
    const animation = glyph.animate(keyframes, { duration, fill: 'forwards' });
    moving.push({ source, glyph, animation });
  }
  if (!moving.length) return false;
  function clear() {
    for (const { source, glyph, animation } of moving) {
      animation.cancel();
      glyph.remove();
      source.classList.remove('drag-source');
    }
    cancelFlatTravel = null;
  }
  cancelFlatTravel = clear;
  Promise.all(moving.map(({ animation }) => animation.finished)).then(() => {
    clear();
    done();
  }, () => {});
  return true;
}

function revealFlatYellowKings(arrivals: readonly Square[], done: () => void) {
  const animations: Animation[] = [];
  for (const square of arrivals) {
    const glyph = squares.get(square)?.querySelector<HTMLElement>('.piece.yellow');
    if (!glyph?.animate) continue;
    // Keep the bottom edge of the mask fixed while the glyph rises through it.
    animations.push(glyph.animate([
      { opacity: 0, transform: 'translateY(0.975em)', clipPath: 'inset(-0.1em -0.17em 0.96em)' },
      { opacity: 1, transform: 'translateY(-0.025em)', clipPath: 'inset(-0.1em -0.17em -0.04em)' },
    ], { duration: yellowEntranceDuration, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', fill: 'both' }));
  }
  if (!animations.length) {
    done();
    return;
  }
  function clear() {
    for (const animation of animations) animation.cancel();
    cancelFlatTravel = null;
  }
  cancelFlatTravel = clear;
  Promise.all(animations.map(animation => animation.finished)).then(() => {
    clear();
    done();
  }, () => {});
}

function spillFlatPawns(spills: readonly PawnSpill[], done: () => void) {
  const moving: { landing: HTMLButtonElement; glyph: HTMLElement; animation: Animation }[] = [];
  for (const { from, to, delay } of spills) {
    const origin = squares.get(from)?.getBoundingClientRect();
    const landing = squares.get(to);
    const original = landing?.querySelector<HTMLElement>('.piece');
    if (!origin || !landing || !original?.animate) continue;
    const destination = landing.getBoundingClientRect();
    const endX = destination.left + destination.width / 2;
    const endY = destination.top + destination.height / 2;
    const dx = origin.left + origin.width / 2 - endX;
    const dy = origin.top + origin.height / 2 - endY;
    const frames = [0, 0.14, 0.3, 0.55, 0.78, 0.89, 1].map(offset => {
      const { distance, lift } = pawnSpillPose(offset);
      const x = dx * (1 - distance);
      const y = dy * (1 - distance) - lift * destination.height;
      return { offset, opacity: Math.min(1, offset / 0.14), transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` };
    });
    const glyph = original.cloneNode(true) as HTMLElement;
    const style = getComputedStyle(original);
    glyph.classList.add('floating-piece');
    glyph.style.fontSize = style.fontSize;
    glyph.style.left = endX + 'px';
    glyph.style.top = endY + 'px';
    landing.classList.add('drag-source');
    document.body.append(glyph);
    const animation = glyph.animate(frames, { delay, duration: pawnSpillDuration, fill: 'both' });
    moving.push({ landing, glyph, animation });
  }
  if (!moving.length) {
    done();
    return;
  }
  function clear() {
    for (const { landing, glyph, animation } of moving) {
      animation.cancel();
      glyph.remove();
      landing.classList.remove('drag-source');
    }
    cancelFlatTravel = null;
  }
  cancelFlatTravel = clear;
  Promise.all(moving.map(({ animation }) => animation.finished)).then(() => {
    clear();
    done();
  }, () => {});
}

function popFlatPieceHead(square: Square, before: Board, done: () => void) {
  const tile = squares.get(square);
  const original = tile?.querySelector<HTMLElement>('.piece');
  if (!tile || !original?.animate) {
    done();
    return;
  }
  const rect = original.getBoundingClientRect();
  const fontSize = getComputedStyle(original).fontSize;
  const [file, rank] = squareCoordinates(square);
  const x = file - 3.5;
  const z = 3.5 - rank;
  const lift = 0.40;
  const side = orientation === 'white' ? 1 : -1;
  const tileRect = tile.getBoundingClientRect();
  const colliders = [...before.entries()].filter(([at]) => at !== square).map(([at]) => {
    const [file, rank] = squareCoordinates(at);
    return { x: file - 3.5, y: 0, z: 3.5 - rank, height: 0.60, radius: 0.25 };
  });
  const simulation = simulateHeadRoll([x, lift, z], 0, 0.16, (x, z) =>
    before.hasTile(squareAt(Math.floor(x + 4), 7 - Math.floor(z + 4))) ? 0 : undefined, colliders);
  const head = original.cloneNode(true) as HTMLElement;
  const body = original.cloneNode(true) as HTMLElement;
  for (const part of [head, body]) {
    part.classList.add('floating-piece');
    part.style.fontSize = fontSize;
    part.style.left = rect.left + rect.width / 2 + 'px';
    part.style.top = rect.top + rect.height / 2 + 'px';
  }
  head.style.clipPath = 'inset(0 0 53% 0)';
  body.style.clipPath = 'inset(47% 0 0 0)';
  tile.classList.add('drag-source');
  document.body.append(body, head);

  const start = 'translate(-50%, -50%)';
  const duration = { duration: headPopDuration, fill: 'forwards' } as const;
  const samples = Array.from({ length: 73 }, (_, index) => headPopTiming(index * headPopDuration / 72));
  const launch = head.animate(samples.map(({ seconds, headOpacity }) => {
    simulation.advanceTo(seconds);
    const pose = simulation.body;
    const dx = (pose.x - x) * side * tileRect.width;
    const dy = ((pose.z - z) * side - (pose.y - lift) * 0.68) * tileRect.height;
    const angle = pose.angle * (pose.axis[2] > 0 ? -side : side);
    return { transform: start + ' translate(' + dx + 'px, ' + dy + 'px) rotate(' + angle + 'rad)', opacity: headOpacity };
  }), duration);
  const fade = body.animate(samples.map(({ bodyOpacity }) => ({
    opacity: bodyOpacity, transform: start + ' translateY(' + (1 - bodyOpacity) * 0.18 + 'em)',
  })), duration);

  function clear() {
    launch.cancel();
    fade.cancel();
    tile!.classList.remove('drag-source');
    head.remove();
    body.remove();
    cancelFlatTravel = null;
  }
  cancelFlatTravel = clear;
  Promise.all([launch.finished, fade.finished]).then(() => {
    clear();
    done();
  }, () => {});
}

function strikeFlat(
  { from, to, before }: EffectMove, effects: readonly ScheduledEffect[], strikeLeg: TravelLeg, done: () => void,
) {
  renderBoard(before, effects);
  const source = squares.get(from);
  const target = squares.get(to);
  const original = source?.querySelector<HTMLElement>('.piece');
  const targetGlyph = target?.querySelector<HTMLElement>('.piece');
  if (!source || !target || !original || !targetGlyph) {
    done();
    return;
  }
  const start = source.getBoundingClientRect();
  const end = target.getBoundingClientRect();
  const x = start.left + start.width / 2;
  const y = start.top + start.height / 2;
  const targetX = end.left + end.width / 2;
  const targetY = end.top + end.height / 2;
  const [fromFile, fromRank] = squareCoordinates(from);
  const [targetFile, targetRank] = squareCoordinates(to);
  const side = orientation === 'white' ? 1 : -1;
  const screenPoint = (file: number, rank: number) => ({
    px: x + (file - fromFile) * start.width * side,
    py: y + (fromRank - rank) * start.height * side,
  });
  const glyph = original.cloneNode(true) as HTMLElement;
  const style = getComputedStyle(original);
  glyph.classList.add('floating-piece');
  glyph.style.fontSize = style.fontSize;
  const makeTrail = () => {
    const element = document.createElement('span');
    element.className = 'ultimatum-trail';
    element.style.fontSize = style.fontSize;
    element.style.setProperty('--strike-color', style.color);
    element.setAttribute('aria-hidden', 'true');
    return element;
  };
  const trails = [makeTrail(), makeTrail()];
  const victim = targetGlyph.cloneNode(true) as HTMLElement;
  victim.classList.add('floating-piece');
  victim.style.fontSize = getComputedStyle(targetGlyph).fontSize;
  const standing = [...before.entries()].filter(([square]) => square !== from && square !== to).map(([square]) => {
    const [file, rank] = squareCoordinates(square);
    return { x: file, y: 0, z: -rank, height: 0.69, radius: 0.26 };
  });
  const lastSeg = strikeLeg.segments[strikeLeg.segments.length - 1];
  const knockAngle = Math.atan2(lastSeg.from.rank - lastSeg.to.rank, lastSeg.to.file - lastSeg.from.file);
  const knockback = simulateCaptureKnockback([targetFile, 0.34, -targetRank], 0,
    knockAngle, 0.28,
    (x, z) => before.hasTile(squareAt(Math.round(x), -Math.round(z))) ? 0 : undefined, standing);
  document.body.append(...trails, victim, glyph);
  source.classList.add('drag-source');

  let frame = 0;
  function clear() {
    cancelAnimationFrame(frame);
    source!.classList.remove('drag-source');
    target!.classList.remove('drag-source');
    for (const trail of trails) trail.remove();
    victim.remove();
    glyph.remove();
    cancelFlatTravel = null;
  }
  cancelFlatTravel = clear;
  const started = performance.now();
  function tick(now: number) {
    const elapsed = now - started;
    const motion = ultimatumMotion(elapsed, strikeLeg.length);
    const headPoint = sampleLeg(strikeLeg, motion.progress);
    const headScreen = screenPoint(headPoint.file, headPoint.rank);
    glyph.style.left = headScreen.px + 'px';
    glyph.style.top = headScreen.py - motion.lift * start.height + 'px';
    const intervals = sampleLegIntervals(strikeLeg, motion.trailStart, motion.progress);
    for (const [index, trail] of trails.entries()) {
      const interval = intervals[index];
      if (!interval) {
        trail.style.opacity = '0';
        continue;
      }
      const tailPos = screenPoint(interval.tail.file, interval.tail.rank);
      const headPos = screenPoint(interval.head.file, interval.head.rank);
      const segDx = headPos.px - tailPos.px;
      const segDy = headPos.py - tailPos.py;
      trail.style.left = tailPos.px + 'px';
      trail.style.top = tailPos.py + 'px';
      trail.style.width = Math.hypot(segDx, segDy) + 'px';
      trail.style.transform = 'translateY(-50%) rotate(' + Math.atan2(segDy, segDx) + 'rad)';
      trail.style.opacity = String(motion.trailOpacity * 0.75);
    }
    target!.classList.toggle('drag-source', motion.impacted);
    victim.style.opacity = motion.impacted ? String(motion.victimOpacity) : '0';
    if (motion.impacted) {
      knockback.advanceTo(motion.impactSeconds);
      const body = knockback.body;
      victim.style.left = targetX + (body.x - targetFile) * end.width * side + 'px';
      victim.style.top = targetY + (body.z + targetRank) * end.height * side - (body.y - 0.34) * start.height * 0.65 + 'px';
      victim.style.transform = 'translate(-50%, -50%) rotate(' + (body.angle * side) + 'rad)';
    }
    if (elapsed < ultimatumDuration) frame = requestAnimationFrame(tick);
    else {
      clear();
      done();
    }
  }
  tick(started);
}

const flatFragmentClips = ['0 50% 50% 0', '0 0 50% 50%', '50% 50% 0 0', '50% 0 0 50%'];
const flatFragmentGeometry: readonly FragmentMesh[] = [
  { vertices: [], center: [-0.15, 0.47, -0.12], radius: 0.15 },
  { vertices: [], center: [0.15, 0.47, -0.12], radius: 0.15 },
  { vertices: [], center: [-0.15, 0.19, 0.12], radius: 0.15 },
  { vertices: [], center: [0.15, 0.19, 0.12], radius: 0.15 },
];

function paradoxVictims(blast: EffectBurst) {
  return [...blast.before.entries()].filter(([, piece]) => blast.after.squareOf(piece.id) === undefined);
}

function blastFlat(blast: EffectBurst, done: () => void) {
  renderBoard(blast.after);
  const sample = squares.get(blast.center) ?? squares.get(blast.after.tiles[0]);
  if (!sample) {
    done();
    return;
  }
  const stageBounds = stage.getBoundingClientRect();
  const tile = sample.getBoundingClientRect();
  const [sampleFile, sampleRank] = squareCoordinates(sample.dataset.square as Square);
  const [centerFile, centerRank] = squareCoordinates(blast.center);
  const side = orientation === 'white' ? 1 : -1;
  const centerX = tile.left - stageBounds.left + tile.width / 2 + (centerFile - sampleFile) * tile.width * side;
  const centerY = tile.top - stageBounds.top + tile.height / 2 - (centerRank - sampleRank) * tile.height * side;
  const flash = document.createElement('span');
  flash.className = 'paradox-flash';
  flash.setAttribute('aria-hidden', 'true');
  flash.style.left = centerX + 'px';
  flash.style.top = centerY + 'px';
  flash.style.width = tile.width * 4 + 'px';
  stage.append(flash);
  const pieces = paradoxVictims(blast).map(([square, piece]) => {
    const [file, rank] = squareCoordinates(square);
    const simulation = simulateKingShatter(flatFragmentGeometry, [file, 0, -rank], 0,
      (x, z) => blast.after.hasTile(squareAt(Math.round(x), -Math.round(z))) ? 0 : undefined,
      { blastCenter: [centerFile, -centerRank] });
    const glyphs = flatFragmentClips.map(clip => {
      const glyph = pieceSymbol(piece);
      glyph.classList.add('floating-piece', 'paradox-fragment');
      glyph.style.clipPath = 'inset(' + clip + ')';
      glyph.style.fontSize = tile.width * 0.74 + 'px';
      stage.append(glyph);
      return glyph;
    });
    return { simulation, glyphs };
  });

  let frame = 0;
  const started = performance.now();
  function clear() {
    cancelAnimationFrame(frame);
    flash.remove();
    for (const { glyphs } of pieces) for (const glyph of glyphs) glyph.remove();
    cancelFlatTravel = null;
  }
  cancelFlatTravel = clear;
  function tick(now: number) {
    const elapsed = now - started;
    const progress = Math.min(1, elapsed / paradoxBlastDuration);
    flash.style.opacity = String((1 - Math.min(1, progress * 5)) ** 2);
    flash.style.transform = 'translate(-50%, -50%) scale(' + (0.35 + Math.min(1, progress * 4) * 0.65) + ')';
    for (const { simulation, glyphs } of pieces) {
      simulation.advanceTo(elapsed / 1000);
      for (const [index, body] of simulation.bodies.entries()) {
        const glyph = glyphs[index];
        glyph.style.left = centerX + (body.x - centerFile) * tile.width * side + 'px';
        glyph.style.top = centerY + ((body.z + centerRank) * side - body.y * 0.65) * tile.height + 'px';
        glyph.style.transform = 'translate(-50%, -50%) rotate(' + (body.angle * side) + 'rad)';
        glyph.style.opacity = String(1 - Math.max(0, (progress - 0.6) / 0.4));
      }
    }
    if (progress < 1) frame = requestAnimationFrame(tick);
    else {
      clear();
      done();
    }
  }
  tick(started);
}

function presentTurn(action: Action, next: GameState, animateMovement = false, complete?: () => void) {
  const actor = state.turn;
  const previousEffects = state.scheduledEffects;
  const previousPlayerEffects = state.playerEffects;
  const loweredSquare = action.type === 'playCard' && action.card === lowerTileCard ? action.target : undefined;
  const previewed = loweredSquare && lowerTilePreview?.square === loweredSquare ? lowerTilePreview.board : undefined;
  const recorded = recordTurn(action, next);
  const { previous, previousKnights, beforeCharlieKnights, turns, shattered, headVictim } = recorded;
  const smooth = !prefersReducedMotion();
  const yellowMoves = smooth ? recorded.yellowMoves : [];
  const yellowArrivals = smooth ? recorded.yellowArrivals : [];
  const charlieMoves = smooth ? recorded.charlieMoves : [];
  const paradoxes = smooth ? recorded.paradoxes : [];
  const beforeCharlie = charlieMoves[0]?.before;
  const afterYellowBoard = beforeCharlie ?? next.board;
  const afterYellowMoves = yellowArrivals.length
    ? afterYellowBoard.withChanges(Object.fromEntries(yellowArrivals.map(square => [square, null])))
    : afterYellowBoard;
  const beforeYellow = yellowMoves[0]?.before ?? (yellowArrivals.length ? afterYellowMoves : beforeCharlie);
  const beforeRotation = (paradoxes[0]?.before ?? beforeYellow)?.rotated(-turns) ?? recorded.beforeRotation;
  actions = status.type === 'playing' ? legalActions(next) : [];
  clearSelection();
  const renderer = scene;
  const tilesAdded = next.board.tiles.length > previous.tiles.length;
  const firstLowering = loweredSquare ? previewed ?? lowerTileOnce(previous, loweredSquare) : undefined;
  const terrainStart = firstLowering ?? previous;
  const terrainChanged = terrainStart.tiles.some(square => !beforeRotation.hasTile(square))
    || beforeRotation.tiles.some(square => terrainStart.terrainAt(square) !== beforeRotation.terrainAt(square));
  const animateFirstLowering = firstLowering && !previewed;
  const terrainMotion = terrainChanged || animateFirstLowering;
  const victim = smooth ? headVictim : undefined;
  const strikes = smooth ? next.effectMoves.filter(event => event.effect === ultimatumCard) : [];
  const beforeStrike = strikes[0]?.before ?? beforeRotation;
  const captureSpills = smooth ? trenchcoatSpills(previous, beforeStrike) : [];
  const strikeEffects = [...new Set([...previousEffects, ...next.scheduledEffects])];
  const strikeLegFor = (strike: EffectMove): TravelLeg => {
    const queen = strike.before.at(strike.from);
    const view = queen ? state.rules.boardFor(strike.before, queen.color, next.playerEffects) : strike.before;
    const ray = ultimatumStrikeRay(strike.before, strikeEffects, strike.from, strike.to);
    return buildStrikeLeg(view, strike.from, strike.to, square => terrainHeight(strike.before.terrain[square]), ray);
  };
  const travel = animateMovement && smooth ? movementPaths(action, previous, beforeStrike, actor, previousPlayerEffects) : [];
  let completed = false;
  const done = () => {
    if (completed) return;
    completed = true;
    const restoreFocus = turnMotion !== null && (!online || board.contains(document.activeElement));
    finishTurnMotion = null;
    turnMotion = null;
    if (action.type === 'playCard' && actor !== online?.color) showPlayedCard(action.card, actor);
    renderGame();
    if (restoreFocus) setBoardFocus(focusedSquare, true);
    complete?.();
  };
  function animatePawnSpills(spills: readonly PawnSpill[], settled: Board, advance: () => void, appearances = beforeCharlieKnights) {
    if (!spills.length) {
      advance();
      return;
    }
    turnMotion = 'moving';
    if (renderer) {
      renderer.spillPawns(sceneFrame(settled, next.scheduledEffects, appearances), spills, advance);
    } else {
      renderBoard(settled);
      spillFlatPawns(spills, advance);
    }
    if (turnMotion) renderSelection();
  }
  function animateCharlieHorses(index = 0, appearances = beforeCharlieKnights) {
    const move = charlieMoves[index];
    if (!move) {
      done();
      return;
    }
    turnMotion = 'moving';
    const piece = move.before.at(move.from);
    const view = piece ? state.rules.boardFor(move.before, piece.color, next.playerEffects) : move.before;
    const knight = knightRoute(move.from, move.to, view);
    const waypoints = knight?.path ?? [move.from, move.to];
    const legs = piece
      ? buildTravelLegs(view, piece, waypoints, square => terrainHeight(move.before.terrain[square]), { knight })
      : undefined;
    const travel: PieceTravel[] = [{
      path: waypoints,
      leap: knight !== undefined,
      knight,
      legs,
    }];
    const nextAppearances = advanceKnightMove(appearances, move.before, move.from, move.to);
    const settled = charlieMoves[index + 1]?.before ?? next.board;
    const advance = () => animatePawnSpills(trenchcoatSpills(move.before, settled), settled,
      () => animateCharlieHorses(index + 1, nextAppearances), nextAppearances);
    if (renderer) {
      renderer.movePieces(sceneFrame(move.before, next.scheduledEffects, appearances), travel, advance);
    } else {
      renderBoard(move.before);
      if (!moveFlatPieces(travel, advance)) advance();
    }
    if (turnMotion) renderSelection();
  }
  function animateArrival() {
    if (!yellowArrivals.length) {
      animateCharlieHorses();
      return;
    }
    turnMotion = 'summoning';
    if (renderer) {
      renderer.revealYellowKings(
        sceneFrame(afterYellowBoard, next.scheduledEffects, beforeCharlieKnights),
        new Set(yellowArrivals),
        () => animateCharlieHorses(),
      );
    } else {
      renderBoard(afterYellowBoard);
      revealFlatYellowKings(yellowArrivals, () => animateCharlieHorses());
    }
    if (turnMotion) renderSelection();
  }
  function animateYellow(index = 0) {
    const move = yellowMoves[index];
    if (!move) {
      animateArrival();
      return;
    }
    turnMotion = 'moving';
    const travel: PieceTravel[] = [{ path: [move.from, move.to], leap: false }];
    const settled = yellowMoves[index + 1]?.before ?? afterYellowMoves;
    const advance = () => animatePawnSpills(trenchcoatSpills(move.before, settled), settled, () => animateYellow(index + 1));
    if (renderer) {
      renderer.movePieces(sceneFrame(move.before, next.scheduledEffects, beforeCharlieKnights), travel, advance);
    } else {
      renderBoard(move.before);
      if (!moveFlatPieces(travel, advance)) advance();
    }
  }
  function animateParadoxes(index = 0) {
    const blast = paradoxes[index];
    if (!blast) {
      animateYellow();
      return;
    }
    turnMotion = 'shattering';
    const advance = () => animateParadoxes(index + 1);
    if (renderer) {
      const victims = paradoxVictims(blast).map(([square, piece]) => displayPiece(piece, square, beforeCharlieKnights));
      renderer.blastPieces(sceneFrame(blast.after, next.scheduledEffects, beforeCharlieKnights), victims, blast.center, advance);
    } else blastFlat(blast, advance);
    if (turnMotion) renderSelection();
  }
  const hasMotion = turns || terrainMotion || shattered.length || travel.length || strikes.length || victim || captureSpills.length
    || yellowMoves.length || yellowArrivals.length || charlieMoves.length || paradoxes.length;
  if (renderer && (tilesAdded || (smooth && hasMotion))) {
    const destination = sceneFrame(beforeRotation, next.scheduledEffects, beforeCharlieKnights);
    const movingFrom = { ...sceneFrame(previous, previousEffects, previousKnights), tiles: beforeRotation.tiles };
    const firstStrike = strikes.length ? sceneFrame(beforeStrike, strikeEffects, beforeCharlieKnights) : destination;
    finishTurnMotion = done;
    const spin = () => {
      turnMotion = 'rotating';
      renderer.spin(destination, turns, () => animateParadoxes());
    };
    const animateTerrain = (to: BoardFrame, done: () => void) => {
      turnMotion = 'sliding';
      const start = sceneFrame(terrainStart, previousEffects, previousKnights);
      const finish = () => {
        if (terrainChanged) renderer.slide(start, to, done);
        else done();
      };
      if (animateFirstLowering) renderer.slide(sceneFrame(previous, previousEffects, previousKnights), start, finish);
      else finish();
    };
    const animateBoard = () => {
      if (terrainMotion && !strikes.length) {
        animateTerrain(destination, () => {
          if (turns) {
            spin();
            renderSelection();
          } else animateParadoxes();
        });
      } else if (turns) spin();
      else animateParadoxes();
    };
    const animateTurn = () => {
      if (!shattered.length) {
        animateBoard();
        return;
      }
      turnMotion = 'shattering';
      renderer.shatterKings(destination, shattered, () => {
        animateBoard();
        if (turnMotion) renderSelection();
      });
    };
    function animateStrikes(index = 0) {
      const strike = strikes[index];
      if (!strike) {
        animateTurn();
        return;
      }
      turnMotion = 'striking';
      renderer!.strikeUltimatum(sceneFrame(strike.before, strikeEffects), { ...strike, leg: strikeLegFor(strike) }, () => {
        const settled = strikes[index + 1]?.before ?? beforeRotation;
        animatePawnSpills(trenchcoatSpills(strike.before, settled), settled, () => animateStrikes(index + 1));
        if (turnMotion) renderSelection();
      });
    }
    const animateEffects = () => {
      if (strikes.length && terrainMotion) {
        animateTerrain(firstStrike, () => {
          animateStrikes();
          if (turnMotion) renderSelection();
        });
      } else if (victim) {
        turnMotion = 'beheading';
        renderer.popPieceHead(firstStrike, victim, () => {
          animateStrikes();
          if (turnMotion) renderSelection();
        });
      } else animateStrikes();
    };
    const animateSequence = () => {
      const afterMovement = () => animatePawnSpills(captureSpills, beforeStrike, animateEffects);
      if (!travel.length) {
        afterMovement();
        return;
      }
      turnMotion = 'moving';
      renderer.movePieces(movingFrom, travel, () => {
        afterMovement();
        if (turnMotion) renderSelection();
      });
    };
    const fitted = tilesAdded && renderer.fitAddedTiles(travel.length ? movingFrom : firstStrike, next.board.tiles, smooth, () => {
      animateSequence();
      if (turnMotion) renderSelection();
    });
    if (fitted) turnMotion = 'fitting';
    else if (smooth && hasMotion) animateSequence();
  } else if (!renderer && (travel.length || strikes.length || victim || captureSpills.length
    || yellowMoves.length || yellowArrivals.length || charlieMoves.length || paradoxes.length)) {
    function animateStrikes(index = 0) {
      const strike = strikes[index];
      if (!strike) {
        animateParadoxes();
        return;
      }
      turnMotion = 'striking';
      strikeFlat(strike, strikeEffects, strikeLegFor(strike), () => {
        const settled = strikes[index + 1]?.before ?? beforeRotation;
        animatePawnSpills(trenchcoatSpills(strike.before, settled), settled, () => animateStrikes(index + 1));
      });
      if (turnMotion) renderSelection();
    }
    finishTurnMotion = done;
    if (victim) {
      turnMotion = 'beheading';
      renderBoard(previous, previousEffects);
      popFlatPieceHead(victim.square, previous, animateStrikes);
    } else {
      turnMotion = 'moving';
      const afterMovement = () => animatePawnSpills(captureSpills, beforeStrike, animateStrikes);
      if (!travel.length || !moveFlatPieces(travel, afterMovement)) afterMovement();
    }
  }
  if (completed) return;
  if (turnMotion && strikes.length) {
    renderHand();
    renderSelection();
  } else if (turnMotion) renderGame();
  else done();
}

function startDrop(settle?: SettleDrop) {
  if (settle && !prefersReducedMotion()) pendingDrop = settle();
}

function finishDrop(done: () => void) {
  if (!pendingDrop) {
    done();
    return;
  }
  renderSelection();
  pendingDrop.finish(() => {
    pendingDrop = undefined;
    done();
  });
}

function cancelPendingDrop() {
  pendingDrop?.cancel();
  pendingDrop = undefined;
}

function commit(action: Action, settle?: SettleDrop) {
  if (!canPlayTurn() || boardBusy()) return;
  if ('endRotation' in action && action.endRotation !== undefined) {
    const title = action.type === 'playCard' && action.card === boardRotationCard
      ? 'Choose the first Circus rotation' : 'Rotate at the end of your turn';
    pickRotation(title, endRotationChoices(state, actions, action),
      direction => submitAction({ ...action, endRotation: direction }), true);
    return;
  }
  submitAction(action, settle);
}

function pickRotation(title: string, directions: readonly RotationDirection[], choose: (direction: RotationDirection) => void, canCancel = false) {
  byId('circus-rotation-title').textContent = title;
  const options = ([-1, 1] as const).map(direction => {
    const button = document.createElement('button');
    button.className = 'button button-outline';
    button.textContent = direction === 1 ? 'Clockwise' : 'Counterclockwise';
    button.disabled = !directions.includes(direction);
    button.onclick = () => {
      rotationDialog.close();
      choose(direction);
    };
    return button;
  });
  const cancel = () => {
    rotationDialog.close();
    clearSelection();
    renderSelection();
  };
  if (canCancel) {
    const button = document.createElement('button');
    button.className = 'button button-outline';
    button.textContent = 'Cancel';
    button.onclick = cancel;
    options.push(button);
  }
  rotationDialog.oncancel = event => {
    event.preventDefault();
    if (canCancel) cancel();
  };
  byId('circus-rotation-options').replaceChildren(...options);
  rotationDialog.showModal();
}

function submitAction(action: Action, settle?: SettleDrop) {
  if (!canPlayTurn() || boardBusy()) return;
  if (action.type === 'playCard' && action.card === chessdleCard && action.target) {
    const target = action.target;
    cardSelection = [];
    renderSelection();
    chessdleDialog.edit(state.turn, squareLabel(target), pattern => {
      if (!canPlayTurn() || boardBusy()) return;
      if (online) {
        online.createChessdle(target, pattern, action.endRotation);
        clearSelection();
        renderGame();
        return;
      }
      const next = applyAction(state, action);
      if (next.chessdle) {
        const sequence = next.chessdle.sequence;
        const round = new ChessdleRound(pattern, () => showChessdle(sequence, round.view()), won => {
          if (localChessdle !== round) return;
          localChessdle = null;
          const resolution: Action = { type: 'resolveChessdle', won };
          presentTurn(resolution, applyAction(state, resolution));
        });
        localChessdle = round;
        chessdleUpdate = { sequence, view: round.view() };
      }
      presentTurn(action, next);
    });
    return;
  }
  if (online) {
    online.submit(action);
    startDrop(settle);
    if (!pendingDrop) {
      const preview = action.type === 'playCard' && action.card === lowerTileCard ? lowerTilePreview : null;
      clearSelection();
      lowerTilePreview = preview;
    }
    renderGame();
  } else {
    const next = applyAction(state, action);
    startDrop(settle);
    finishDrop(() => presentTurn(action, next));
  }
}

export function showChessdle(sequence: number, view: ChessdleView) {
  if (sequence < state.sequence) return;
  chessdleUpdate = { sequence, view };
  renderSelection();
}

function replyChessdle(sequence: number, command: ChessdleReply) {
  if (state.chessdle?.sequence !== sequence || !canPlayTurn() || boardBusy()) return;
  if (online) online.replyChessdle(sequence, command);
  else if (command.type === 'chessdleStart') localChessdle?.start();
  else if (command.type === 'chessdleGuess') localChessdle?.guess(command.pattern, command.attempt);
  else if (command.type === 'chessdleForfeit') localChessdle?.forfeit();
  else localChessdle?.continue();
}

function resetMatchPresentation() {
  cancelPendingDrop();
  localChessdle?.close();
  localChessdle = null;
  chessdleUpdate = null;
  chessdleDialog.reset();
  cancelCameraDrag();
  cancelFlatTravel?.();
  scene?.cancelAnimation();
  scene?.resetCamera();
  finishTurnMotion = null;
  deferredTurn = null;
  turnMotion = null;
  cameraMotion = null;
  inspectedSquare = null;
  personalNames.clear();
  clearTimeout(playedCardTimer);
  playedCards.length = 0;
  playedCard.hidden = true;
  previewHandCard(null);
  if (promotionDialog.open) promotionDialog.close('cancel');
  if (rotationDialog.open) rotationDialog.close('cancel');
  clearSelection();
}

export function openOnlineMatch(controls: OnlineControls, turns: readonly AcceptedPacket[]) {
  resetMatchPresentation();
  knightAppearances = new Map();
  online = controls;
  orientation = controls.color ?? 'white';
  state = newMatch(undefined, controls.draw ? 'random' : 'testing');
  assignPieceNames(personalNames, state.board, controls.matchSeed);
  lastSquares = [];
  history.length = 0;
  for (const turn of turns) recordTurn(turn.action, replayTurn(state, turn, controls.draw));
  refreshActions();
  setBoardFocus(state.board.hasTile('e2') ? 'e2' : state.board.tiles[0]);
  renderGame();
  if (state.board.tiles.length > 64) {
    scene?.fitAddedTiles(sceneFrame(state.board), state.board.tiles, false, () => {});
    renderSelection();
  }
}

export function showOnlineTurn(turn: AcceptedPacket, done: () => void) {
  const fromAnotherPlayer = online?.color !== state.turn;
  const next = replayTurn(state, turn, online?.draw);
  const show = () => finishDrop(() => presentTurn(turn.action, next, fromAnotherPlayer, done));
  if (cameraMotion) deferredTurn = show;
  else show();
}

function playDeferredTurn() {
  const deferred = deferredTurn;
  deferredTurn = null;
  deferred?.();
}

export function closeOnlineMatch() {
  resetMatchPresentation();
  online = null;
  if (scene) scene.show({ ...sceneFrame(state.board, []), pieces: [] });
}

export function refreshOnlineControls() {
  if (online?.canSubmit()) {
    cancelPendingDrop();
    if (!cardSelected) lowerTilePreview = null;
  }
  renderHand();
  renderSelection();
}

function pickPiece(title: string, color: Color, choices: readonly { action: Action; kind: Promotion }[], required = false) {
  promotionTitle.textContent = title;
  cancelPromotion.hidden = required;
  promotionOptions.replaceChildren(...choices.filter(({ kind }, index) => choices.findIndex(choice => choice.kind === kind) === index).map(({ action, kind }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button button-outline';
    button.append(pieceSymbol({ color, kind }), pieceNames[kind] ?? kind);
    button.addEventListener('click', () => {
      promotionDialog.close();
      commit(action);
    });
    return button;
  }));
  promotionDialog.showModal();
}

function pickPromotion(choices: Action[]) {
  const first = choices[0];
  const move = first.type === 'playCard' ? first.move : first;
  const deferred = move?.type === 'promote';
  const square = move?.type === 'promote' ? move.square : move?.type === 'move' ? move.to : undefined;
  const color = first.type === 'playCard' ? opponent(state.turn) : state.turn;
  const title = square ? 'Promote your pawn on ' + squareLabel(square) : 'Promote your pawn';
  const options = choices.flatMap(action => {
    const move = action.type === 'playCard' ? action.move : action;
    if ((move?.type !== 'move' && move?.type !== 'promote') || !move.promotion) return [];
    return [{ action, kind: move.promotion }];
  });
  pickPiece(title, color, options, deferred);
}

promotionDialog.addEventListener('cancel', event => {
  if (cancelPromotion.hidden) event.preventDefault();
});

function previewLowerTile(square: Square) {
  lowerTilePreview = { square, board: lowerTileOnce(state.board, square), animating: false };
  if (scene && !prefersReducedMotion()) {
    const preview = lowerTilePreview;
    preview.animating = true;
    finishTurnMotion = () => {
      preview.animating = false;
      finishTurnMotion = null;
      if (preview.queued) commit(preview.queued);
      else renderSelection();
    };
    scene.slide(sceneFrame(state.board), sceneFrame(preview.board), finishTurnMotion);
  }
  renderSelection();
}

function selectCardSquare(card: Card, square: Square) {
  if (lowerTilePreview?.queued) return;
  const targeting = cardTargeting(card);
  const choices = targetOptions().get(square);
  const canRepeat = card === mindControlCard || card === lowerTileCard;
  if (cardSelection.includes(square) && (!canRepeat || !choices?.length)) {
    cardSelection = cardInfo[card]?.fixedTarget && square === cardSelection[0]
      ? [] : cardSelection.filter(selected => selected !== square);
    renderSelection();
    return;
  }
  if (!choices?.length) return;
  const action = choices[0];
  if (action?.type !== 'playCard') return;
  if (action.summon) {
    pickPiece('Summon on ' + squareLabel(square), state.turn, choices.flatMap(choice =>
      choice.type === 'playCard' && choice.summon ? [{ action: choice, kind: choice.summon }] : []));
    return;
  }
  if (action.move?.type === 'move' && action.move.promotion && cardSelection.length + 1 === cardSquares(action).length) {
    pickPromotion(choices);
    return;
  }
  cardSelection.push(square);
  if (card === lowerTileCard && cardSelection.length === 1) {
    previewLowerTile(square);
    return;
  }
  if (targeting !== 'batch' && cardSelection.length === cardSquares(action).length) {
    if (lowerTilePreview?.animating) {
      lowerTilePreview.queued = action;
      renderSelection();
      return;
    }
    commit(action);
    return;
  }
  const complete = targeting === 'batch' && targetOptions().size === 0 ? completeCardSelection() : undefined;
  if (complete) commit(complete);
  else renderSelection();
}

function selectSquare(square: Square, settle?: SettleDrop) {
  if (boardBusy() || !canPlayTurn()) return;
  if (status.type !== 'playing') return;
  if (cardSelected) {
    selectCardSquare(cardSelected, square);
    return;
  }
  const choices = targetOptions().get(square);
  if (choices?.length) {
    const first = choices[0];
    if (first.type === 'jump') {
      if (first.path.length === jumpPath.length + 1) commit(first, settle);
      else {
        startDrop(settle);
        finishDrop(() => {
          jumpPath.push(square);
          renderSelection();
        });
      }
    } else if (first.type === 'move' && first.step && !rookStepFrom) {
      startDrop(settle);
      finishDrop(() => {
        rookStepFrom = square;
        renderSelection();
      });
    } else if (first.type === 'move' && first.promotion) {
      pickPromotion(choices);
    } else {
      commit(first, settle);
    }
    return;
  }
  if (jumpPath.length || rookStepFrom) return;
  const canSelect = actions.some(action => 'from' in action && action.from === square);
  selected = canSelect && selected !== square ? square : null;
  renderSelection();
}

function clickSquare(event: MouseEvent) {
  if (boardBusy()) return;
  const target = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-square]');
  if (!target) return;
  const square = target.dataset.square as Square;
  if (Number.isFinite(event.clientX) && Number.isFinite(event.clientY) && event.detail) {
    aimPointer = { x: event.clientX, y: event.clientY, square };
  }
  inspectSquare(square);
  setBoardFocus(square);
  selectSquare(square);
}

const cancelDrag = connectBoardDrag(board, {
  begin(source) {
    if (!jumpPath.length && !rookStepFrom) selected = source;
    setBoardFocus(source);
    renderSelection();
    return new Set(targetOptions().keys());
  },
  drop(destination, settle) {
    setBoardFocus(destination, true);
    selectSquare(destination, settle);
  },
  visual(source) {
    const renderer = scene;
    if (!renderer) return;
    return {
      move: (x, y, target) => renderer.drag(source, x, y, target),
      settle(x, y, target) {
        const destination = target.dataset.square as Square;
        const { board } = state;
        const yaw = board.at(source)?.kind === 'knight' ? knightLastYaw(board, source, destination) : undefined;
        return progress => renderer.settleDrag(x, y, destination, progress, yaw);
      },
      remove: () => renderer.endDrag(),
    };
  },
});

function prefersReducedMotion() {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function returnCamera() {
  const renderer = scene;
  if (!renderer || !cameraMotion) return;
  function finished() {
    cameraMotion = null;
    renderHand();
    renderSelection();
    playDeferredTurn();
  }
  if (prefersReducedMotion()) {
    renderer.cancelAnimation();
    renderer.resetCamera();
    finished();
    return;
  }
  cameraMotion = 'returning';
  renderSelection();
  renderer.returnCamera(finished);
}

const cancelCameraDrag = connectCameraDrag(stage, {
  enabled: () => scene !== null,
  begin() {
    if (!scene || turnMotion || pendingDrop || lowerTilePreview?.animating || promotionDialog.open) return false;
    scene.cancelAnimation();
    cancelDrag();
    cameraMotion = 'held';
    renderHand();
    renderSelection();
    return true;
  },
  move: (x, y) => scene?.orbit(x, y),
  end: returnCamera,
});

stage.addEventListener('wheel', event => {
  if (!scene || event.ctrlKey || event.deltaY === 0) return;
  event.preventDefault();
  const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.clientHeight : 1;
  scene.zoomByWheel(event.deltaY * units, !prefersReducedMotion());
}, { passive: false });

board.addEventListener('pointerover', event => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-square]');
  const square = button?.dataset.square as Square | undefined;
  scene?.hoverSquare(square ?? null);
  if (!scene && cardSelected === expansionCard) queueBoardFocus();
  if (square) inspectSquare(square);
});
board.addEventListener('pointermove', event => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-square]');
  aimPointer = { x: event.clientX, y: event.clientY, square: button?.dataset.square as Square | undefined };
  if (cardAimSource()) updateCardAim();
});
board.addEventListener('pointerleave', () => {
  scene?.hoverSquare(null);
  if (!scene && cardSelected === expansionCard) queueBoardFocus();
  aimPointer = null;
  updateCardAim();
});
board.addEventListener('pointerdown', queueBoardFocus);
board.addEventListener('focusin', event => {
  queueBoardFocus();
  const square = (event.target as HTMLElement).dataset.square as Square | undefined;
  if (square) inspectSquare(square);
});
board.addEventListener('focusout', queueBoardFocus);
board.addEventListener('keydown', queueBoardFocus);
board.addEventListener('click', clickSquare);
board.addEventListener('keydown', event => {
  if (boardBusy()) return;
  const offsets: Record<string, readonly [number, number]> = {
    ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
  };
  if (!Object.hasOwn(offsets, event.key)) return;
  const direction = offsets[event.key];
  event.preventDefault();
  const side = orientation === 'white' ? 1 : -1;
  const [file, rank] = squareCoordinates(focusedSquare);
  const dx = direction[0] * side;
  const dy = direction[1] * side;
  let closest: Square | undefined;
  let distance = Infinity;
  for (const square of squares.keys()) {
    const [x, y] = squareCoordinates(square);
    if ((dx && y !== rank) || (dy && x !== file)) continue;
    const steps = (x - file) * dx + (y - rank) * dy;
    if (steps > 0 && steps < distance) {
      closest = square;
      distance = steps;
    }
  }
  if (closest) setBoardFocus(closest, true);
});

function previewHandCard(target: EventTarget | null) {
  const button = target instanceof Element ? target.closest<HTMLButtonElement>('button[data-card]') : null;
  if (handPreview === button) return;
  handPreview = button;
  if (!button?.dataset.card) {
    cardPreview.hidden = true;
    return;
  }
  const rect = button.getBoundingClientRect();
  cardPreview.replaceChildren(...cardFace(button.dataset.card));
  cardPreview.hidden = false;
  const { width, height } = cardPreview.getBoundingClientRect();
  const left = Math.max(8, Math.min(innerWidth - width - 8, rect.left + (rect.width - width) / 2));
  const top = rect.top - height - 10;
  cardPreview.style.left = left + 'px';
  cardPreview.style.top = Math.max(8, Math.min(innerHeight - height - 8, top >= 8 ? top : rect.bottom + 8)) + 'px';
}

cardContent.addEventListener('pointerover', event => { if (event.pointerType !== 'touch') previewHandCard(event.target); });
cardContent.addEventListener('pointerout', event => { if (event.pointerType !== 'touch') previewHandCard(event.relatedTarget); });
cardContent.addEventListener('focusin', event => previewHandCard(event.target));
cardContent.addEventListener('focusout', event => previewHandCard(event.relatedTarget));
cardContent.addEventListener('scroll', () => previewHandCard(null), true);
window.addEventListener('scroll', () => previewHandCard(null), { passive: true });
window.addEventListener('resize', () => previewHandCard(null));
cardContent.addEventListener('click', event => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-card]');
  const card = button?.dataset.card;
  if (boardBusy() || !canPlayTurn() || !button || !card || button.getAttribute('aria-disabled') === 'true') return;
  const activate = selectedCardIndex !== button.dataset.handIndex;
  previewHandCard(null);
  clearSelection();
  if (activate) {
    cardSelected = card;
    selectedCardIndex = button.dataset.handIndex ?? null;
  }
  renderSelection();
  const firstTarget = targetOptions().keys().next().value;
  if (event.detail === 0) {
    if (firstTarget) setBoardFocus(firstTarget, true);
    else if (!playCard.hidden && !playCard.disabled) playCard.focus({ preventScroll: true });
  }
});

playCard.addEventListener('click', () => {
  if (boardBusy() || playCard.hidden || playCard.disabled) return;
  const choice = completeCardSelection();
  if (choice) {
    commit(choice);
    if (!boardBusy()) setBoardFocus(focusedSquare, true);
  }
});

cancelSelection.addEventListener('click', () => {
  if (boardBusy()) return;
  clearSelection();
  renderSelection();
  setBoardFocus(focusedSquare, true);
});

passTurn.addEventListener('click', () => {
  const pass = actions.find(action => action.type === 'pass');
  if (!passTurn.hidden && pass) commit(pass);
});

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || event.defaultPrevented || promotionDialog.open) return;
  if (cameraMotion) {
    cancelCameraDrag();
    returnCamera();
    return;
  }
  if (turnMotion || pendingDrop) return;
  clearSelection();
  renderSelection();
});

byId('new-game').addEventListener('click', () => {
  if (online) return;
  resetMatchPresentation();
  localMatchSeed = Math.random().toString(36);
  knightAppearances = new Map();
  state = startingState();
  assignPieceNames(personalNames, state.board, localMatchSeed);
  refreshActions();
  lastSquares = [];
  history.length = 0;
  setBoardFocus('e2');
  renderGame();
});

renderGame();
