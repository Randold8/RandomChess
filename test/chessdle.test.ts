import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction, boardRotationCard, chessdleCard, createGame, gameStatus, legalActions, pieceAt, rotateSquare } from '../src/engine.ts';
import {
  ChessdleRound, chessdleAttempts, chessdleRevealMs, chessdleTimeMs, isChessdlePattern, scoreChessdle,
} from '../src/rules/chessdle.ts';
import type { ChessdleView } from '../src/rules/chessdle.ts';

const answer = ['pawn', 'queen', 'pawn', 'rook', 'king'] as const;
const guess = ['queen', 'pawn', 'pawn', 'pawn', 'king'] as const;

test('Chessdle scores exact matches first and consumes duplicate symbols only once', () => {
  assert.deepEqual(scoreChessdle(answer, guess), ['present', 'present', 'correct', 'absent', 'correct']);
  assert.equal(isChessdlePattern(Array(5)), false);
  assert.equal(isChessdlePattern(['pawn']), false);
  assert.equal(isChessdlePattern(['pawn', 'queen', 'jumper', 'rook', 'king']), false);
});

test('Chessdle starts its two-minute timer on Start and reveals the answer before timing out', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 0 });
  const updates: ChessdleView[] = [];
  const results: boolean[] = [];
  const round = new ChessdleRound(answer, () => updates.push(round.view()), won => results.push(won));
  t.mock.timers.tick(chessdleTimeMs);
  assert.deepEqual(round.view(), { phase: 'ready', rows: [] });
  assert.equal(round.guess(answer, 0), false);
  assert.equal(round.start(), true);
  assert.equal(round.start(), false);
  assert.deepEqual(round.view(), { phase: 'guessing', rows: [], remainingMs: chessdleTimeMs });
  t.mock.timers.tick(chessdleTimeMs - 1);
  assert.deepEqual(round.view(), { phase: 'guessing', rows: [], remainingMs: 1 });
  t.mock.timers.tick(1);
  assert.deepEqual(updates.at(-1), { phase: 'revealed', rows: [], outcome: 'timeout', answer });
  assert.deepEqual(results, []);
  assert.equal(round.guess(answer, 0), false);
  t.mock.timers.tick(chessdleRevealMs);
  assert.deepEqual(results, [false]);
  assert.equal(round.continue(), false);
});

test('Chessdle allows a solve on the fifth guess and keeps the round private until the reveal', () => {
  const results: boolean[] = [];
  const round = new ChessdleRound(answer, () => {}, won => results.push(won));
  try {
    assert.equal(round.start(), true);
    for (let index = 0; index < chessdleAttempts - 1; index++) {
      assert.equal(round.guess(guess, index), true);
      assert.equal(round.guess(guess, index), false);
      assert.equal('answer' in round.view(), false);
    }
    assert.equal(round.guess(answer, chessdleAttempts - 1), true);
    const view = round.view();
    assert.equal(view.phase, 'revealed');
    if (view.phase !== 'revealed') assert.fail('Missing result');
    assert.equal(view.outcome, 'solved');
    assert.deepEqual(view.answer, answer);
    assert.deepEqual(results, []);
    assert.equal(round.continue(), true);
    assert.deepEqual(results, [true]);
  } finally {
    round.close();
  }
});

test('a Chessdle forfeit before Start reveals the pattern and resolves as a loss', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const results: boolean[] = [];
  const round = new ChessdleRound(answer, () => {}, won => results.push(won));
  assert.equal(round.forfeit(), true);
  assert.deepEqual(round.view(), { phase: 'revealed', rows: [], outcome: 'forfeit', answer });
  assert.deepEqual(results, []);
  assert.equal(round.start(), false);
  assert.equal(round.guess(answer, 0), false);
  assert.equal(round.forfeit(), false);
  t.mock.timers.tick(chessdleRevealMs);
  assert.deepEqual(results, [false]);
});

test('Chessdle pauses a turn and follows the threatened piece through board rotation', () => {
  const start = createGame({ white: [boardRotationCard, chessdleCard] });
  const first = applyAction(start, { type: 'playCard', card: boardRotationCard, endRotation: 1 });
  const reply = applyAction(first, { type: 'move', from: 'h7', to: 'f6' });
  const spun = applyAction(reply, { type: 'rotateBoard', direction: -1 });
  const target = 'e7';
  const card = { type: 'playCard', card: chessdleCard, target, endRotation: 1 } as const;
  assert.throws(() => applyAction(spun, { ...card, target: 'e2' }), /Illegal action/);
  const challenged = applyAction(spun, card);
  const current = rotateSquare(target, 1);
  assert.equal(challenged.chessdle?.targetId, pieceAt(start, 'e7')?.id);
  assert.equal(challenged.turn, 'black');
  assert.deepEqual(legalActions(challenged), []);
  assert.throws(() => applyAction(challenged, { type: 'pass' }), /Illegal action/);

  const won = applyAction(challenged, { type: 'resolveChessdle', won: true });
  assert.equal(won.board, challenged.board);
  assert.equal(won.ply, challenged.ply);
  assert.equal(won.turn, 'black');
  assert.equal(won.chessdle, null);
  const lost = applyAction(challenged, { type: 'resolveChessdle', won: false });
  assert.equal(pieceAt(lost, current), null);
  assert.deepEqual(lost.effectRemovals.map(event => [event.effect, event.square]), [[chessdleCard, current]]);
  assert.equal(lost.scheduledEffects.length, challenged.scheduledEffects.length);
  assert.throws(() => applyAction(lost, { type: 'resolveChessdle', won: false }), /Illegal action/);
});

test('losing Chessdle with the last king at stake ends the match', () => {
  const start = createGame({ white: [chessdleCard] });
  const challenged = applyAction(start, { type: 'playCard', card: chessdleCard, target: 'e8' });
  assert.equal(gameStatus(challenged).type, 'playing');
  assert.deepEqual(gameStatus(applyAction(challenged, { type: 'resolveChessdle', won: false })), { type: 'checkmate', winner: 'white' });
});
