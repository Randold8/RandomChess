import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyAction, checkedKingSquares, createPosition, gameStatus, gutsAndGloryCard, holyHellCard,
  isInCheck, legalActions, pieceAt, princeAndPauperCard, rotateSquare, secretHandshakeCard,
  topsyTurvyEffect, vowOfAbsolutionCard,
} from '../src/engine.ts';
import type { GameState, PieceKind, Square } from '../src/engine.ts';

const white = (kind: PieceKind) => ({ color: 'white' as const, kind });
const black = (kind: PieceKind) => ({ color: 'black' as const, kind });
const move = (state: GameState, from: Square, to: Square) => applyAction(state, { type: 'move', from, to });
const card = (state: GameState, id: string, target?: Square, choices?: readonly Square[]) =>
  applyAction(state, { type: 'playCard', card: id, target, choices });

test('Prince and Pauper exchanges the types of a friendly pawn and an existing king atomically', () => {
  const state = createPosition({
    e1: white('king'), e2: { ...white('pawn'), effects: [{ kind: topsyTurvyEffect }] },
    a2: { ...white('rook'), isKing: true }, h8: black('king'), d7: black('pawn'),
  }, { hands: { white: [princeAndPauperCard] } });
  const pawn = pieceAt(state, 'e2')!;
  const king = pieceAt(state, 'a2')!;
  assert.throws(() => card(state, princeAndPauperCard, 'e2', ['e2']), /Illegal action/);
  assert.throws(() => card(state, princeAndPauperCard, 'e2', ['h8']), /Illegal action/);
  assert.throws(() => card(state, princeAndPauperCard, 'd7', ['e1']), /Illegal action/);

  const next = card(state, princeAndPauperCard, 'e2', ['a2']);
  const prince = pieceAt(next, 'e2')!;
  const pauper = pieceAt(next, 'a2')!;
  assert.equal(prince.id, pawn.id);
  assert.deepEqual(prince.effects, pawn.effects);
  assert.equal(prince.kind, 'king');
  assert.equal(pauper.id, king.id);
  assert.equal(pauper.kind, 'pawn');
  assert.equal(pauper.isKing, false);
  assert.deepEqual(next.board.kingSquares('white'), ['e1', 'e2']);
  assert.equal(next.turn, 'black');
  assert.deepEqual(next.hands.white, []);
  const single = createPosition({ e1: white('king'), e2: white('pawn'), h8: black('king') }, {
    hands: { white: [princeAndPauperCard] },
  });
  assert.deepEqual(card(single, princeAndPauperCard, 'e2', ['e1']).board.kingSquares('white'), ['e2']);
});

test('Secret Handshake survives en passant and is spent by the next legal castle', () => {
  let state = createPosition({
    e1: white('king'), h1: white('rook'), e5: white('pawn'), a8: black('king'), d7: black('pawn'),
  }, { castling: { white: ['kingSide'] }, hands: { white: [secretHandshakeCard, secretHandshakeCard] } });
  const rook = pieceAt(state, 'h1')!;
  state = card(state, secretHandshakeCard);
  state = move(move(state, 'd7', 'd5'), 'e5', 'd6');
  assert.deepEqual(state.playerEffects.white, [secretHandshakeCard]);
  assert.equal(state.board.hasCaptured(pieceAt(state, 'd6')!.id), true);
  state = move(state, 'a8', 'a7');
  assert.throws(() => card(state, secretHandshakeCard), /Illegal action/);
  assert.ok(legalActions(state).some(action => action.type === 'move' && action.from === 'e1' && action.to === 'g1'));
  assert.deepEqual(state.playerEffects.white, [secretHandshakeCard]);
  state = move(state, 'e1', 'g1');
  const secondKing = pieceAt(state, 'f1')!;
  assert.equal(secondKing.id, rook.id);
  assert.equal(secondKing.kind, 'rook');
  assert.equal(secondKing.isKing, true);
  assert.deepEqual(state.board.kingSquares('white'), ['f1', 'g1']);
  assert.deepEqual(state.playerEffects.white, []);
  const ready = move(state, 'a7', 'a6');
  assert.equal(pieceAt(move(ready, 'f1', 'f4'), 'f4'), secondKing);
});

test('Guts and Glory requires capture history and preserves rook moves through rotation', () => {
  let state = createPosition({
    h1: white('king'), a2: white('rook'), a4: black('pawn'), h8: black('king'),
  }, { hands: { white: [gutsAndGloryCard] } });
  const rook = pieceAt(state, 'a2')!;
  assert.throws(() => card(state, gutsAndGloryCard, 'a2'), /Illegal action/);
  state = move(move(state, 'a2', 'a4'), 'h8', 'g8');
  assert.equal(state.board.hasCaptured(rook.id), true);
  state = { ...state, board: state.board.rotated(1) };
  const square = rotateSquare('a4', 1);
  state = card(state, gutsAndGloryCard, square);
  const promoted = pieceAt(state, square)!;
  assert.equal(promoted.id, rook.id);
  assert.equal(promoted.kind, 'rook');
  assert.equal(promoted.isKing, true);
  assert.ok(state.board.kingSquares('white').includes(square));
  state = { ...state, turn: 'white' };
  const after = move(state, square, rotateSquare('a7', 1));
  assert.ok(pieceAt(after, rotateSquare('a7', 1))?.isKing);
});

test('a king bishop can move diagonally but neither captures nor gives check, including after a transformation', () => {
  let state = createPosition({ h1: white('king'), c3: white('bishop'), b2: black('pawn'), h8: black('king') }, {
    hands: { white: [vowOfAbsolutionCard, 'polymorph'] },
  });
  assert.ok(isInCheck(state, 'black'));
  state = card(state, vowOfAbsolutionCard, 'c3');
  assert.equal(pieceAt(state, 'c3')?.kind, 'bishop');
  assert.equal(isInCheck(state, 'black'), false);
  assert.deepEqual(state.board.kingSquares('white'), ['h1', 'c3']);
  state = move(state, 'h8', 'g8');
  assert.throws(() => move(state, 'c3', 'b2'), /Illegal action/);
  assert.ok(pieceAt(move(state, 'c3', 'd4'), 'd4')?.isKing);
  state = card(state, 'polymorph', 'c3');
  assert.equal(pieceAt(state, 'c3')?.kind, 'knight');
  assert.ok(state.board.kingSquares('white').includes('c3'));
});

test('a rook with king status can be checked and its capture can end the game', () => {
  const state = createPosition({
    a1: white('king'), h7: white('rook'), h8: { ...black('rook'), isKing: true },
  });
  assert.deepEqual(checkedKingSquares(state, 'black'), ['h8']);
  assert.deepEqual(gameStatus(move(state, 'h7', 'h8')), { type: 'checkmate', winner: 'white' });
});

test('Holy Hell can destroy a non-king model with king status', () => {
  const state = createPosition({
    b1: white('king'), e5: white('pawn'), d7: black('pawn'), h8: { ...black('bishop'), isKing: true },
  }, { hands: { white: [holyHellCard] } });
  const ready = move(card(state, holyHellCard), 'd7', 'd5');
  const finish = applyAction(ready, { type: 'move', from: 'e5', to: 'd6' }, () => 0);
  assert.equal(finish.effectRemovals[0]?.piece.kind, 'bishop');
  assert.equal(finish.effectRemovals[0]?.piece.isKing, true);
  assert.deepEqual(gameStatus(finish), { type: 'checkmate', winner: 'white' });
});
