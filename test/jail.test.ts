import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyAction, boardRotationCard, createPosition, expansionCard, jailCard, jailSquares, legalActions,
  lowerTileCard, pieceAt, rotateSquare, squareAt, topsyTurvyEffect,
} from '../src/engine.ts';
import type { GameState, Square } from '../src/engine.ts';

const kings = { a1: { color: 'white', kind: 'king' }, h8: { color: 'black', kind: 'king' } } as const;
const knight = { color: 'black', kind: 'knight' } as const;

function imprison(state: GameState, target: Square) {
  return applyAction(state, { type: 'playCard', card: jailCard, target });
}

function move(state: GameState, from: Square, to: Square) {
  return applyAction(state, { type: 'move', from, to });
}

function advance(state: GameState, ply: number) {
  while (state.ply < ply) {
    const actions = legalActions(state);
    const action = actions.find(action => action.type === 'rotateBoard' && action.direction === 1)
      ?? actions.find(action => action.type === 'move' && state.board.at(action.from)?.isKing && !state.board.at(action.to));
    assert.ok(action);
    state = applyAction(state, action);
  }
  return state;
}

test('Jail targets non-royal pieces and excludes kings and pieces with king status', () => {
  const state = createPosition({
    ...kings, b3: { color: 'white', kind: 'queen', isKing: true },
    c6: { color: 'black', kind: 'rook', isKing: true }, d4: knight,
  }, { hands: { white: [jailCard] } });
  assert.deepEqual(legalActions(state).filter(action => action.type === 'playCard'), [
    { type: 'playCard', card: jailCard, target: 'd4' },
  ]);
  for (const square of ['a1', 'h8', 'b3', 'c6'] as const) {
    assert.throws(() => imprison(state, square), /Illegal action/);
  }
});

test('Jail holds either color for six completed turns and preserves the piece and effects on return', () => {
  const state = createPosition({
    ...kings,
    e2: { id: 'marked', color: 'white', kind: 'pawn', effects: [{ kind: topsyTurvyEffect }] },
    d2: { color: 'white', kind: 'pawn' },
    b8: knight,
  }, { hands: { white: [jailCard, jailCard], black: [jailCard] } });
  assert.throws(() => imprison(state, 'e3'), /Illegal action/);
  const jailed = imprison(imprison(state, 'e2'), 'b8');
  assert.equal(pieceAt(jailed, jailSquares.white)?.id, 'marked');
  assert.equal(pieceAt(jailed, jailSquares.black)?.id, pieceAt(state, 'b8')?.id);
  assert.equal(jailed.graveyards.white.pawn, undefined);
  assert.throws(() => imprison(jailed, 'd2'), /Illegal action/);

  const waiting = advance(jailed, 6);
  assert.equal(pieceAt(waiting, jailSquares.white)?.isJailed, true);
  assert.equal(pieceAt(waiting, jailSquares.black)?.isJailed, true);
  const whiteReleased = advance(waiting, 7);
  assert.equal(pieceAt(whiteReleased, jailSquares.white), null);
  assert.equal(pieceAt(whiteReleased, 'e2')?.id, 'marked');
  assert.deepEqual(pieceAt(whiteReleased, 'e2')?.effects, pieceAt(state, 'e2')?.effects);
  assert.equal(whiteReleased.board.hasTakenTurn('marked'), false);
  const released = advance(whiteReleased, 8);
  assert.equal(pieceAt(released, 'b8')?.id, pieceAt(state, 'b8')?.id);
  const reused = imprison(released, 'b8');
  assert.equal(reused.board.tiles.length, 66);
  assert.equal(pieceAt(reused, jailSquares.white)?.isJailed, true);
});

test('a knight cannot escape jail or be captured even after Expansion connects its tile', () => {
  const state = createPosition({
    ...kings, b8: knight, h6: { color: 'white', kind: 'knight' },
  }, { hands: { white: [jailCard], black: [expansionCard] } });
  const jailed = imprison(state, 'b8');
  assert.throws(() => move(jailed, jailSquares.white, 'h6'), /Illegal action/);
  const connected = applyAction(jailed, { type: 'playCard', card: expansionCard, target: squareAt(8, 4) });
  assert.throws(() => move(connected, 'h6', jailSquares.white), /Illegal action/);
  assert.equal(pieceAt(advance(connected, 7), 'b8')?.id, pieceAt(state, 'b8')?.id);
});

test('a prisoner returns to the nearest available tile if its origin is occupied or removed', () => {
  const state = createPosition({
    ...kings, d4: knight, c4: { color: 'black', kind: 'rook' },
  }, { terrain: { d4: 'lowered' }, hands: { white: [jailCard], black: [lowerTileCard] } });
  const jailed = imprison(state, 'd4');
  const removed = applyAction(jailed, { type: 'playCard', card: lowerTileCard, target: 'd4', choices: ['a5'] });
  const occupied = move(jailed, 'c4', 'd4');
  for (const waiting of [removed, occupied]) {
    const released = advance(waiting, 7);
    assert.equal(pieceAt(released, 'd3')?.id, pieceAt(state, 'd4')?.id);
    assert.equal(pieceAt(released, 'd4'), waiting.board.at('d4'));
  }
});

test('the jail and the return tile follow board rotation', () => {
  const start = createPosition({ ...kings, b4: knight }, { hands: { white: [boardRotationCard], black: [jailCard] } });
  const rotated = applyAction(start, { type: 'playCard', card: boardRotationCard, endRotation: 1 });
  const jailed = imprison(rotated, rotateSquare('b4', 1));
  const destination = rotateSquare(jailSquares.black, 1);
  assert.equal(jailed.board.hasTile(jailSquares.black), false);
  assert.equal(pieceAt(jailed, destination)?.id, pieceAt(start, 'b4')?.id);
  const returned = advance(jailed, 8);
  assert.equal(returned.board.orientation, 0);
  assert.equal(pieceAt(returned, 'b4')?.id, pieceAt(start, 'b4')?.id);
  assert.equal(pieceAt(returned, jailSquares.black), null);
});
