import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  actualZombiesCard, applyAction, chessdleCard, createPosition, graveRobberyCard, graveRobberyPiece, legalActions, pieceAt, squareAt, standardRules, ultimatumCard,
} from '../src/engine.ts';
import type { GameState, Square } from '../src/engine.ts';
import { replayTurn } from '../src/multiplayer/game.ts';

const kings = { a1: { color: 'white', kind: 'king' }, h8: { color: 'black', kind: 'king' } } as const;
const whitePawn = { color: 'white', kind: 'pawn' } as const;
const blackPawn = { color: 'black', kind: 'pawn' } as const;
const zombiePawn = { ...whitePawn, isZombie: true } as const;
const move = (state: GameState, from: Square, to: Square) => applyAction(state, { type: 'move', from, to });

test('Actual Zombies spends up to three of your graveyard pawns on empty starting-rank tiles', () => {
  const rules = standardRules.with({ cards: { cull: {
    *plans() { yield { changes: { b3: null, c3: null, d3: null, e3: null } }; },
  } } });
  const extension = squareAt(8, 1);
  const start = createPosition({
    ...kings, b3: whitePawn, c3: whitePawn, d3: whitePawn, e3: whitePawn, c2: whitePawn,
  }, { rules, extraTiles: [extension], turn: 'black', hands: { white: [actualZombiesCard, actualZombiesCard], black: ['cull'] } });
  const lost = applyAction(start, { type: 'playCard', card: 'cull' });
  assert.equal(start.graveyards.white.pawn, undefined);
  assert.equal(lost.graveyards.white.pawn, 4);
  assert.equal(lost.graveyards.black.pawn, undefined);
  const summon = (state: GameState, ...choices: Square[]) => applyAction(state, { type: 'playCard', card: actualZombiesCard, choices });
  for (const invalid of [[], ['b3'], ['c2'], ['b2', 'b2'], ['b2', 'd2', 'e2', 'f2']] as const) {
    assert.throws(() => summon(lost, ...invalid), /Illegal action/);
  }
  const raised = summon(lost, extension, 'e2', 'b2');
  assert.equal(raised.graveyards.white.pawn, 1);
  assert.equal(lost.graveyards.white.pawn, 4);
  assert.deepEqual(raised.hands.white, [actualZombiesCard]);
  for (const square of ['e2', 'b2', extension] as const) {
    const pawn = pieceAt(raised, square);
    assert.ok(pawn);
    assert.equal(pawn.kind, 'pawn');
    assert.equal(pawn.color, 'white');
    assert.equal(pawn.isZombie, true);
  }
  const ready = move(raised, 'h8', 'h7');
  assert.throws(() => summon(ready, 'd2', 'f2'), /Illegal action/);
  assert.equal(summon(ready, 'd2').graveyards.white.pawn, undefined);
  assert.equal(pieceAt(move(ready, 'b2', 'b4'), 'b4')?.isZombie, true);

  const empty = createPosition(kings, { hands: { white: [actualZombiesCard] } });
  assert.equal(legalActions(empty).some(action => action.type === 'playCard'), false);
});

test('a zombie en passant capture puts both pawns in their respective graveyards', () => {
  const start = createPosition({ ...kings, e5: zombiePawn, d7: blackPawn }, {
    turn: 'black', hands: { black: [actualZombiesCard] },
  });
  const offered = move(start, 'd7', 'd5');
  const capture = move(offered, 'e5', 'd6');
  assert.equal(pieceAt(capture, 'd5'), null);
  assert.equal(pieceAt(capture, 'd6'), null);
  assert.equal(capture.graveyards.white.pawn, 1);
  assert.equal(capture.graveyards.black.pawn, 1);
  assert.deepEqual(capture.effectRemovals.map(event => [event.effect, event.square]), [['zombieCapture', 'd6']]);
  const card = { type: 'playCard', card: actualZombiesCard } as const;
  assert.throws(() => applyAction(capture, { ...card, choices: ['d2'] }), /Illegal action/);
  const raised = applyAction(capture, { ...card, choices: ['d7'] });
  assert.equal(raised.graveyards.black.pawn, undefined);
  assert.equal(raised.graveyards.white.pawn, 1);
  assert.equal(pieceAt(raised, 'd7')?.isZombie, true);
});

test('promotion and added king status preserve a zombie, which still dies if it captures', () => {
  const state = createPosition({ ...kings, e7: zombiePawn, e6: { color: 'black', kind: 'rook' } });
  const promoted = applyAction(state, { type: 'move', from: 'e7', to: 'e8', promotion: 'queen' });
  const queen = pieceAt(promoted, 'e8');
  assert.ok(queen);
  assert.equal(queen.isZombie, true);
  assert.equal(queen.id, pieceAt(state, 'e7')?.id);
  assert.equal(queen.withKingStatus().isZombie, true);
  assert.equal(queen.withEffects([]).isZombie, true);
  assert.equal(promoted.graveyards.white.pawn, undefined);
  const captured = move(move(promoted, 'h8', 'h7'), 'e8', 'e6');
  assert.equal(pieceAt(captured, 'e6'), null);
  assert.equal(captured.graveyards.white.queen, 1);
  assert.equal(captured.graveyards.black.rook, 1);
});

test('a zombie jumper dies on its first capture', () => {
  const state = createPosition({ ...kings, c3: { color: 'white', kind: 'jumper', isZombie: true }, d4: blackPawn, f6: blackPawn });
  const jump = (path: Square[]) => applyAction(state, { type: 'jump', from: 'c3', path });
  assert.throws(() => jump(['e5', 'g7']), /Illegal action/);
  const captured = jump(['e5']);
  assert.equal(pieceAt(captured, 'e5'), null);
  assert.equal(pieceAt(captured, 'f6'), pieceAt(state, 'f6'));
  assert.equal(captured.graveyards.white.jumper, 1);
  assert.equal(captured.graveyards.black.pawn, 1);
});

test('graveyards count Chessdle losses and both pieces when a zombie queen strikes with Ultimatum', () => {
  const state = createPosition({
    ...kings, d1: { color: 'white', kind: 'queen', isZombie: true }, d4: blackPawn, g7: blackPawn,
  }, { hands: { white: [ultimatumCard], black: [chessdleCard] } });
  const aimed = applyAction(state, { type: 'playCard', card: ultimatumCard, target: 'd1', choices: ['d2'] });
  const challenged = applyAction(aimed, { type: 'playCard', card: chessdleCard, target: 'a1' });
  assert.equal(applyAction(challenged, { type: 'resolveChessdle', won: false }).graveyards.white.king, 1);
  const struck = move(applyAction(challenged, { type: 'resolveChessdle', won: true }), 'a1', 'a2');
  assert.equal(pieceAt(struck, 'd4'), null);
  assert.equal(struck.graveyards.white.queen, 1);
  assert.equal(struck.graveyards.black.pawn, 1);
});

test('Grave Robbery takes one highest-value enemy entry and raises a friendly zombie on the back rank', () => {
  const rules = standardRules.with({ cards: { bury: {
    *plans() { yield { changes: { b6: null, e6: null, f6: null, g6: null } }; },
  } } });
  const extension = squareAt(8, 0);
  const start = createPosition({
    ...kings, b6: { color: 'black', kind: 'queen' }, e6: { color: 'black', kind: 'rook' },
    f6: { color: 'black', kind: 'queen' }, g6: { color: 'white', kind: 'queen' }, e5: blackPawn,
  }, { rules, turn: 'black', extraTiles: [extension], hands: { black: ['bury'], white: [graveRobberyCard] } });
  const buried = applyAction(start, { type: 'playCard', card: 'bury' });
  const card = { type: 'playCard', card: graveRobberyCard } as const;
  assert.equal(graveRobberyPiece(buried), 'queen');
  assert.throws(() => applyAction(buried, { ...card, target: 'e2' }), /Illegal action/);
  assert.throws(() => applyAction(buried, { ...card, target: 'a1' }), /Illegal action/);
  assert.ok(legalActions(buried).some(action => action.type === 'playCard' && action.card === graveRobberyCard && action.target === extension));
  const raised = applyAction(buried, { ...card, target: 'e1' });
  const spectator = { ...buried, hands: { white: [], black: [] } };
  const replayed = replayTurn(spectator, {
    type: 'accepted', generation: 1, ply: buried.sequence + 1, action: { ...card, target: 'e1' }, rolls: [],
  }, { color: null, drawEvery: 1 });
  assert.deepEqual(replayed.graveyards, raised.graveyards);
  assert.deepEqual(pieceAt(replayed, 'e1'), pieceAt(raised, 'e1'));
  assert.equal(raised.graveyards.black.queen, 1);
  assert.equal(raised.graveyards.black.rook, 1);
  assert.equal(raised.graveyards.white.queen, 1);
  assert.equal(buried.graveyards.black.queen, 2);
  assert.deepEqual(raised.hands.white, []);
  const queen = pieceAt(raised, 'e1')!;
  assert.equal(queen.kind, 'queen');
  assert.equal(queen.color, 'white');
  assert.equal(queen.isZombie, true);

  const captured = move(move(raised, 'h8', 'h7'), 'e1', 'e5');
  assert.equal(pieceAt(captured, 'e5'), null);
  assert.equal(captured.graveyards.white.queen, 2);
  assert.equal(captured.graveyards.black.pawn, 1);
});

test('Grave Robbery uses a fixed tie order and requires an enemy graveyard entry', () => {
  assert.equal(graveRobberyPiece({ turn: 'black', graveyards: { white: { knight: 1, bishop: 1, king: 1 }, black: { queen: 1 } } }), 'king');
  assert.equal(graveRobberyPiece({ turn: 'black', graveyards: { white: { knight: 1, bishop: 1 }, black: {} } }), 'bishop');
  const state = createPosition(kings, { hands: { white: [graveRobberyCard] } });
  assert.equal(legalActions(state).some(action => action.type === 'playCard'), false);
});
