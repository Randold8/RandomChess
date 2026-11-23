import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyAction, createPosition, gameStatus, holyHellCard, isInCheck, legalActions, pieceAt, standardRules,
} from '../src/engine.ts';
import type { GameState, Square } from '../src/engine.ts';

const kings = { a1: { color: 'white', kind: 'king' }, h8: { color: 'black', kind: 'king' } } as const;
const whitePawn = { color: 'white', kind: 'pawn' } as const;
const blackPawn = { color: 'black', kind: 'pawn' } as const;
const blackRook = { color: 'black', kind: 'rook' } as const;
const noRoll = () => assert.fail('This action does not trigger Holy Hell');

function cast(state: GameState) {
  return applyAction(state, { type: 'playCard', card: holyHellCard }, noRoll);
}

function move(state: GameState, from: Square, to: Square, random: () => number = noRoll) {
  return applyAction(state, { type: 'move', from, to }, random);
}

test('Holy Hell leaves the double-step legal and destroys the last king only on en passant', () => {
  const start = createPosition({ ...kings, e5: whitePawn, d7: blackPawn }, {
    hands: { white: [holyHellCard] },
  });
  const active = cast(start);
  assert.deepEqual(active.playerEffects, { white: [holyHellCard], black: [] });
  assert.deepEqual(start.playerEffects, { white: [], black: [] });
  assert.deepEqual(active.hands.white, []);
  assert.equal(active.turn, 'black');

  const offered = move(active, 'd7', 'd5');
  assert.equal(offered.enPassant, 'd6');
  assert.equal(isInCheck(offered, 'black'), false);
  assert.deepEqual(gameStatus(offered), { type: 'playing', inCheck: false });
  const capture = { type: 'move', from: 'e5', to: 'd6' } as const;
  assert.ok(legalActions(offered).some(action => action.type === 'move' && action.from === 'e5' && action.to === 'd6'));
  assert.equal(pieceAt(offered, 'h8'), pieceAt(start, 'h8'));
  assert.deepEqual(offered.effectRemovals, []);
  let rolls = 0;
  const won = applyAction(offered, capture, () => { rolls++; return 0.25; });
  assert.equal(rolls, 1);
  assert.deepEqual(won.effectRemovals, [{ effect: holyHellCard, square: 'h8', piece: pieceAt(start, 'h8') }]);
  assert.equal(pieceAt(won, 'd5'), null);
  assert.equal(pieceAt(won, 'h8'), null);
  assert.equal(pieceAt(won, 'd6'), pieceAt(start, 'e5'));
  assert.deepEqual(gameStatus(won), { type: 'checkmate', winner: 'white' });
});

test('each successful capture rolls for one remaining enemy king and updates castling', () => {
  const start = createPosition({
    a1: kings.a1, e8: kings.h8, g8: kings.h8, h8: blackRook,
    b5: whitePawn, e5: whitePawn, c7: blackPawn, d7: blackPawn,
  }, { hands: { white: [holyHellCard, holyHellCard] }, castling: { black: ['kingSide'] } });
  const offered = move(cast(start), 'd7', 'd5');
  assert.throws(() => cast(offered), /Illegal action/);
  const firstKing = move(offered, 'e5', 'd6', () => 0.1);
  assert.deepEqual(firstKing.board.kingSquares('black'), ['g8']);
  assert.deepEqual(firstKing.castling.black, []);

  const secondKing = move(offered, 'e5', 'd6', () => 0.9);
  assert.deepEqual(secondKing.board.kingSquares('black'), ['e8']);
  assert.deepEqual(secondKing.castling.black, ['kingSide']);
  assert.deepEqual(gameStatus(secondKing), { type: 'playing', inCheck: false });
  const later = move(secondKing, 'c7', 'c5');
  const won = move(later, 'b5', 'c6', () => 0.9);
  assert.deepEqual(gameStatus(won), { type: 'checkmate', winner: 'white' });
});

test('the effect belongs to the caster and also works for Black', () => {
  const pieces = { ...kings, e2: whitePawn, d4: blackPawn };
  const whiteCasted = cast(createPosition(pieces, { hands: { white: [holyHellCard] } }));
  const offeredToBlack = move(move(whiteCasted, 'h8', 'g8'), 'e2', 'e4');
  const ordinaryCapture = move(offeredToBlack, 'd4', 'e3');
  assert.equal(pieceAt(ordinaryCapture, 'a1'), pieceAt(whiteCasted, 'a1'));

  const blackCasted = cast(createPosition(pieces, {
    rules: standardRules.with({}), turn: 'black', hands: { black: [holyHellCard] },
  }));
  const activated = move(blackCasted, 'e2', 'e4');
  const won = move(activated, 'd4', 'e3', () => 0);
  assert.deepEqual(gameStatus(won), { type: 'checkmate', winner: 'black' });
});

test('Holy Hell requires a legal en passant capture', () => {
  const pinned = createPosition({
    e1: kings.a1, h8: kings.h8, e8: blackRook, e5: whitePawn, d7: blackPawn,
  }, { hands: { white: [holyHellCard] } });
  const offered = move(cast(pinned), 'd7', 'd5');
  assert.throws(() => move(offered, 'e5', 'd6'), /Illegal action/);
  assert.equal(pieceAt(offered, 'h8'), pieceAt(pinned, 'h8'));
});

test('a Topsy Turvy step onto the en passant square does not trigger Holy Hell', () => {
  const start = createPosition({ ...kings, e5: whitePawn, d7: blackPawn }, {
    hands: { white: [holyHellCard, 'topsyTurvy'] },
  });
  const quiet = move(cast(start), 'h8', 'h7');
  const marked = applyAction(quiet, { type: 'playCard', card: 'topsyTurvy', choices: ['e5'] }, noRoll);
  const offered = move(marked, 'd7', 'd5');
  const stepped = move(offered, 'e5', 'd6');
  assert.equal(pieceAt(stepped, 'd5'), pieceAt(start, 'd7'));
  assert.equal(pieceAt(stepped, 'h7'), pieceAt(start, 'h8'));
});
