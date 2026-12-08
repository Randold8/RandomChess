import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyAction, boardRotationCard, createPosition, jailCard, jailSquares, legalActions, moveTheGoalpostCard, pieceAt, raiseTileCard, squareAt, standardRules,
} from '../src/engine.ts';
import type { GameState, Square } from '../src/engine.ts';

const kings = { a1: { color: 'white', kind: 'king' }, h8: { color: 'black', kind: 'king' } } as const;
const whitePawn = { color: 'white', kind: 'pawn' } as const;
const blackPawn = { color: 'black', kind: 'pawn' } as const;

function move(state: GameState, from: Square, to: Square) {
  return applyAction(state, { type: 'move', from, to });
}

test('Telekinesis preserves a pawn’s first double-step and its en passant vulnerability', () => {
  const start = createPosition({ ...kings, d7: blackPawn, e4: whitePawn }, { hands: { white: ['telekinesis'] } });
  const pawn = pieceAt(start, 'd7')!;
  const displaced = applyAction(start, { type: 'playCard', card: 'telekinesis', target: 'd7', choices: ['d6'] });
  assert.equal(displaced.enPassant, null);
  assert.equal(displaced.board.hasMoved(pawn.id), true);
  assert.equal(displaced.board.hasTakenTurn(pawn.id), false);

  const doubled = move(displaced, 'd6', 'd4');
  assert.equal(doubled.board.hasTakenTurn(pawn.id), true);
  assert.equal(displaced.board.hasTakenTurn(pawn.id), false);
  assert.equal(doubled.enPassant, 'd5');
  const captured = move(doubled, 'e4', 'd5');
  assert.equal(pieceAt(captured, 'd4'), null);
  assert.equal(pieceAt(captured, 'd5'), pieceAt(start, 'e4'));
});

test('a jailed pawn retains its first double-step but needs a playable path', () => {
  const jail = jailSquares.white;
  const start = createPosition({ ...kings, d7: blackPawn }, { hands: { white: [jailCard] } });
  const card = { type: 'playCard', card: jailCard, target: 'd7' } as const;
  const stranded = applyAction(start, card);
  assert.equal(legalActions(stranded).some(action => action.type === 'move' && action.from === jail), false);

  const j4 = squareAt(9, 3);
  const j3 = squareAt(9, 2);
  const i3 = squareAt(8, 2);
  const withPath = createPosition({ ...kings, d7: blackPawn, [i3]: whitePawn }, {
    extraTiles: [j4, j3, squareAt(9, 1), i3],
    hands: { white: [jailCard] },
  });
  const jailed = applyAction(withPath, card);
  const doubled = move(jailed, jail, j3);
  assert.equal(doubled.enPassant, j4);
  const captured = move(doubled, i3, j4);
  assert.equal(pieceAt(captured, j3), null);
  assert.equal(pieceAt(captured, j4), pieceAt(withPath, i3));
});

test('scheduled effects relocate a pawn without taking its turn', () => {
  const rules = standardRules.with({
    cards: { nudge: {
      *plans({ ply }) {
        yield { changes: {}, schedule: [{ kind: 'nudge', afterPly: ply + 1 }] };
      },
    } },
    scheduledEffects: { nudge: (_effect, board) => ({ e2: null, e3: board.at('e2') }) },
  });
  const start = createPosition({ ...kings, e2: whitePawn }, { rules, hands: { white: ['nudge'] } });
  const nudged = applyAction(start, { type: 'playCard', card: 'nudge' });
  const ready = move(nudged, 'h8', 'g8');
  const doubled = move(ready, 'e3', 'e5');
  assert.equal(doubled.enPassant, 'e4');
  const next = move(doubled, 'g8', 'h8');
  assert.throws(() => move(next, 'e5', 'e7'), /Illegal action/);
});

test('a first double-step to the forward edge requires promotion', () => {
  const state = createPosition({ ...kings, c6: whitePawn });
  assert.throws(() => move(state, 'c6', 'c8'), /Illegal action/);
  const promoted = applyAction(state, { type: 'move', from: 'c6', to: 'c8', promotion: 'rook' });
  assert.equal(pieceAt(promoted, 'c8')?.kind, 'rook');
  assert.equal(promoted.board.hasTakenTurn(pieceAt(state, 'c6')!.id), true);
  assert.equal(promoted.enPassant, null);
});

test('a pawn already on a rank added by Move the Goalpost promotes on its next turn', () => {
  const state = createPosition({ ...kings, e7: whitePawn }, { hands: { white: [moveTheGoalpostCard] } });
  const extended = applyAction(state, { type: 'playCard', card: moveTheGoalpostCard });
  const ready = move(extended, 'h8', 'h7');
  const promoted = applyAction(ready, { type: 'promote', square: 'e7', promotion: 'crownedJumper' });
  assert.equal(pieceAt(promoted, 'e7')?.kind, 'crownedJumper');
});

test('a promotion earned by a push follows the pawn through rotation until it is chosen', () => {
  const state = createPosition({ ...kings, b3: whitePawn }, {
    turn: 'black', hands: { white: ['onslaught'], black: [boardRotationCard, raiseTileCard] },
  });
  const rotated = applyAction(state, { type: 'playCard', card: boardRotationCard });
  const pushed = applyAction(rotated, { type: 'playCard', card: 'onslaught', choices: ['c7'] });
  const ready = applyAction(pushed, { type: 'playCard', card: raiseTileCard, target: 'd4' });
  assert.equal(ready.board.isPromotionTile('f1', 'white'), false);
  const promoted = applyAction(ready, { type: 'promote', square: 'f1', promotion: 'knight' });
  assert.equal(pieceAt(promoted, 'f1')?.id, pieceAt(state, 'b3')?.id);
  assert.equal(promoted.scheduledEffects.length, 1);
  assert.equal(promoted.board.orientation, 3);
});
