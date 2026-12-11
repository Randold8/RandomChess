import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyAction, boardRotationCard, createGame, createPosition, isInCheck, legalActions, pieceAt, rotateSquare,
} from '../src/engine.ts';
import type { GameState, Square } from '../src/engine.ts';

const kings = { a1: { color: 'white', kind: 'king' }, h8: { color: 'black', kind: 'king' } } as const;
const whitePawn = { color: 'white', kind: 'pawn' } as const;
const blackPawn = { color: 'black', kind: 'pawn' } as const;
const rotation = { type: 'playCard', card: boardRotationCard, endRotation: 1 } as const;
const hand = { white: [boardRotationCard] };

function move(state: GameState, from: Square, to: Square) {
  return applyAction(state, { type: 'move', from, to });
}

test('only the caster rotates at turn boundaries and the board resets after six completed turns', () => {
  const initial = createGame({ ...hand, black: [boardRotationCard] });
  const anchor = pieceAt(initial, 'a2')!;
  let state = applyAction(initial, { ...rotation, endRotation: -1 });
  assert.equal(state.board.orientation, 3);
  assert.equal(state.scheduledEffects[0].afterPly, 6);
  assert.throws(() => applyAction(state, { type: 'rotateBoard', direction: 1 }), /Illegal action/);

  for (let ply = 1; ply < 6; ply++) {
    if (state.turn === 'white') {
      assert.deepEqual(legalActions(state), [
        { type: 'rotateBoard', direction: -1 }, { type: 'rotateBoard', direction: 1 },
      ]);
      const sequence = state.sequence;
      state = applyAction(state, { type: 'rotateBoard', direction: 1 });
      assert.equal(state.sequence, sequence + 1);
      assert.equal(state.ply, ply);
      assert.equal(state.turn, 'white');
      assert.throws(() => applyAction(state, { type: 'rotateBoard', direction: 1 }), /Illegal action/);
    }
    const from = state.board.squareOf(anchor.id);
    const options = legalActions(state);
    assert.ok(!options.some(action => action.type === 'playCard' && action.card === boardRotationCard));
    const action = options.find(action => action.type === 'move' && action.from !== from && action.to !== from
      && (state.turn === 'black' || action.endRotation === 1));
    assert.ok(action?.type === 'move');
    if (state.turn === 'white') assert.throws(() => applyAction(state, { ...action, endRotation: undefined }), /Illegal action/);
    state = applyAction(state, action);
    assert.equal(state.board.squareOf(anchor.id), rotateSquare('a2', state.board.orientation));
    assert.equal(state.board.hasMoved(anchor.id), false);
  }
  assert.equal(state.ply, 6);
  assert.equal(state.sequence, 8);
  assert.equal(state.board.orientation, 0);
  assert.deepEqual(state.scheduledEffects, []);
  assert.equal(legalActions(state).some(action => action.type === 'rotateBoard'), false);
  assert.equal(pieceAt(state, 'a2'), anchor);
});

test('a rotated pawn moves along the fixed viewer axis and en passant clears on rotation', () => {
  const initial = createPosition({ ...kings, b5: blackPawn }, { hands: hand });
  const state = applyAction(initial, rotation);
  assert.equal(pieceAt(state, 'e7'), pieceAt(initial, 'b5'));
  assert.throws(() => move(state, 'e7', 'd7'), /Illegal action/);
  const advanced = move(state, 'e7', 'e5');
  assert.equal(advanced.enPassant, 'e6');
  const swung = applyAction(advanced, { type: 'rotateBoard', direction: 1 });
  assert.equal(swung.board.orientation, 2);
  assert.equal(pieceAt(swung, rotateSquare('e5', 1)), pieceAt(initial, 'b5'));
  assert.equal(swung.enPassant, null);
});

test('a rotated jumper captures diagonally relative to the fixed player axes', () => {
  const jumper = { color: 'black', kind: 'jumper' } as const;
  const initial = createPosition({ ...kings, d4: jumper, e5: whitePawn }, { hands: hand });
  const state = applyAction(initial, rotation);
  const result = applyAction(state, { type: 'jump', from: 'd5', path: ['f3'] });
  assert.equal(pieceAt(result, 'f3'), pieceAt(initial, 'd4'));
  assert.equal(result.board.squareOf(pieceAt(initial, 'e5')!.id), undefined);
});

test('the resulting orientation can expose a king or move it out of check', () => {
  const pieces = { d4: kings.a1, h8: kings.h8 };
  const unsafe = createPosition({ ...pieces, c3: blackPawn }, { hands: hand });
  assert.equal(isInCheck(unsafe), false);
  assert.equal(isInCheck(applyAction(unsafe, rotation), 'white'), true);

  const safe = createPosition({ ...pieces, e5: blackPawn, e2: whitePawn }, { hands: hand });
  assert.equal(isInCheck(safe), true);
  assert.equal(isInCheck(applyAction(safe, rotation), 'white'), false);
});

test('rotation preserves castling rights, but castling uses the original facing', () => {
  const initial = createPosition({
    e1: kings.a1, e8: kings.h8, h1: { color: 'white', kind: 'rook' }, b2: whitePawn,
  }, { castling: { white: ['kingSide'] }, hands: hand });
  const rotated = applyAction(initial, rotation);
  const reply = legalActions(rotated).find(action => action.type === 'move')!;
  const whiteTurn = applyAction(applyAction(rotated, reply), { type: 'rotateBoard', direction: 1 });
  assert.deepEqual(whiteTurn.castling.white, ['kingSide']);
  const king = whiteTurn.board.kingSquare('white');
  assert.ok(king);
  assert.equal(legalActions(whiteTurn).some(action => action.type === 'move'
    && action.from === king && Math.abs(action.from.charCodeAt(0) - action.to.charCodeAt(0)) === 2), false);
  const from = whiteTurn.board.squareOf(initial.board.at('h1')!.id);
  const rookMove = legalActions(whiteTurn).find(action => action.type === 'move' && action.from === from);
  assert.ok(rookMove);
  assert.deepEqual(applyAction(whiteTurn, rookMove).castling.white, []);
});
