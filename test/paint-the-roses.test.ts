import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyAction, boardRotationCard, createPosition, isInCheck, jailCard, legalActions, matriarchyCard,
  paintedRoseSquares, paintTheRosesCard, pieceAt, rotateSquare,
} from '../src/engine.ts';
import type { GameState, PieceKind, Square } from '../src/engine.ts';

const white = (kind: PieceKind) => ({ color: 'white' as const, kind });
const black = (kind: PieceKind) => ({ color: 'black' as const, kind });
const position = { a1: white('king'), d4: white('queen'), h7: black('king'), d8: black('rook') } as const;
const hands = { white: [paintTheRosesCard] };
const paint = (state: GameState, target: Square, ...tiles: Square[]) =>
  applyAction(state, { type: 'playCard', card: paintTheRosesCard, target, choices: tiles });
const move = (state: GameState, from: Square, to: Square) => applyAction(state, { type: 'move', from, to });
const marks = (state: GameState) => [...paintedRoseSquares(state.board)].sort();

test('select one or two neighboring tiles of a friendly queen, in either order', () => {
  const state = createPosition({ ...position, c4: black('pawn'), c1: white('rook'), a8: black('queen') }, { hands });
  for (const [target, ...tiles] of [['d4'], ['d4', 'd4'], ['d4', 'd6'], ['d4', 'c4', 'c4'],
    ['d4', 'd3', 'd5', 'c4'], ['a8', 'b8'], ['c1', 'b1']] as Square[][]) {
    assert.throws(() => paint(state, target, ...tiles), /Illegal action/);
  }
  const painted = paint(state, 'd4', 'd5', 'c4');
  assert.deepEqual(marks(painted), ['c4', 'd5']);
  assert.deepEqual(painted.hands.white, []);
  assert.equal(painted.turn, 'black');
  assert.equal(pieceAt(painted, 'c4'), pieceAt(state, 'c4'));
  assert.deepEqual(marks(paint(state, 'd4', 'c4', 'd5')), marks(painted));
  assert.deepEqual(marks(paint(state, 'd4', 'd5')), ['d5']);
});

test('paint prevents enemy landings while allowing passage, departure and capture of the queen', () => {
  const state = createPosition({ ...position, c5: black('pawn'), c4: black('bishop') }, { hands });
  const painted = paint(state, 'd4', 'd5', 'c4');
  assert.throws(() => move(painted, 'd8', 'd5'), /Illegal action/);
  assert.equal(pieceAt(move(painted, 'c5', 'd4'), 'd4')?.kind, 'pawn');
  assert.equal(pieceAt(move(painted, 'd8', 'd6'), 'd6')?.kind, 'rook');
  assert.equal(pieceAt(move(painted, 'c4', 'b5'), 'b5')?.kind, 'bishop');
  const captured = move(painted, 'd8', 'd4');
  assert.equal(pieceAt(captured, 'd4')?.kind, 'rook');
  assert.deepEqual(marks(captured), []);
});

test('paint persists through other turns and crowning, and clears when the queen moves', () => {
  const state = createPosition({ ...position, e2: white('pawn') },
    { hands: { white: [...hands.white, matriarchyCard] } });
  const painted = paint(state, 'd4', 'd3', 'd5');
  const reply = move(painted, 'h7', 'h6');
  const pawnTurn = move(reply, 'e2', 'e3');
  assert.deepEqual(marks(pawnTurn), ['d3', 'd5']);
  assert.throws(() => move(pawnTurn, 'd8', 'd5'), /Illegal action/);
  const moved = move(reply, 'd4', 'd5');
  assert.deepEqual(marks(moved), []);
  assert.equal(pieceAt(moved, 'd5')?.kind, 'queen');
  const transformed = applyAction(reply, { type: 'playCard', card: matriarchyCard, target: 'd4' });
  assert.deepEqual(marks(transformed), ['d3', 'd5']);
});

test('rotation carries the marks and a forced relocation clears them even if the queen comes back', () => {
  const state = createPosition(position, { hands: { ...hands, black: [boardRotationCard, jailCard] } });
  const painted = paint(state, 'd4', 'd3', 'd5');
  const rotated = applyAction(painted, { type: 'playCard', card: boardRotationCard, endRotation: 1 });
  assert.deepEqual(marks(rotated), ['d3', 'd5'].map(square => rotateSquare(square as Square, 1)).sort());
  const jailed = applyAction(painted, { type: 'playCard', card: jailCard, target: 'd4' });
  assert.deepEqual(marks(jailed), []);
  const queen = pieceAt(painted, 'd4')!;
  const diverted = painted.board.withChanges({ d4: null, h2: queen });
  assert.deepEqual([...paintedRoseSquares(diverted.withChanges({ h2: null, d4: queen }))], []);
});

test('paint prevents en passant landings and captures onto protected kings', () => {
  const state = createPosition({ ...position, d4: white('queen'), d5: white('king'), e5: black('pawn'), a1: white('king') },
    { hands });
  assert.equal(isInCheck(state, 'white'), true);
  const painted = paint(state, 'd4', 'd5');
  assert.equal(isInCheck(painted, 'white'), false);
  assert.throws(() => move(painted, 'd8', 'd5'), /Illegal action/);

  const doubleStepSetup = createPosition({
    a1: white('king'), d2: white('pawn'), e3: white('queen'), c4: black('pawn'), h8: black('king'),
  }, { hands });
  const doubled = move(move(paint(doubleStepSetup, 'e3', 'd3'), 'h8', 'h7'), 'd2', 'd4');
  assert.equal(doubled.enPassant, 'd3');
  assert.throws(() => move(doubled, 'c4', 'd3'), /Illegal action/);
});

test('a jumper may cross or land mid-chain on paint, but cannot end there', () => {
  const state = createPosition({
    a1: white('king'), e3: white('queen'), e5: white('pawn'), c3: white('pawn'),
    f6: black('jumper'), h8: black('king'),
  }, { hands });
  const painted = paint(state, 'e3', 'd4');
  assert.ok(legalActions(painted).some(action => action.type === 'jump' && action.path.join() === 'd4,b2'));

  const final = createPosition({
    a1: white('king'), c2: white('queen'), e5: white('pawn'), c3: white('pawn'),
    f6: black('jumper'), h8: black('king'),
  }, { hands });
  assert.equal(legalActions(paint(final, 'c2', 'b2')).some(action => action.type === 'jump'), false);
});
