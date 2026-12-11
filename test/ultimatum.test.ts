import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyAction, boardRotationCard, createPosition, gameStatus, jailCard, legalActions, pieceAt, raiseTileCard, rotateSquare,
  secretHandshakeCard, squareAt, ultimatumCard, ultimatumSquares,
} from '../src/engine.ts';
import type { GameState, PieceKind, Square } from '../src/engine.ts';

const white = (kind: PieceKind) => ({ color: 'white' as const, kind });
const black = (kind: PieceKind) => ({ color: 'black' as const, kind });
const position = {
  a1: white('king'), a2: white('pawn'), d4: white('queen'), d7: black('pawn'), d8: black('rook'), h7: black('king'),
} as const;
const move = (state: GameState, from: Square, to: Square) => applyAction(state, { type: 'move', from, to });
const aim = (state: GameState, target: Square = 'd4', direction: Square = 'd5') =>
  applyAction(state, { type: 'playCard', card: ultimatumCard, target, choices: [direction] });
const marks = (state: GameState) => [...ultimatumSquares(state.board, state.scheduledEffects)];

test('Ultimatum marks a full ray and moves the queen to the first enemy at the end of her side’s next turn', () => {
  const state = createPosition(position, { hands: { white: [ultimatumCard] } });
  const queen = pieceAt(state, 'd4');
  assert.throws(() => aim(state, 'd4', 'd7'), /Illegal action/);
  assert.throws(() => aim(state, 'a2', 'a3'), /Illegal action/);
  const queued = aim(state);
  assert.deepEqual(marks(queued), ['d5', 'd6', 'd7', 'd8']);
  assert.equal(queued.scheduledEffects[0].afterPly, 3);
  assert.equal(pieceAt(queued, 'd4'), queen);
  const reply = move(queued, 'h7', 'g8');
  assert.deepEqual(reply.effectMoves, []);
  assert.equal(pieceAt(reply, 'd4'), queen);
  assert.equal(pieceAt(reply, 'd7')?.kind, 'pawn');
  const resolved = move(reply, 'a2', 'a3');
  assert.equal(pieceAt(resolved, 'd7'), queen);
  assert.equal(pieceAt(resolved, 'd8')?.kind, 'rook');
  assert.equal(pieceAt(resolved, 'd4'), null);
  assert.deepEqual(resolved.effectRemovals, [{ effect: ultimatumCard, square: 'd7', piece: pieceAt(state, 'd7') }]);
  const [strike] = resolved.effectMoves;
  assert.deepEqual([strike.effect, strike.from, strike.to], [ultimatumCard, 'd4', 'd7']);
  assert.equal(strike.before.at('a3')?.kind, 'pawn');
  assert.equal(strike.before.at('d4'), queen);
  assert.equal(strike.before.at('d7'), pieceAt(state, 'd7'));
  assert.deepEqual(marks(resolved), []);
});

test('a friendly blocker must be cleared and raised terrain still blocks the strike', () => {
  const state = createPosition({ ...position, d5: white('knight') }, { hands: { white: [ultimatumCard] } });
  const ready = move(aim(state), 'h7', 'g8');
  assert.equal(pieceAt(move(ready, 'a2', 'a3'), 'd4')?.kind, 'queen');
  assert.equal(pieceAt(move(ready, 'd5', 'f6'), 'd7')?.kind, 'queen');

  const terrain = createPosition(position, { hands: { white: [ultimatumCard] }, terrain: { d5: 'raised' } });
  const blocked = move(move(aim(terrain), 'h7', 'g8'), 'a2', 'a3');
  assert.equal(pieceAt(blocked, 'd4')?.kind, 'queen');
  assert.equal(pieceAt(blocked, 'd7')?.kind, 'pawn');
  assert.deepEqual(marks(blocked), []);
});

test('relocating the queen cancels the strike and removing the nearest enemy exposes the next', () => {
  const state = createPosition(position, { hands: { white: [ultimatumCard], black: [jailCard] } });
  const queued = aim(state);
  const jailed = applyAction(queued, { type: 'playCard', card: jailCard, target: 'd4' });
  assert.deepEqual(marks(jailed), []);
  assert.equal(pieceAt(move(jailed, 'a2', 'a3'), 'd7')?.kind, 'pawn');
  const reply = move(queued, 'h7', 'g8');
  const abandoned = move(reply, 'd4', 'e4');
  assert.equal(pieceAt(abandoned, 'd7')?.kind, 'pawn');
  assert.deepEqual(abandoned.effectMoves, []);

  const nearest = createPosition({ ...position, d6: black('knight') }, { hands: { white: [ultimatumCard] } });
  const after = move(move(aim(nearest), 'd6', 'e8'), 'a2', 'a3');
  assert.equal(pieceAt(after, 'e8')?.kind, 'knight');
  assert.equal(pieceAt(after, 'd7')?.kind, 'queen');
});

test('the marked tiles rotate with Three-Ring Circus and the strike still lands on the marked tile', () => {
  const state = createPosition(position, { hands: { white: [ultimatumCard], black: [boardRotationCard] } });
  const rotated = applyAction(aim(state), { type: 'playCard', card: boardRotationCard, endRotation: 1 });
  assert.deepEqual(marks(rotated), (['d5', 'd6', 'd7', 'd8'] as const).map(square => rotateSquare(square, 1)));
  const resolved = move(rotated, 'a8', 'a7');
  const destination = rotateSquare('d7', 1);
  assert.equal(pieceAt(resolved, destination), pieceAt(state, 'd4'));
  assert.equal(resolved.effectRemovals[0].square, destination);
  assert.equal(resolved.effectMoves[0].to, rotateSquare('d7', 1));
  assert.equal(resolved.effectMoves[0].before.orientation, 1);
  assert.deepEqual(marks(resolved), []);
});

test('Ultimatum stops at a gap in the board and can capture the opposing last king', () => {
  const extended = createPosition({ a1: white('king'), h4: white('queen'), b8: black('king') }, {
    extraTiles: [squareAt(8, 3), squareAt(10, 3)], hands: { white: [ultimatumCard] },
  });
  assert.deepEqual(marks(aim(extended, 'h4', squareAt(8, 3))), [squareAt(8, 3)]);

  const state = createPosition({
    a1: white('king'), d4: white('queen'), d6: black('pawn'), d7: black('king'),
  }, {
    hands: { white: [ultimatumCard, 'telekinesis'], black: [secretHandshakeCard] },
  });
  const reply = applyAction(aim(state), { type: 'playCard', card: secretHandshakeCard });
  assert.equal(gameStatus(reply).type, 'playing');
  const won = applyAction(reply, { type: 'playCard', card: 'telekinesis', target: 'd6', choices: ['e6'] });
  assert.deepEqual(gameStatus(won), { type: 'checkmate', winner: 'white' });
  assert.deepEqual(legalActions(won), []);
});

test('ordinary moves cannot place or leave the last king in a reachable Ultimatum line', () => {
  const behindSingleBlocker = createPosition({
    a1: white('king'), d4: white('queen'), d5: white('knight'), e7: black('king'), h7: black('pawn'),
  }, { hands: { white: [ultimatumCard], black: [] } });
  const queued = aim(behindSingleBlocker);
  assert.throws(() => move(queued, 'e7', 'd7'), /Illegal action/);
  assert.throws(() => move(queued, 'e7', 'd8'), /Illegal action/);
  assert.equal(pieceAt(move(queued, 'e7', 'f7'), 'f7')?.kind, 'king');

  const alreadyInLine = createPosition({
    a1: white('king'), d4: white('queen'), d5: white('knight'), d7: black('king'), h7: black('pawn'),
  }, { hands: { white: [ultimatumCard] } });
  const threatened = aim(alreadyInLine);
  assert.throws(() => move(threatened, 'h7', 'h6'), /Illegal action/);
  assert.equal(pieceAt(move(threatened, 'd7', 'e8'), 'e8')?.kind, 'king');

  const twoBlockers = createPosition({
    a1: white('king'), d4: white('queen'), d5: white('knight'), d6: white('bishop'), e7: black('king'),
  }, { hands: { white: [ultimatumCard] } });
  assert.equal(pieceAt(move(aim(twoBlockers), 'e7', 'd7'), 'd7')?.kind, 'king');

  const trapped = {
    a1: white('king'), d4: white('queen'), d5: white('knight'),
    d8: black('king'), c8: black('pawn'), e8: black('pawn'), c7: black('pawn'), e7: black('pawn'),
    c6: white('pawn'), e6: white('pawn'),
  } as const;
  const mated = aim(createPosition(trapped, { hands: { white: [ultimatumCard], black: [secretHandshakeCard] } }));
  assert.deepEqual(gameStatus(mated), { type: 'checkmate', winner: 'white' });

  const rescuedByTerrain = aim(createPosition(trapped, { hands: { white: [ultimatumCard], black: [raiseTileCard] } }));
  assert.deepEqual(gameStatus(rescuedByTerrain), { type: 'playing', inCheck: false });
  const blocked = applyAction(rescuedByTerrain, { type: 'playCard', card: raiseTileCard, target: 'd6' });
  assert.equal(gameStatus(blocked).type, 'playing');
});
