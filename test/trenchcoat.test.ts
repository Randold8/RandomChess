import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyAction, createPosition, legalPieceMovesFrom, pieceAt, threePawnsInATrenchcoatCard, topsyTurvyEffect, ultimatumCard,
} from '../src/engine.ts';
import type { GameState, Square } from '../src/engine.ts';
import { replayTurn } from '../src/multiplayer/game.ts';
import { pawnSpillPose, trenchcoatSpills } from '../ui/trenchcoat-motion.ts';

const kings = { a1: { color: 'white', kind: 'king' }, h8: { color: 'black', kind: 'king' } } as const;
const pawn = { color: 'white', kind: 'pawn' } as const;
const rook = { color: 'black', kind: 'rook' } as const;
const coat = { type: 'playCard', card: threePawnsInATrenchcoatCard, target: 'd4', choices: ['d3', 'e4'] } as const;
const move = (state: GameState, from: Square, to: Square) => applyAction(state, { type: 'move', from, to });

test('a trenchcoat moves as a king and spills the original pawns when captured at a new square', () => {
  const start = createPosition({
    ...kings, d4: pawn, d3: { ...pawn, effects: [{ kind: topsyTurvyEffect }] },
    e4: { ...pawn, isZombie: true, materialValueOverride: 2.5 }, f4: pawn, c4: { color: 'black', kind: 'pawn' }, d8: rook,
  }, { hands: { white: [threePawnsInATrenchcoatCard] } });
  for (const choices of [['d3', 'd3'], ['d3', 'f4'], ['c4', 'e4'], ['d4', 'e4']] as const) {
    assert.throws(() => applyAction(start, { ...coat, choices }), /Illegal action/);
  }
  const combined = applyAction(start, coat);
  assert.deepEqual(trenchcoatSpills(start.board, combined.board), []);
  const disguise = pieceAt(combined, 'd4')!;
  assert.equal(disguise.kind, 'king');
  assert.equal(disguise.isKing, true);
  assert.equal(pieceAt(combined, 'd3'), null);
  assert.equal(pieceAt(combined, 'e4'), null);
  assert.equal(combined.graveyards.white.pawn, undefined);
  assert.deepEqual(combined.effectRemovals, []);
  assert.ok(legalPieceMovesFrom(combined, 'd4').some(action => action.type === 'move' && action.to === 'c3'));
  assert.ok(!legalPieceMovesFrom(combined, 'd4').some(action => action.type === 'move' && action.to === 'd6'));

  const advanced = move(move(combined, 'h8', 'h7'), 'd4', 'd5');
  const capture = { type: 'move', from: 'd8', to: 'd5' } as const;
  const after = applyAction(advanced, capture);
  const replayed = replayTurn(advanced, { type: 'accepted', generation: 1, ply: advanced.sequence + 1, action: capture, rolls: [] });
  assert.deepEqual([...after.board.entries()], [...replayed.board.entries()]);
  assert.equal(pieceAt(after, 'd5')?.kind, 'rook');
  assert.deepEqual(after.board.kingSquares('white'), ['a1']);
  assert.deepEqual(after.graveyards, start.graveyards);
  const spills = trenchcoatSpills(advanced.board, after.board);
  assert.deepEqual(spills.map(({ from, to }) => [from, to]), [['d5', 'd4'], ['d5', 'c5'], ['d5', 'e5']]);
  assert.ok(spills[0].delay < spills[1].delay && spills[1].delay < spills[2].delay);
  assert.equal(pieceAt(after, 'd4')?.id, pieceAt(start, 'd4')?.id);
  assert.equal(pieceAt(after, 'c5')?.id, pieceAt(start, 'e4')?.id);
  assert.equal(pieceAt(after, 'c5')?.isZombie, true);
  assert.equal(pieceAt(after, 'c5')?.materialValue, 2.5);
  assert.equal(pieceAt(after, 'e5')?.id, pieceAt(start, 'd3')?.id);
  assert.deepEqual(pieceAt(after, 'e5')?.effects, pieceAt(start, 'd3')?.effects);
});

test('pawns that cannot fit after the disguise is captured go to the graveyard', () => {
  const start = createPosition({ ...kings, d4: pawn, d3: pawn, e4: pawn, d5: rook }, {
    hands: { white: [threePawnsInATrenchcoatCard] },
  });
  const combined = applyAction(start, coat);
  const remaining = new Set<Square>(['a1', 'd4', 'd5', 'h8']);
  const crowded = { ...combined, board: combined.board.withoutTiles(combined.board.tiles.filter(square => !remaining.has(square))) };
  const after = move(crowded, 'd5', 'd4');
  assert.deepEqual(trenchcoatSpills(crowded.board, after.board), [{ from: 'd4', to: 'd5', delay: 0 }]);
  assert.equal(pieceAt(after, 'd5')?.id, pieceAt(start, 'd4')?.id);
  assert.equal(after.graveyards.white.pawn, 2);
  assert.equal(after.graveyards.white.king, undefined);
});

test('a scheduled Ultimatum capture can spill a trenchcoat', () => {
  const start = createPosition({ ...kings, d4: pawn, d3: pawn, e4: pawn, d7: { color: 'black', kind: 'queen' } }, {
    turn: 'black', hands: { white: [threePawnsInATrenchcoatCard], black: [ultimatumCard] },
  });
  const aimed = applyAction(start, { type: 'playCard', card: ultimatumCard, target: 'd7', choices: ['d6'] });
  const combined = applyAction(aimed, coat);
  const after = move(combined, 'h8', 'h7');
  assert.equal(pieceAt(after, 'd4')?.kind, 'queen');
  assert.equal(after.effectMoves[0]?.effect, ultimatumCard);
  assert.equal(after.board.squareOf(pieceAt(start, 'd4')!.id), 'd3');
  assert.equal(after.board.squareOf(pieceAt(start, 'e4')!.id), 'c4');
  assert.equal(after.board.squareOf(pieceAt(start, 'd3')!.id), 'e4');
  assert.deepEqual(after.graveyards, start.graveyards);
});

test('the spill arcs toward the landing tile, bounces in place, and settles exactly on it', () => {
  assert.equal(pawnSpillPose(0).distance, 0);
  const arc = pawnSpillPose(0.4);
  assert.ok(arc.distance > 0 && arc.distance < 1);
  assert.ok(arc.lift > pawnSpillPose(0).lift);
  assert.deepEqual(pawnSpillPose(0.78), { distance: 1, lift: 0 });
  assert.ok(pawnSpillPose(0.89).lift > 0);
  assert.deepEqual(pawnSpillPose(1), { distance: 1, lift: 0 });
});
