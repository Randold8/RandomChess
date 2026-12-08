import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyAction, createGame, createPosition, isInCheck, Jumper, Knight, legacyCardIds,
  legalActions, Pawn, pieceAt, promotionKinds, topsyTurvyEffect,
} from '../src/engine.ts';
import type { CardAction, GameState, Square } from '../src/engine.ts';

const kings = { a1: { color: 'white', kind: 'king' }, h8: { color: 'black', kind: 'king' } } as const;
const whitePawn = { color: 'white', kind: 'pawn' } as const;
const blackPawn = { color: 'black', kind: 'pawn' } as const;

function play(state: GameState, card: string, selection: Pick<CardAction, 'target' | 'choices'>) {
  return applyAction(state, { type: 'playCard', card, ...selection });
}

function move(state: GameState, from: Square, to: Square) {
  return applyAction(state, { type: 'move', from, to });
}

test('all six legacy cards are registered and usable from their initial hands', () => {
  const state = createGame({ white: legacyCardIds, black: legacyCardIds });
  const available = new Set(legalActions(state).flatMap(action => action.type === 'playCard' ? [action.card] : []));
  assert.equal(available.size, 6);
  for (const card of legacyCardIds) assert.ok(available.has(card), card);
});

test('Onslaught advances one pawn or two adjacent friendly pawns in one action', () => {
  const state = createGame({ white: ['onslaught'] });
  for (const choices of [[], ['e2', 'e2'], ['a2', 'b2', 'c2'], ['a2', 'c2'], ['a2', 'b7'], ['e1']]) {
    assert.throws(() => play(state, 'onslaught', { choices }), /Illegal action/);
  }
  const advanced = play(state, 'onslaught', { choices: ['b2', 'a2'] });
  assert.deepEqual(advanced.hands.white, []);
  assert.equal(advanced.ply, 1);
  assert.equal(advanced.turn, 'black');
  for (const [from, to] of [['a2', 'a3'], ['b2', 'b3']] as const) {
    assert.equal(pieceAt(advanced, from), null);
    assert.equal(pieceAt(advanced, to), pieceAt(state, from));
  }
  assert.equal(pieceAt(advanced, 'c2'), pieceAt(state, 'c2'));
  assert.equal(advanced.enPassant, null);

  const stacked = createPosition({ ...kings, c2: whitePawn, c3: whitePawn }, { hands: { white: ['onslaught'] } });
  assert.throws(() => play(stacked, 'onslaught', { choices: ['c3', 'c2'] }), /Illegal action/);
  assert.ok(pieceAt(play(stacked, 'onslaught', { choices: ['c3'] }), 'c4') instanceof Pawn);

  const diagonal = createPosition({ ...kings, d2: whitePawn, e3: whitePawn }, { hands: { white: ['onslaught'] } });
  const sideBySide = play(diagonal, 'onslaught', { choices: ['d2', 'e3'] });
  assert.equal(pieceAt(sideBySide, 'd3'), pieceAt(diagonal, 'd2'));
  assert.equal(pieceAt(sideBySide, 'e4'), pieceAt(diagonal, 'e3'));
});

test('Onslaught can block a threat or leave it in place', () => {
  const state = createPosition({
    ...kings, f6: { color: 'black', kind: 'bishop' }, c2: whitePawn, d2: whitePawn,
  }, { hands: { white: ['onslaught'] } });
  assert.equal(isInCheck(state), true);
  assert.equal(isInCheck(play(state, 'onslaught', { choices: ['d2'] }), 'white'), true);
  const saved = play(state, 'onslaught', { choices: ['d2', 'c2'] });
  assert.equal(isInCheck(saved, 'white'), false);
  assert.ok(pieceAt(saved, 'd3'));
  assert.ok(pieceAt(saved, 'c3'));
});

test('Polymorph, Bizarre Mutation, and Draught accept the legacy targets of either color', () => {
  const examples = [
    { card: 'polymorph', targets: ['a1', 'c8'], rejects: ['d1', 'e7', 'b8'], result: Knight },
    { card: 'bizarreMutation', targets: ['d2', 'e7'], rejects: ['a1', 'c8', 'e8'], result: Jumper },
    { card: 'draught', targets: ['a1', 'f1', 'b8'], rejects: ['d1', 'e7', 'e8'], result: Jumper },
  ] as const;
  for (const { card, targets, rejects, result } of examples) {
    const state = createGame({ white: [card] });
    for (const target of targets) {
      const changed = play(state, card, { target });
      const piece = pieceAt(changed, target);
      assert.ok(piece instanceof result);
      assert.equal(piece.color, pieceAt(state, target)?.color);
      assert.equal(piece.id, pieceAt(state, target)?.id);
    }
    for (const target of rejects) assert.throws(() => play(state, card, { target }), /Illegal action/);
  }
  const state = createGame({ white: ['polymorph'] });
  assert.deepEqual(play(state, 'polymorph', { target: 'a1' }).castling.white, ['kingSide']);
});

test('Polymorph can negate an enemy rook check', () => {
  const state = createPosition({
    e1: kings.a1, h8: kings.h8, e8: { color: 'black', kind: 'rook' },
  }, { hands: { white: ['polymorph'] } });
  assert.equal(isInCheck(state), true);
  assert.equal(isInCheck(play(state, 'polymorph', { target: 'e8' }), 'white'), false);
});

test('Telekinesis moves only an enemy pawn to an empty orthogonal neighbor', () => {
  const state = createPosition({
    ...kings, d5: blackPawn, e5: whitePawn,
  }, { hands: { white: ['telekinesis'] } });
  for (const square of ['c4', 'e5', 'd5', 'd3']) {
    assert.throws(() => play(state, 'telekinesis', { target: 'd5', choices: [square] }), /Illegal action/);
  }
  assert.throws(() => play(state, 'telekinesis', { target: 'e5', choices: ['f5'] }), /Illegal action/);
  for (const square of ['c5', 'd4', 'd6'] as const) {
    const moved = play(state, 'telekinesis', { target: 'd5', choices: [square] });
    assert.equal(pieceAt(moved, 'd5'), null);
    assert.equal(pieceAt(moved, square), pieceAt(state, 'd5'));
    assert.equal(moved.turn, 'black');
    assert.equal(moved.enPassant, null);
  }
});

test('a pawn moved back home by Telekinesis cannot regain its opening double-step', () => {
  const state = createPosition({ ...kings, d7: blackPawn }, {
    turn: 'black', hands: { white: ['telekinesis', 'telekinesis'] },
  });
  const advanced = move(state, 'd7', 'd5');
  const forcedBack = play(advanced, 'telekinesis', { target: 'd5', choices: ['d6'] });
  const kingMoved = move(forcedBack, 'h8', 'h7');
  const home = play(kingMoved, 'telekinesis', { target: 'd6', choices: ['d7'] });
  assert.throws(() => move(home, 'd7', 'd5'), /Illegal action/);
  assert.equal(pieceAt(move(home, 'd7', 'd6'), 'd6'), pieceAt(state, 'd7'));
});

test('Topsy Turvy follows the pawn and replaces movement, captures, and opening double-step geometry', () => {
  const initial = createPosition({
    ...kings, e2: whitePawn, e3: blackPawn, d3: blackPawn, h2: whitePawn,
  }, { hands: { white: ['topsyTurvy', 'topsyTurvy'] } });
  const marked = play(initial, 'topsyTurvy', { choices: ['e2'] });
  assert.equal(pieceAt(marked, 'e2')?.id, pieceAt(initial, 'e2')?.id);
  assert.deepEqual(pieceAt(initial, 'e2')?.effects, []);
  const state = move(marked, 'h8', 'h7');
  for (const square of ['e3', 'f3', 'g4'] as const) assert.ok(pieceAt(move(state, 'e2', square), square));
  assert.throws(() => move(state, 'e2', 'd3'), /Illegal action/);
  assert.throws(() => move(state, 'e2', 'c4'), /Illegal action/);
  assert.throws(() => move(state, 'e2', 'e4'), /Illegal action/);
  assert.throws(() => play(state, 'topsyTurvy', { choices: ['e2', 'h2'] }), /Illegal action/);
  const both = play(state, 'topsyTurvy', { choices: ['h2'] });
  assert.equal(pieceAt(both, 'e2')?.effects[0].kind, topsyTurvyEffect);
  assert.equal(pieceAt(both, 'h2')?.effects[0].kind, topsyTurvyEffect);
  const relocated = move(state, 'e2', 'f3');
  assert.equal(pieceAt(relocated, 'f3'), pieceAt(marked, 'e2'));
  const afterBlack = move(relocated, 'h7', 'h8');
  assert.ok(pieceAt(move(afterBlack, 'f3', 'g4'), 'g4'));
  assert.throws(() => move(afterBlack, 'f3', 'f4'), /Illegal action/);
});

test('Topsy Turvy marks a single pawn of either color and gives check straight ahead', () => {
  const opening = createGame({ white: ['topsyTurvy'], black: ['topsyTurvy'] });
  for (const choices of [[], ['a2', 'b2'], ['a1'], ['a3']]) {
    assert.throws(() => play(opening, 'topsyTurvy', { choices }), /Illegal action/);
  }
  const changed = play(opening, 'topsyTurvy', { choices: ['b2'] });
  assert.equal(pieceAt(changed, 'b2')?.effects[0].kind, topsyTurvyEffect);
  assert.equal(pieceAt(changed, 'a2'), pieceAt(opening, 'a2'));
  assert.deepEqual(changed.hands.white, []);
  assert.equal(changed.turn, 'black');

  const enemyMarked = play(opening, 'topsyTurvy', { choices: ['b7'] });
  assert.equal(pieceAt(enemyMarked, 'b7')?.effects[0].kind, topsyTurvyEffect);
  assert.equal(pieceAt(enemyMarked, 'b7')?.color, 'black');
  assert.throws(() => play(enemyMarked, 'topsyTurvy', { choices: ['b7'] }), /Illegal action/);
  assert.throws(() => move(enemyMarked, 'b7', 'b6'), /Illegal action/);
  assert.equal(pieceAt(move(enemyMarked, 'b7', 'c6'), 'c6'), pieceAt(enemyMarked, 'b7'));

  const state = createPosition({ a1: kings.a1, d5: kings.h8, d4: whitePawn }, {
    hands: { white: ['topsyTurvy'] },
  });
  assert.equal(isInCheck(state, 'black'), false);
  const checked = play(state, 'topsyTurvy', { choices: ['d4'] });
  assert.equal(isInCheck(checked, 'black'), true);
});

test('a Topsy Turvy diagonal step leaves an en passant pawn in place', () => {
  const state = createPosition({ ...kings, e5: whitePawn, d7: blackPawn }, { hands: { white: ['topsyTurvy'] } });
  const marked = play(state, 'topsyTurvy', { choices: ['e5'] });
  const offered = move(marked, 'd7', 'd5');
  assert.equal(offered.enPassant, 'd6');
  const stepped = move(offered, 'e5', 'd6');
  assert.equal(pieceAt(stepped, 'd5'), pieceAt(state, 'd7'));
  assert.equal(pieceAt(stepped, 'd6')?.effects[0].kind, topsyTurvyEffect);
});

test('Onslaught queues each pawn for its owner’s next turn in board order', () => {
  const state = createPosition({ ...kings, b7: whitePawn, c7: whitePawn }, {
    hands: { white: ['onslaught'] },
  });
  const pushed = play(state, 'onslaught', { choices: ['c7', 'b7'] });
  assert.ok(pieceAt(pushed, 'b8') instanceof Pawn);
  assert.ok(pieceAt(pushed, 'c8') instanceof Pawn);
  assert.equal(pushed.turn, 'black');
  const ready = move(pushed, 'h8', 'h7');
  assert.deepEqual(legalActions(ready), promotionKinds.map(promotion => ({ type: 'promote', square: 'b8', promotion })));
  assert.throws(() => applyAction(ready, { type: 'promote', square: 'c8', promotion: 'king' }), /Illegal action/);
  assert.throws(() => move(ready, 'a1', 'b1'), /Illegal action/);
  const crowned = applyAction(ready, { type: 'promote', square: 'b8', promotion: 'king' });
  assert.equal(pieceAt(crowned, 'b8')?.id, pieceAt(state, 'b7')?.id);
  assert.equal(pieceAt(crowned, 'b8')?.isKing, true);
  assert.deepEqual(legalActions(crowned), promotionKinds.map(promotion => ({ type: 'promote', square: 'c8', promotion })));
  const finished = applyAction(crowned, { type: 'promote', square: 'c8', promotion: 'crownedJumper' });
  assert.equal(pieceAt(finished, 'c8')?.kind, 'crownedJumper');
  assert.equal(finished.turn, 'white');
  assert.equal(finished.ply, ready.ply);
  assert.equal(finished.sequence, ready.sequence + 2);
  assert.equal(move(finished, 'c8', 'd7').turn, 'black');
});

test('Telekinesis gives the enemy pawn’s owner a promotion at the start of their turn', () => {
  const state = createPosition({ ...kings, c2: blackPawn }, { hands: { white: ['telekinesis'] } });
  const pushed = play(state, 'telekinesis', { target: 'c2', choices: ['c1'] });
  assert.ok(pieceAt(pushed, 'c1') instanceof Pawn);
  assert.equal(pushed.turn, 'black');
  assert.deepEqual(legalActions(pushed), promotionKinds.map(promotion => ({ type: 'promote', square: 'c1', promotion })));
  assert.throws(() => applyAction(pushed, { type: 'pass' }), /Illegal action/);
  const promoted = applyAction(pushed, { type: 'promote', square: 'c1', promotion: 'bishop' });
  assert.equal(pieceAt(promoted, 'c1')?.kind, 'bishop');
  assert.equal(promoted.turn, 'black');
  assert.equal(promoted.ply, pushed.ply);
});
