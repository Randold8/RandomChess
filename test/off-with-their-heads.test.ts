import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyAction, boardRotationCard, createPosition, legalActions, offWithTheirHeadsCard, pieceAt, rotateSquare,
  topsyTurvyEffect, vowAbstentionEffect,
} from '../src/engine.ts';
import type { GameState, PieceKind, Square } from '../src/engine.ts';
import { pieceMeshes, splitPieceHead } from '../ui/board-meshes.ts';

const white = (kind: PieceKind) => ({ color: 'white' as const, kind });
const black = (kind: PieceKind) => ({ color: 'black' as const, kind });
const position = {
  a1: white('king'), d4: white('queen'), e2: white('queen'), h8: black('king'),
  d7: black('rook'), d3: black('pawn'), f3: black('knight'),
  f4: { ...black('rook'), isKing: true }, b4: white('rook'), b8: black('queen'),
} as const;
const hands = { white: [offWithTheirHeadsCard] };
const cast = (state: GameState, target: Square) =>
  applyAction(state, { type: 'playCard', card: offWithTheirHeadsCard, target });
const targets = (state: GameState) => legalActions(state)
  .flatMap(action => action.type === 'playCard' && action.card === offWithTheirHeadsCard ? [action.target] : [])
  .sort();

test('Off With Their Heads! targets enemy attackers of any friendly queen and preserves all king pieces', () => {
  const state = createPosition(position, { hands });
  assert.deepEqual(targets(state), ['d3', 'd7', 'f3']);
  assert.throws(() => cast(state, 'f4'), /Illegal action/);
  const next = cast(state, 'f3');
  assert.equal(pieceAt(next, 'f3'), null);
  assert.equal(pieceAt(next, 'd4'), pieceAt(state, 'd4'));
  assert.equal(pieceAt(next, 'e2'), pieceAt(state, 'e2'));
  assert.deepEqual(next.effectRemovals, [{ effect: offWithTheirHeadsCard, square: 'f3', piece: pieceAt(state, 'f3') }]);
  assert.equal(next.turn, 'black');
  assert.deepEqual(next.hands.white, []);
  assert.deepEqual(targets(createPosition({ ...position, d4: null, e2: null }, { hands })), []);
});

test('threats respect blockers, elevation, and effects that change or prevent capturing', () => {
  const state = createPosition({
    ...position,
    d6: white('pawn'),
    d5: { ...black('pawn'), effects: [{ kind: topsyTurvyEffect }] },
    c5: { ...black('bishop'), effects: [{ kind: vowAbstentionEffect }] },
  }, { hands, terrain: { f3: 'lowered' } });
  assert.deepEqual(targets(state), ['d3', 'd5']);

  const terrain = createPosition(position, { hands, terrain: { d6: 'raised' } });
  assert.deepEqual(targets(terrain), ['d3', 'f3']);
});

test('the removal square follows Three-Ring Circus while the victim keeps its identity', () => {
  const state = createPosition(position, { hands: { ...hands, black: [boardRotationCard] }, turn: 'black' });
  const spinning = applyAction(state, { type: 'playCard', card: boardRotationCard });
  const attacker = rotateSquare('d7', 1);
  const removed = cast(spinning, attacker);
  assert.deepEqual(removed.effectRemovals, [{
    effect: offWithTheirHeadsCard, square: rotateSquare(attacker, 1), piece: pieceAt(spinning, attacker),
  }]);
});

test('every piece model splits into a solid body and head at its neck', () => {
  for (const [kind, mesh] of Object.entries(pieceMeshes())) {
    if (kind === 'bishopRecess') continue;
    const { body, head, height } = splitPieceHead(kind, mesh);
    for (const [part, side] of [[body, -1], [head, 1]] as const) {
      assert.ok(part.length > 0 && part.length % 18 === 0, kind);
      assert.ok(part.every(Number.isFinite), kind);
      let hasCutFace = false;
      for (let index = 1; index < part.length; index += 6) {
        assert.ok((part[index] - height) * side >= -1e-7, kind);
        if (Math.abs(part[index] - height) < 1e-7 && part[index + 3] * side < -0.9) hasCutFace = true;
      }
      assert.ok(hasCutFace, kind);
    }
  }
});
