import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyAction, boardRotationCard, createGame, createPosition, isInCheck, legalActions, pieceAt, rotateSquare,
} from '../src/engine.ts';
import type { GameState, Square } from '../src/engine.ts';

const kings = { a1: { color: 'white', kind: 'king' }, h8: { color: 'black', kind: 'king' } } as const;
const whitePawn = { color: 'white', kind: 'pawn' } as const;
const blackPawn = { color: 'black', kind: 'pawn' } as const;
const rotation = { type: 'playCard', card: boardRotationCard } as const;
const hand = { white: [boardRotationCard] };

function move(state: GameState, from: Square, to: Square) {
  return applyAction(state, { type: 'move', from, to });
}

test('one card applies four clockwise rotations with the first on its own turn', () => {
  const initial = createGame({ ...hand, black: [boardRotationCard] });
  const anchor = pieceAt(initial, 'a2');
  assert.ok(anchor);
  assert.equal(rotateSquare('a1', 1), 'a8');
  assert.equal(rotateSquare('a8', 1), 'h8');
  let state = applyAction(initial, rotation);
  for (let turns = 1; turns <= 4; turns++) {
    assert.equal(state.board.orientation, turns % 4);
    assert.equal(state.scheduledEffects.length, 4 - turns);
    assert.equal(state.board.squareOf(anchor.id), rotateSquare('a2', turns));
    assert.equal(state.board.hasMoved(anchor.id), false);
    assert.equal(state.board.at(rotateSquare('a2', turns)), anchor);
    if (turns === 4) break;
    assert.equal(legalActions(state).some(action => action.type === 'playCard' && action.card === boardRotationCard), false);
    const action = legalActions(state).find(action => action.type === 'move'
      && action.from !== state.board.squareOf(anchor.id) && action.to !== state.board.squareOf(anchor.id));
    assert.ok(action);
    state = applyAction(state, action);
  }
  assert.equal(state.ply, 4);
  assert.deepEqual(state.hands.white, []);
  assert.equal(state.castling.white.includes('kingSide'), true);
  assert.equal(initial.board.orientation, 0);
  assert.equal(initial.board.at('a2'), anchor);
});

test('a rotated pawn moves along the fixed viewer axis and can lose en passant in the spin', () => {
  const initial = createPosition({ ...kings, b5: blackPawn }, { hands: hand });
  const state = applyAction(initial, rotation);
  assert.equal(pieceAt(state, 'e7'), pieceAt(initial, 'b5'));
  assert.throws(() => move(state, 'e7', 'd7'), /Illegal action/);
  const advanced = move(state, 'e7', 'e5');
  assert.equal(advanced.board.orientation, 2);
  assert.equal(pieceAt(advanced, rotateSquare('e5', 1)), pieceAt(initial, 'b5'));
  assert.equal(advanced.enPassant, null);
});

test('a rotated jumper captures diagonally relative to the fixed player axes', () => {
  const jumper = { color: 'black', kind: 'jumper' } as const;
  const initial = createPosition({ ...kings, d4: jumper, e5: whitePawn }, { hands: hand });
  const state = applyAction(initial, rotation);
  assert.ok(legalActions(state).some(action => action.type === 'jump' && action.from === 'd5' && action.path[0] === 'f3'));
  const result = applyAction(state, { type: 'jump', from: 'd5', path: ['f3'] });
  assert.equal(pieceAt(result, rotateSquare('f3', 1)), pieceAt(initial, 'd4'));
  assert.equal(result.board.squareOf(pieceAt(initial, 'e5')!.id), undefined);
});

test('the resulting orientation can expose a king or move it out of check', () => {
  const pieces = { d4: kings.a1, h8: kings.h8 };
  const unsafe = createPosition({ ...pieces, c3: blackPawn }, { hands: hand });
  assert.equal(isInCheck(unsafe), false);
  assert.equal(isInCheck(applyAction(unsafe, rotation), 'white'), true);
  assert.equal(unsafe.board.orientation, 0);
  assert.deepEqual(unsafe.hands.white, [boardRotationCard]);

  const safe = createPosition({ ...pieces, e5: blackPawn, e2: whitePawn }, { hands: hand });
  assert.equal(isInCheck(safe), true);
  const result = applyAction(safe, rotation);
  assert.equal(isInCheck(result, 'white'), false);
});

test('rotation preserves castling rights, but castling uses the original facing', () => {
  const initial = createPosition({
    e1: kings.a1, e8: kings.h8, h1: { color: 'white', kind: 'rook' }, b2: whitePawn,
  }, { castling: { white: ['kingSide'] }, hands: hand });
  const rotated = applyAction(initial, rotation);
  const reply = legalActions(rotated).find(action => action.type === 'move');
  assert.ok(reply);
  const whiteTurn = applyAction(rotated, reply);
  assert.deepEqual(whiteTurn.castling.white, ['kingSide']);
  const king = whiteTurn.board.kingSquare('white');
  assert.ok(king);
  assert.equal(legalActions(whiteTurn).some(action => action.type === 'move'
    && action.from === king && Math.abs(action.from.charCodeAt(0) - action.to.charCodeAt(0)) === 2), false);
  const rook = initial.board.at('h1');
  assert.ok(rook);
  const from = whiteTurn.board.squareOf(rook.id);
  const rookMove = legalActions(whiteTurn).find(action => action.type === 'move' && action.from === from);
  assert.ok(rookMove);
  assert.deepEqual(applyAction(whiteTurn, rookMove).castling.white, []);
});
