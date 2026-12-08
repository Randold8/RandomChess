import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyAction, createPosition, gameStatus, isInCheck, legalActions, mindControlCard, pieceAt,
  preciousSilverCard, raiseTileCard, starredRookTarget, starsCard, topsyTurvyEffect,
} from '../src/engine.ts';
import type { GameState, Movement, PieceKind, Square } from '../src/engine.ts';
import { replayTurn } from '../src/multiplayer/game.ts';
import { decodeTurn, encodeTurn } from '../src/multiplayer/packets.ts';

const white = (kind: PieceKind) => ({ color: 'white' as const, kind });
const black = (kind: PieceKind) => ({ color: 'black' as const, kind });
const kings = { a1: white('king'), h8: black('king') };
const move = (state: GameState, from: Square, to: Square, step?: Square) =>
  applyAction(state, { type: 'move', from, to, ...(step ? { step } : {}) });
const control = (state: GameState, movement: Movement) => applyAction(state, { type: 'playCard', card: mindControlCard, move: movement });

test('Precious Silver sacrifices a friendly bishop and converts an orthogonal neighbor in place', () => {
  const state = createPosition({
    ...kings, d4: white('bishop'), d3: white('pawn'), c5: black('rook'), d6: black('pawn'),
    e4: { ...black('pawn'), isZombie: true, effects: [{ kind: topsyTurvyEffect }] },
  }, { hands: { white: [preciousSilverCard] } });
  const play = (square: Square) => applyAction(state, { type: 'playCard', card: preciousSilverCard, target: 'd4', choices: [square] });
  for (const square of ['d3', 'c5', 'd6'] as const) assert.throws(() => play(square), /Illegal action/);
  const next = play('e4');
  const turned = pieceAt(next, 'e4');
  assert.ok(turned);
  assert.equal(pieceAt(next, 'd4'), null);
  assert.equal(next.graveyards.white.bishop, 1);
  assert.equal(next.graveyards.black.pawn, undefined);
  assert.equal(turned.id, pieceAt(state, 'e4')?.id);
  assert.equal(turned.color, 'white');
  assert.equal(turned.isZombie, true);
  assert.deepEqual(turned.effects, [{ kind: topsyTurvyEffect }]);
  const ready = move(next, 'h8', 'h7');
  assert.throws(() => move(ready, 'e4', 'f3'), /Illegal action/);
  assert.equal(pieceAt(move(ready, 'e4', 'f5'), 'f5'), turned);
});

test('Stars follows its marked enemy after relocation and clears when another piece captures it', () => {
  const state = createPosition({
    ...kings, d4: white('rook'), h1: white('rook'), f4: black('knight'), d6: black('pawn'),
  }, { hands: { white: [starsCard] } });
  const marked = applyAction(state, { type: 'playCard', card: starsCard, target: 'd4', choices: ['f4'] });
  const ready = move(marked, 'f4', 'h5');
  const rook = pieceAt(ready, 'd4');
  assert.ok(rook);
  assert.equal(starredRookTarget(ready.board, rook), 'h5');
  assert.throws(() => move(ready, 'd4', 'd6'), /Illegal action/);
  assert.throws(() => move(ready, 'd4', 'g4'), /Illegal action/);
  assert.throws(() => move(ready, 'd4', 'g4', 'h5'), /Illegal action/);
  assert.equal(pieceAt(move(ready, 'd4', 'g4', 'g5'), 'g5'), rook);
  const freed = move(ready, 'h1', 'h5');
  assert.equal(starredRookTarget(freed.board, rook), undefined);
  assert.equal(pieceAt(move(move(freed, 'h8', 'g8'), 'd4', 'd6'), 'd6'), rook);
});

test('Stars can give check and capture its target on the one-tile follow-up', () => {
  const pieces = { a1: white('king'), d4: white('rook'), e5: black('king'), c5: black('rook') };
  const options = { hands: { white: [starsCard], black: [raiseTileCard] }, terrain: { d4: 'lowered' as const } };
  const state = createPosition(pieces, options);
  assert.equal(isInCheck(state, 'black'), false);
  const marked = applyAction(state, { type: 'playCard', card: starsCard, target: 'd4', choices: ['e5'] });
  assert.equal(isInCheck(marked, 'black'), true);
  const exposed = applyAction(marked, { type: 'playCard', card: raiseTileCard, target: 'h1' });
  assert.deepEqual(gameStatus(exposed), { type: 'checkmate', winner: 'white' });

  const withBackupKing = createPosition({ ...pieces, h8: black('king') }, options);
  const markedBackup = applyAction(withBackupKing, { type: 'playCard', card: starsCard, target: 'd4', choices: ['e5'] });
  const ready = applyAction(markedBackup, { type: 'playCard', card: raiseTileCard, target: 'h1' });
  assert.equal(gameStatus(ready).type, 'playing');
  assert.throws(() => move(ready, 'd4', 'd5', 'c5'), /Illegal action/);
  const captured = move(ready, 'd4', 'd5', 'e5');
  assert.equal(captured.graveyards.black.king, 1);
  assert.equal(pieceAt(captured, 'e5')?.kind, 'rook');
});

test('a Stars rook can return to its starting square and still spends castling rights', () => {
  const state = createPosition({ e1: white('king'), h1: white('rook'), a8: black('king'), b6: black('pawn') }, {
    castling: { white: ['kingSide'] }, hands: { white: [starsCard] },
  });
  const marked = applyAction(state, { type: 'playCard', card: starsCard, target: 'h1', choices: ['b6'] });
  const ready = move(marked, 'a8', 'a7');
  const returned = move(ready, 'h1', 'h2', 'h1');
  assert.equal(pieceAt(returned, 'h1'), pieceAt(ready, 'h1'));
  assert.equal(returned.board.hasMoved(pieceAt(returned, 'h1')!.id), true);
  assert.deepEqual(returned.castling.white, []);
});

test('Mind Control follows the enemy pawn’s own color, captures and movement history', () => {
  const state = createPosition({ ...kings, d7: black('pawn'), c6: white('pawn'), a2: white('pawn') }, { hands: { white: [mindControlCard] } });
  assert.throws(() => control(state, { type: 'move', from: 'a2', to: 'a3' }), /Illegal action/);
  assert.throws(() => control(state, { type: 'move', from: 'd7', to: 'd8' }), /Illegal action/);
  const next = control(state, { type: 'move', from: 'd7', to: 'c6' });
  const pawn = pieceAt(next, 'c6');
  assert.ok(pawn);
  assert.equal(pawn.color, 'black');
  assert.equal(next.board.hasTakenTurn(pawn.id), true);
  assert.equal(next.board.hasCaptured(pawn.id), true);
  assert.equal(next.graveyards.white.pawn, 1);
  assert.equal(next.turn, 'black');
  assert.equal(next.ply, 1);
  assert.deepEqual(next.hands.white, []);
  assert.throws(() => move(next, 'c6', 'c4'), /Illegal action/);
});

test('Mind Control can choose a promotion or complete a jump chain in replay', () => {
  const options = { hands: { white: [mindControlCard] } };
  const pawn = createPosition({ ...kings, c2: { ...black('pawn'), isZombie: true } }, options);
  assert.throws(() => control(pawn, { type: 'move', from: 'c2', to: 'c1' }), /Illegal action/);
  const replay = (state: GameState, movement: Movement) => {
    const action = { type: 'playCard', card: mindControlCard, move: movement } as const;
    assert.ok(legalActions(state).some(option => JSON.stringify(option) === JSON.stringify(action)));
    const packet = decodeTurn(encodeTurn({ type: 'accepted', generation: 1, ply: 1, action, rolls: [] }));
    if (packet.type !== 'accepted') assert.fail('Expected an accepted turn');
    return replayTurn(state, packet);
  };
  const promoted = replay(pawn, { type: 'move', from: 'c2', to: 'c1', promotion: 'crownedJumper' });
  assert.equal(pieceAt(promoted, 'c1')?.kind, 'crownedJumper');
  assert.equal(pieceAt(promoted, 'c1')?.isZombie, true);
  const jumper = createPosition({ ...kings, c6: black('jumper'), d5: white('pawn'), f3: white('pawn') }, options);
  const jumped = replay(jumper, { type: 'jump', from: 'c6', path: ['e4', 'g2'] });
  assert.equal(pieceAt(jumped, 'g2')?.color, 'black');
  assert.equal(jumped.graveyards.white.pawn, 2);
});
