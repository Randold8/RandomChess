import {
  applyAction, boardRotationCard, checkedKingSquares, expansionCard, gameStatus, holyHellCard, isSquare, jailCard, jailSquares, legalActions, lowerTileCard, matriarchyCard, pieceAt, raiseTileCard, rotateSquare, squareAt, squareCoordinates, topsyTurvyEffect,
} from '../src/engine.ts';
import type { Action, Board, Card, CardAction, Color, GameState, Piece, PieceView, Promotion, Square, TerrainChanges } from '../src/engine.ts';
import { connectBoardDrag, connectCameraDrag } from './board-drag.ts';
import { createBoardScene, tileScreenShift } from './board-scene.ts';
import type { BoardFrame, DisplayPiece, PieceTravel, TileHighlight, TileTarget } from './board-scene.ts';
import { gameTopsyMaterial, setPawnCoatStyle } from './topsy-material.ts';
import { newMatch, replayTurn } from '../src/multiplayer/game.ts';
import type { AcceptedPacket } from '../src/multiplayer/packets.ts';

const symbols: Readonly<Record<string, string | undefined>> = {
  king: '♚', queen: '♛', rook: '♜', bishop: '♝', knight: '♞', pawn: '♟︎',
  jumper: '⛂', crownedJumper: '⛃',
};
const pieceNames: Readonly<Record<string, string | undefined>> = {
  king: 'king', queen: 'queen', rook: 'rook', bishop: 'bishop', knight: 'knight', pawn: 'pawn',
  jumper: 'jumper', crownedJumper: 'crowned jumper',
};
type CardInfo = { name: string; targetHint?: string; description: string; symbol: string; targeting: 'single' | 'sequence' | 'batch' | 'confirm' };
const cardInfo: Readonly<Record<string, CardInfo | undefined>> = {
  onslaught: { name: 'Onslaught', description: 'Advance one friendly pawn or two adjacent friendly pawns one square.', symbol: '↑', targeting: 'batch' },
  polymorph: { name: 'Polymorph', description: 'Turn any bishop or rook into a knight.', symbol: '♞', targeting: 'single' },
  bizarreMutation: { name: 'Bizarre Mutation', description: 'Turn any pawn into a jumper.', symbol: '⛂', targeting: 'single' },
  draught: { name: 'Draught', description: 'Turn any rook, bishop, or knight into a jumper.', symbol: '⛀', targeting: 'single' },
  telekinesis: { name: 'Telekinesis', description: 'Move an enemy pawn one square orthogonally.', symbol: '✥', targeting: 'sequence' },
  topsyTurvy: { name: 'Topsy Turvy', targetHint: 'Choose one of your pawns.', description: 'Make one of your pawns move diagonally and capture straight ahead.', symbol: '↕', targeting: 'single' },
  [raiseTileCard]: { name: 'Raise Tile', targetHint: 'Choose a highlighted tile to raise.', description: 'Raise a tile by one level.', symbol: '△', targeting: 'single' },
  [lowerTileCard]: { name: 'Lower Tile', targetHint: 'Choose a highlighted tile to lower.', description: 'Lower a tile by one level.', symbol: '▽', targeting: 'single' },
  [holyHellCard]: { name: 'Holy Hell', targetHint: 'Play the card to activate Holy Hell for the rest of the game.', description: 'For the rest of the game, each en passant capture you make destroys a random enemy king.', symbol: '✦', targeting: 'confirm' },
  [jailCard]: { name: 'Jail', description: 'Send a piece to an isolated tile.', symbol: '▦', targeting: 'single' },
  [expansionCard]: { name: 'Expansion', targetHint: 'Choose a highlighted space to add a tile.', description: 'Add a playable tile along any open edge.', symbol: '+', targeting: 'single' },
  [matriarchyCard]: { name: 'Matriarchy', targetHint: 'Choose one of your queens to turn into a king.', description: 'Turn one of your queens into another king.', symbol: '♚', targeting: 'single' },
  [boardRotationCard]: { name: 'Three-Ring Circus', targetHint: 'Play the card to start the four-turn rotation.', description: 'Rotate the board 90° clockwise at the end of four turns.', symbol: '⟳', targeting: 'confirm' },
  jumper: { name: 'Jumper', description: 'Turn one of your pawns into a jumper.', symbol: '⛂', targeting: 'single' },
};

const moveLetters: Record<Promotion, string> = { queen: 'Q', rook: 'R', bishop: 'B', knight: 'N' };

function byId<Element extends HTMLElement = HTMLElement>(id: string): Element {
  const element = document.getElementById(id);
  if (!element) throw new Error('Missing element: ' + id);
  return element as Element;
}

const board = byId('board');
const boardLayout = byId<HTMLSelectElement>('board-layout');
const stage = byId('board-stage');
const canvas = byId<HTMLCanvasElement>('board-canvas');
const hint = byId('board-hint');
const playCard = byId<HTMLButtonElement>('play-card');
const cancelSelection = byId<HTMLButtonElement>('cancel-selection');
const flipBoard = byId<HTMLButtonElement>('flip-board');
const cardContent = byId('card-content');
const moveHistory = byId('move-history');
const historyScroll = byId('history-scroll');
const promotionDialog = byId<HTMLDialogElement>('promotion');
const promotionOptions = byId('promotion-options');

const terrainLayout: TerrainChanges = { c4: 'raised', f5: 'raised', d4: 'lowered', e5: 'lowered' };

function startingState() {
  const terrain = boardLayout.value === 'terrain' ? terrainLayout : undefined;
  return newMatch(terrain);
}

type OnlineControls = {
  color: Color | null;
  canSubmit(): boolean;
  submit(action: Action): void;
};
let online: OnlineControls | null = null;
let state = startingState();
let actions = legalActions(state);
let status = gameStatus(state);
let orientation: Color = 'white';
let turnMotion: 'fitting' | 'moving' | 'shattering' | 'sliding' | 'rotating' | null = null;
let finishTurnMotion: (() => void) | null = null;
let cancelFlatTravel: (() => void) | null = null;
let deferredTurn: (() => void) | null = null;
let cameraMotion: 'held' | 'returning' | null = null;
const boardBusy = () => turnMotion !== null || cameraMotion !== null;
const canPlayTurn = () => !online || (online.color === state.turn && online.canSubmit());
let selected: Square | null = null;
let focusedSquare: Square = 'e2';
let cardSelected: Card | null = null;
let cardSelection: Square[] = [];
let jumpPath: Square[] = [];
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
});
if (scene) {
  stage.classList.add('has-3d');
  canvas.hidden = false;
}

function displayName(color: Color): string {
  return color === 'white' ? 'White' : 'Black';
}

function pieceClass(piece: PieceView): string {
  const jumperClass = piece.kind === 'jumper' || piece.kind === 'crownedJumper' ? ' jumper' : '';
  return 'piece ' + piece.color + jumperClass;
}

function pieceSymbol(piece: PieceView): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = pieceClass(piece);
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
  board.style.setProperty('--columns', String(maxColumn - minColumn + 1));
  board.style.setProperty('--rows', String(maxRow - minRow + 1));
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
  if (!scene || focusUpdate) return;
  focusUpdate = requestAnimationFrame(() => {
    focusUpdate = 0;
    const active = document.activeElement;
    const visible = active?.matches('button[data-square]:focus-visible') && board.contains(active);
    scene?.focusSquare(visible ? (active as HTMLButtonElement).dataset.square as Square : null);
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
  selected = null;
  cardSelected = null;
  cardSelection = [];
  jumpPath = [];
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
  const choices = action.choices?.filter(isSquare) ?? [];
  return action.target ? [action.target, ...choices] : choices;
}

function cardTargeting(card: Card): CardInfo['targeting'] {
  return cardInfo[card]?.targeting ?? 'single';
}

function matchingCardActions(): CardAction[] {
  if (!cardSelected) return [];
  const batch = cardTargeting(cardSelected) === 'batch';
  return actions.filter((action): action is CardAction => {
    if (action.type !== 'playCard' || action.card !== cardSelected) return false;
    const targets = cardSquares(action);
    return cardSelection.every((square, index) => batch ? targets.includes(square) : targets[index] === square);
  });
}

function completeCardSelection(): CardAction | undefined {
  return matchingCardActions().find(action => cardSquares(action).length === cardSelection.length);
}

function cardInstruction(card: Card): string {
  switch (cardTargeting(card)) {
    case 'sequence':
      return cardSelection.length ? 'Choose the pawn’s highlighted destination.' : 'Choose an enemy pawn to move.';
    case 'batch':
      if (!cardSelection.length) return 'Choose a pawn to advance.';
      return targetOptions().size ? 'Choose an adjacent pawn or play the card.' : 'Play the card to advance your selection.';
    case 'confirm':
      return cardInfo[card]?.targetHint ?? 'Play the card to confirm.';
    case 'single': {
      if (card === jailCard) return 'Choose a piece to send to ' + squareLabel(jailSquares[state.turn]) + '.';
      const hint = cardInfo[card]?.targetHint ?? 'Choose a highlighted piece.';
      return card === expansionCard && scene ? hint + ' Scroll to zoom out if needed.' : hint;
    }
  }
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
    for (const action of matchingCardActions()) {
      const squares = cardSquares(action);
      if (batch) {
        for (const square of squares) {
          if (!cardSelection.includes(square)) add(square, action);
        }
      } else {
        const square = squares[cardSelection.length];
        if (square) add(square, action);
      }
    }
  } else if (selected) {
    for (const action of actions) {
      if (action.type === 'move' && action.from === selected && jumpPath.length === 0) add(action.to, action);
      if (action.type === 'jump') {
        const square = nextJumpStep(action, selected);
        if (square) add(square, action);
      }
    }
  }
  return targets;
}

function between(from: Square, to: Square): Square {
  const [file, rank] = squareCoordinates(from);
  const [targetFile, targetRank] = squareCoordinates(to);
  return squareAt((file + targetFile) / 2, (rank + targetRank) / 2);
}

function boardPreview(): Map<Square, Piece | null> {
  const changes = new Map<Square, Piece | null>();
  if (!selected || jumpPath.length === 0) return changes;
  const piece = pieceAt(state, selected);
  let from = selected;
  for (const landing of jumpPath) {
    changes.set(from, null);
    changes.set(between(from, landing), null);
    changes.set(landing, piece);
    from = landing;
  }
  return changes;
}

function displayPiece(piece: Piece, square: Square): DisplayPiece {
  const topsyTurvy = piece.kind === 'pawn' && piece.effects.some(effect => effect.kind === topsyTurvyEffect);
  return { square, kind: piece.kind, color: piece.color, topsyTurvy };
}

function sceneFrame(board: Board): BoardFrame {
  const pieces = Array.from(board.entries(), ([square, piece]) => displayPiece(piece, square));
  return { pieces, tiles: board.tiles, terrain: board.terrain, orientation: board.orientation, view: orientation };
}

function renderBoard() {
  const display: DisplayPiece[] = [];
  const tileTargets: TileTarget[] = [];
  const highlights = !boardBusy() ? new Map<Square, TileHighlight>() : undefined;
  const targets = targetOptions();
  const visible = cardSelected === expansionCard ? [...state.board.tiles, ...targets.keys()] : state.board.tiles;
  buildBoard(visible);
  const preview = boardPreview();
  const activeSquare = jumpPath.at(-1) ?? selected;
  const dragSources = new Set<Square>();
  if (!boardBusy() && canPlayTurn() && status.type === 'playing' && !cardSelected) {
    const landing = jumpPath.at(-1);
    if (landing) dragSources.add(landing);
    else {
      for (const action of actions) {
        if (action.type !== 'playCard') dragSources.add(action.from);
      }
    }
  }
  const checkedKings = new Set(status.type === 'playing' && status.inCheck ? checkedKingSquares(state) : []);
  for (const [square, button] of squares) {
    const piece = preview.has(square) ? preview.get(square) : pieceAt(state, square);
    const highlighted = targets.has(square);
    const isSelected = activeSquare === square || cardSelection.includes(square);
    const model = piece ? displayPiece(piece, square) : null;
    const [file, rank] = squareCoordinates(square);
    const ghost = !state.board.hasTile(square);
    const last = lastSquares.includes(square);
    const inCheck = checkedKings.has(square);
    if (highlights && !ghost && (isSelected || last || inCheck)) {
      highlights.set(square, { selected: isSelected, last, inCheck });
    }
    if (highlights && highlighted) {
      tileTargets.push(ghost ? { square, kind: 'preview' } :
        { square, kind: cardSelected ? 'card' : 'move', occupied: Boolean(piece) });
    }
    const terrain = state.board.terrainAt(square);
    button.dataset.terrain = terrain;
    button.style.setProperty('--tile-shift', tileScreenShift(terrain) + '%');
    button.classList.toggle('dark', (file + 7 - rank + state.board.orientation) % 2 !== 0);
    button.classList.toggle('tile-preview', ghost);
    button.classList.toggle('selected', isSelected);
    button.classList.toggle('target', highlighted);
    button.classList.toggle('occupied', Boolean(piece));
    button.classList.toggle('can-drag', dragSources.has(square));
    button.classList.toggle('card-target', Boolean(cardSelected && highlighted));
    button.classList.toggle('last', last);
    button.classList.toggle('in-check', inCheck);

    let label = squareLabel(square) + ', ' + (piece ? piece.color + ' ' + (pieceNames[piece.kind] ?? piece.kind) : ghost ? 'add tile' : 'empty');
    if (inCheck) label += ', in check';
    if (terrain !== 'normal') label += ', ' + terrain + ' tile';
    if (highlighted) label += cardSelected ? ', card target' : ', legal destination';
    if (model?.topsyTurvy) label += ', Topsy Turvy';
    if (isSelected) label += ', selected';
    button.setAttribute('aria-label', label);
    button.querySelector('.piece')?.remove();
    if (model) {
      const glyph = pieceSymbol(model);
      if (model.topsyTurvy) {
        glyph.classList.add('topsy-turvy');
        setPawnCoatStyle(glyph, model.color, gameTopsyMaterial);
      }
      button.prepend(glyph);
      display.push(model);
    }
  }
  scene?.show({
    pieces: display, targets: tileTargets, highlights, tiles: state.board.tiles, terrain: state.board.terrain,
    orientation: state.board.orientation, view: orientation,
  });
}

function instruction(): string {
  if (turnMotion === 'fitting') return 'Making room for the new tile.';
  if (turnMotion === 'moving') return 'Playing the move.';
  if (turnMotion === 'shattering') return 'Holy Hell is taking effect.';
  if (turnMotion === 'sliding') return 'The tile is changing height.';
  if (turnMotion === 'rotating') return 'The board is rotating 90° clockwise.';
  if (cameraMotion === 'held') return 'Release right-click to return to the board.';
  if (cameraMotion === 'returning') return 'The camera is returning.';
  if (status.type !== 'playing') return online ? 'This match is over.' : 'Start a new game to play again.';
  if (online && !online.color) return 'You’re spectating.';
  if (online && online.color !== state.turn) return 'Waiting for ' + displayName(state.turn) + ' to play.';
  if (!canPlayTurn()) return 'Waiting for the server.';
  if (cardSelected) return cardInstruction(cardSelected);
  if (jumpPath.length) return 'Choose the next landing square to finish the jump.';
  if (selected) return 'Choose a highlighted square.';
  const moveHint = actions.some(action => action.type === 'playCard')
    ? 'Click or drag a piece, or play a card.'
    : 'Click or drag a piece to move it.';
  return scene ? moveHint + ' Right-drag to look around. Scroll to zoom.' : moveHint;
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
    detail.textContent = 'Checkmate · No kings remaining';
    detail.hidden = false;
  } else if (status.type === 'stalemate' || status.type === 'draw') {
    title.textContent = 'Draw';
    detail.textContent = status.type === 'stalemate' ? 'Stalemate' : 'Both players lost their last king';
    detail.hidden = false;
  } else {
    title.textContent = displayName(state.turn) + ' to move';
    const notes: string[] = [];
    if (status.inCheck) notes.push('In check');
    const remaining = state.scheduledEffects.filter(effect => effect.kind === boardRotationCard).length;
    if (remaining) notes.push(remaining === 1 ? '1 rotation left' : remaining + ' rotations left');
    if (notes.length) {
      detail.textContent = notes.join(' · ');
      detail.hidden = false;
    }
  }
}

function renderHand() {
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

  const list = document.createElement('div');
  list.className = 'card-list';
  for (const card of new Set(hand)) {
    const info = cardInfo[card];
    const count = hand.filter(item => item === card).length;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'card';
    button.dataset.card = card;
    button.disabled = boardBusy() || !canPlayTurn() || !actions.some(action => action.type === 'playCard' && action.card === card);
    if (button.disabled && !boardBusy() && canPlayTurn()) button.title = 'Unavailable this turn';
    button.setAttribute('aria-pressed', String(card === cardSelected));

    const symbol = document.createElement('span');
    symbol.className = 'piece card-symbol';
    symbol.textContent = info?.symbol ?? '?';
    symbol.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.className = 'card-text';
    const name = document.createElement('strong');
    name.textContent = (info?.name ?? card) + (count > 1 ? ' ×' + count : '');
    text.append(name);
    if (info) {
      const description = document.createElement('span');
      description.textContent = info.description;
      text.append(description);
    }
    button.append(symbol, text);
    list.append(button);
  }

  const rule = document.createElement('p');
  rule.className = 'card-rule';
  rule.textContent = 'Playing a card uses your turn.';
  cardContent.replaceChildren(list, rule);
}

function renderSelection() {
  stage.classList.toggle('looking-around', cameraMotion === 'held');
  board.setAttribute('aria-busy', String(boardBusy()));
  flipBoard.disabled = boardBusy();
  if (!cancelFlatTravel) renderBoard();
  hint.textContent = instruction();
  cancelSelection.hidden = boardBusy() || !canPlayTurn() || (!cardSelected && jumpPath.length === 0);
  const mode = cardSelected ? cardTargeting(cardSelected) : null;
  playCard.hidden = boardBusy() || !canPlayTurn() || (mode !== 'batch' && mode !== 'confirm');
  playCard.disabled = playCard.hidden || !completeCardSelection();
  for (const button of cardContent.querySelectorAll<HTMLButtonElement>('button[data-card]')) {
    button.setAttribute('aria-pressed', String(button.dataset.card === cardSelected));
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
  renderHistory();
}

function describeAction(action: Action, next: GameState): string {
  if (action.type === 'playCard') {
    const name = cardInfo[action.card]?.name ?? action.card;
    if (action.card === jailCard && action.target) {
      return name + ' · ' + squareLabel(action.target) + ' → ' + squareLabel(jailSquares[state.turn]);
    }
    const squares = cardSquares(action);
    const separator = cardTargeting(action.card) === 'sequence' ? '–' : ', ';
    return squares.length ? name + ' · ' + squares.map(squareLabel).join(separator) : name;
  }
  if (action.type === 'jump') return [action.from, ...action.path].map(squareLabel).join('×');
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
  return squareLabel(action.from) + (capture ? '×' : '–') + squareLabel(action.to) + promotion;
}

function recordTurn(action: Action, next: GameState) {
  const previous = state.board;
  const description = describeAction(action, next);
  const turns = (next.board.orientation - previous.orientation + 4) % 4;
  const beforeRotation = next.board.rotated(-turns);
  const result = gameStatus(next);
  const shattered = next.effectRemovals.filter(event => event.effect === holyHellCard && event.piece.kind === 'king')
    .map(({ piece, square }) => ({ color: piece.color, kind: piece.kind, square: rotateSquare(square, -turns) }));
  if (action.type === 'playCard') {
    lastSquares = beforeRotation.tiles.filter(square => !previous.hasTile(square) || previous.at(square) !== beforeRotation.at(square)
      || previous.terrainAt(square) !== beforeRotation.terrainAt(square));
  } else if (action.type === 'jump') lastSquares = [action.from, ...action.path];
  else lastSquares = [action.from, action.to];
  lastSquares.push(...shattered.map(piece => piece.square));
  if (turns) {
    lastSquares = lastSquares.map(square => rotateSquare(square, turns));
    if (!next.board.hasTile(focusedSquare)) focusedSquare = rotateSquare(focusedSquare, turns);
  }
  state = next;
  status = result;
  const suffix = result.type === 'checkmate' ? '#' : result.type === 'playing' && result.inCheck ? '+' : '';
  history.push(description + suffix + (shattered.length ? ' · Holy Hell' : ''));
  return { previous, beforeRotation, turns, shattered };
}

function movementPaths(action: Action, before: Board, after: Board): PieceTravel[] {
  const travel: PieceTravel[] = [];
  for (const [from, piece] of before.entries()) {
    const destination = after.squareOf(piece.id);
    if (!destination || destination === from) continue;
    const jump = action.type === 'jump' && action.from === from;
    travel.push({ path: [from, ...(jump ? action.path : [destination])], leap: jump || piece.kind === 'knight' });
  }
  return travel;
}

function moveFlatPieces(travel: readonly PieceTravel[], done: () => void): boolean {
  const moving: { source: HTMLButtonElement; glyph: HTMLElement; animation: Animation }[] = [];
  for (const { path } of travel) {
    const source = squares.get(path[0]);
    const original = source?.querySelector<HTMLElement>('.piece');
    if (!source || !original?.animate) continue;
    const points = path.map(square => squares.get(square)?.getBoundingClientRect());
    if (!points.every(point => point !== undefined)) continue;
    const start = points[0];
    const x = start.left + start.width / 2;
    const y = start.top + start.height / 2;
    const glyph = original.cloneNode(true) as HTMLElement;
    const style = getComputedStyle(original);
    glyph.classList.add('floating-piece');
    glyph.style.fontSize = style.fontSize;
    glyph.style.left = x + 'px';
    glyph.style.top = y + 'px';
    source.classList.add('drag-source');
    document.body.append(glyph);
    const animation = glyph.animate(points.map(point => {
      const dx = point.left + point.width / 2 - x;
      const dy = point.top + point.height / 2 - y;
      return { transform: 'translate(-50%, -50%) translate(' + dx + 'px, ' + dy + 'px)', easing: 'ease-in-out' };
    }), { duration: 310 + (path.length - 2) * 170, fill: 'forwards' });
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

function presentTurn(action: Action, next: GameState, animateMovement = false, complete?: () => void) {
  const { previous, beforeRotation, turns, shattered } = recordTurn(action, next);
  actions = status.type === 'playing' ? legalActions(next) : [];
  clearSelection();
  const renderer = scene;
  const tilesAdded = next.board.tiles.length > previous.tiles.length;
  const startTerrain = previous.terrain;
  const terrainChanged = beforeRotation.tiles.some(square => startTerrain[square] !== beforeRotation.terrain[square]);
  const smooth = !prefersReducedMotion();
  const travel = animateMovement && smooth ? movementPaths(action, previous, beforeRotation) : [];
  const done = () => {
    const restoreFocus = turnMotion !== null && (!online || board.contains(document.activeElement));
    finishTurnMotion = null;
    turnMotion = null;
    renderGame();
    if (restoreFocus) setBoardFocus(focusedSquare, true);
    complete?.();
  };
  const hasMotion = turns || terrainChanged || shattered.length || travel.length;
  if (renderer && (tilesAdded || (smooth && hasMotion))) {
    const destination = sceneFrame(beforeRotation);
    const movingFrom = { ...sceneFrame(previous), tiles: beforeRotation.tiles };
    finishTurnMotion = done;
    const spin = () => {
      turnMotion = 'rotating';
      renderer.spin(destination, turns, done);
    };
    const animateBoard = () => {
      if (terrainChanged) {
        turnMotion = 'sliding';
        renderer.slide(destination, startTerrain, () => {
          if (turns) {
            spin();
            renderSelection();
          } else done();
        });
      } else if (turns) spin();
      else done();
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
    const animateSequence = () => {
      if (!travel.length) {
        animateTurn();
        return;
      }
      turnMotion = 'moving';
      renderer.movePieces(movingFrom, travel, () => {
        animateTurn();
        if (turnMotion) renderSelection();
      });
    };
    const fitted = tilesAdded && renderer.fitAddedTiles(travel.length ? movingFrom : destination, next.board.tiles, smooth, () => {
      animateSequence();
      if (turnMotion) renderSelection();
    });
    if (fitted) turnMotion = 'fitting';
    else if (smooth && hasMotion) animateSequence();
  } else if (travel.length && moveFlatPieces(travel, done)) {
    finishTurnMotion = done;
    turnMotion = 'moving';
  }
  if (turnMotion) renderGame();
  else done();
}

function commit(action: Action) {
  if (!canPlayTurn() || boardBusy()) return;
  if (online) {
    online.submit(action);
    clearSelection();
    renderGame();
  } else presentTurn(action, applyAction(state, action));
}

function resetMatchPresentation() {
  cancelCameraDrag();
  cancelFlatTravel?.();
  scene?.cancelAnimation();
  scene?.resetCamera();
  finishTurnMotion = null;
  deferredTurn = null;
  turnMotion = null;
  cameraMotion = null;
  if (promotionDialog.open) promotionDialog.close('cancel');
  clearSelection();
}

export function openOnlineMatch(controls: OnlineControls, turns: readonly AcceptedPacket[]) {
  resetMatchPresentation();
  online = controls;
  orientation = controls.color ?? 'white';
  state = newMatch();
  lastSquares = [];
  history.length = 0;
  for (const turn of turns) recordTurn(turn.action, replayTurn(state, turn));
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
  const next = replayTurn(state, turn);
  const show = () => presentTurn(turn.action, next, fromAnotherPlayer, done);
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
}

export function refreshOnlineControls() {
  renderHand();
  renderSelection();
}

function pickPromotion(choices: Action[]) {
  const buttons = choices.flatMap(action => {
    if (action.type !== 'move' || !action.promotion) return [];
    const button = document.createElement('button');
    button.className = 'button button-outline';
    button.value = action.promotion;
    button.append(pieceSymbol({ color: state.turn, kind: action.promotion }), pieceNames[action.promotion] ?? action.promotion);
    return [button];
  });
  promotionOptions.replaceChildren(...buttons);
  promotionDialog.returnValue = '';
  promotionDialog.addEventListener('close', () => {
    const choice = choices.find(action => action.type === 'move' && action.promotion === promotionDialog.returnValue);
    if (choice) commit(choice);
  }, { once: true });
  promotionDialog.showModal();
}

function selectCardSquare(card: Card, square: Square) {
  const targeting = cardTargeting(card);
  if (cardSelection.includes(square)) {
    cardSelection = cardSelection.filter(selected => selected !== square);
    renderSelection();
    return;
  }
  const action = targetOptions().get(square)?.[0];
  if (action?.type !== 'playCard') return;
  cardSelection.push(square);
  if (targeting !== 'batch' && cardSelection.length === cardSquares(action).length) commit(action);
  else renderSelection();
}

function selectSquare(square: Square) {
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
      jumpPath.push(square);
      if (first.path.length > jumpPath.length) renderSelection();
      else commit(first);
    } else if (choices.length > 1) {
      pickPromotion(choices);
    } else {
      commit(first);
    }
    return;
  }
  if (jumpPath.length) return;
  const canSelect = actions.some(action => action.type !== 'playCard' && action.from === square);
  selected = canSelect && selected !== square ? square : null;
  renderSelection();
}

function clickSquare(event: MouseEvent) {
  if (boardBusy()) return;
  const target = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-square]');
  if (!target) return;
  const square = target.dataset.square as Square;
  setBoardFocus(square);
  selectSquare(square);
}

const cancelDrag = connectBoardDrag(board, {
  begin(source) {
    if (!jumpPath.length) selected = source;
    setBoardFocus(source);
    renderSelection();
    return new Set(targetOptions().keys());
  },
  drop(destination) {
    setBoardFocus(destination, true);
    selectSquare(destination);
  },
  visual(source) {
    const renderer = scene;
    if (!renderer) return;
    return {
      move: (x, y, target) => renderer.drag(source, x, y, target),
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
    if (!scene || turnMotion || promotionDialog.open) return false;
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
});
board.addEventListener('pointerleave', () => scene?.hoverSquare(null));
board.addEventListener('pointerdown', queueBoardFocus);
board.addEventListener('focusin', queueBoardFocus);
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

cardContent.addEventListener('click', event => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-card]');
  const card = button?.dataset.card;
  if (boardBusy() || !canPlayTurn() || !card || button?.disabled) return;
  const next = cardSelected === card ? null : card;
  clearSelection();
  cardSelected = next;
  renderSelection();
  const firstTarget = targetOptions().keys().next().value;
  if (firstTarget) setBoardFocus(firstTarget, true);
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
  clearSelection();
  renderSelection();
  setBoardFocus(focusedSquare, true);
});

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || event.defaultPrevented || promotionDialog.open) return;
  if (cameraMotion) {
    cancelCameraDrag();
    returnCamera();
    return;
  }
  if (turnMotion) return;
  clearSelection();
  renderSelection();
});

flipBoard.addEventListener('click', () => {
  if (boardBusy()) return;
  cancelDrag();
  orientation = orientation === 'white' ? 'black' : 'white';
  renderSelection();
});

byId('new-game').addEventListener('click', () => {
  if (online) return;
  resetMatchPresentation();
  state = startingState();
  refreshActions();
  lastSquares = [];
  history.length = 0;
  setBoardFocus('e2');
  renderGame();
});

renderGame();
