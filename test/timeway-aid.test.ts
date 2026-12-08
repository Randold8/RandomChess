import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction, createGame, createPosition, gameStatus, legalActions, pieceAt, piggybackCard, timewayAidCard, timewayDeadline } from '../src/engine.ts';
import type { Action, GameState, PieceKind } from '../src/engine.ts';
import { replayTurn } from '../src/multiplayer/game.ts';
import { decodeTurn, encodeTurn } from '../src/multiplayer/packets.ts';

const white = (kind: PieceKind) => ({ color: 'white' as const, kind });
const black = (kind: PieceKind) => ({ color: 'black' as const, kind });
const kings = { a1: white('king'), h8: black('king') };
const replay = (state: GameState, action: Action) => {
  const packet = decodeTurn(encodeTurn({ type: 'accepted', generation: 1, ply: state.sequence + 1, action, rolls: [] }));
  assert.equal(packet.type, 'accepted');
  return replayTurn(state, packet, { color: null, drawEvery: 5 });
};

test('Piggyback promotes the recipient in place and merges only an adjacent friendly pawn', () => {
  const pieces = { ...kings, d4: { ...white('pawn'), isZombie: true, isKing: true }, e5: white('pawn'), c4: black('pawn'), f4: white('pawn') };
  const start = createPosition(pieces, { hands: { white: [piggybackCard] } });
  const action = { type: 'playCard', card: piggybackCard, target: 'd4', choices: ['e5'] } as const;
  assert.throws(() => applyAction(start, { ...action, choices: ['c4'] }), /Illegal action/);
  assert.throws(() => applyAction(start, { ...action, choices: ['f4'] }), /Illegal action/);
  const next = applyAction(start, action);
  const knight = pieceAt(next, 'd4');
  assert.equal(knight?.kind, 'knight');
  assert.equal(knight?.id, pieceAt(start, 'd4')?.id);
  assert.equal(knight?.isZombie, true);
  assert.equal(knight?.isKing, true);
  assert.equal(pieceAt(next, 'e5'), null);
  assert.equal(next.graveyards.white.pawn, 1);
  assert.deepEqual(replay(createPosition(pieces), action).board.at('d4'), knight);
});

test('Timeway Aid is only playable on empty squares of the caster’s two starting ranks', () => {
  const hands = { white: [timewayAidCard], black: [timewayAidCard] };
  const targets = (state: GameState) => legalActions(state).flatMap(action =>
    action.type === 'playCard' && action.card === timewayAidCard ? [action.target] : []);
  assert.deepEqual(targets(createGame(hands)), []);
  for (const [turn, back, pawns, middle, abroad] of [
    ['white', 'b1', 'b2', 'b3', 'b8'],
    ['black', 'b8', 'b7', 'b6', 'b1'],
  ] as const) {
    const start = createPosition(kings, { turn, hands });
    assert.equal(targets(start).length, 15);
    assert.ok(targets(start).includes(back));
    assert.ok(targets(start).includes(pawns));
    for (const target of [middle, abroad]) {
      assert.throws(() => applyAction(start, { type: 'playCard', card: timewayAidCard, target }), /Illegal action/);
    }
    const next = applyAction(start, { type: 'playCard', card: timewayAidCard, target: back });
    assert.equal(pieceAt(next, back)?.color, turn);
  }
});

test('Timeway Aid returns the same queen after five more completed turns without adding it to the graveyard', () => {
  const start = createPosition(kings, { hands: { white: [timewayAidCard] } });
  const cast = { type: 'playCard', card: timewayAidCard, target: 'd2' } as const;
  assert.throws(() => applyAction(start, { ...cast, target: 'a1' }), /Illegal action/);
  const loan = applyAction(start, cast);
  const queen = pieceAt(loan, 'd2');
  assert.equal(queen?.kind, 'queen');
  assert.equal(timewayDeadline(loan.scheduledEffects, queen!.id), loan.ply + 5);
  let state = replay(createPosition(kings), cast);
  state = replay(state, { type: 'move', from: 'h8', to: 'h7' });
  state = replay(state, { type: 'move', from: 'd2', to: 'e2' });
  assert.equal(pieceAt(state, 'e2')?.id, queen?.id);
  state = replay(state, { type: 'move', from: 'h7', to: 'h8' });
  state = replay(state, { type: 'move', from: 'a1', to: 'a2' });
  assert.equal(pieceAt(state, 'e2')?.id, queen?.id);
  state = replay(state, { type: 'move', from: 'h8', to: 'h7' });
  assert.equal(pieceAt(state, 'e2'), null);
  assert.equal(state.graveyards.white.queen, undefined);
  assert.equal(state.effectBursts.length, 0);
  assert.equal(timewayDeadline(state.scheduledEffects, queen!.id), undefined);
});

test('overlapping Timeway Aid copies keep independent queens and deadlines', () => {
  let state = createPosition(kings);
  state = replay(state, { type: 'playCard', card: timewayAidCard, target: 'd2' });
  const whiteQueen = pieceAt(state, 'd2')!;
  state = replay(state, { type: 'playCard', card: timewayAidCard, target: 'g8' });
  const blackQueen = pieceAt(state, 'g8')!;
  assert.notEqual(whiteQueen.id, blackQueen.id);
  assert.equal(timewayDeadline(state.scheduledEffects, whiteQueen.id), 6);
  assert.equal(timewayDeadline(state.scheduledEffects, blackQueen.id), 7);
  state = replay(state, { type: 'move', from: 'd2', to: 'd3' });
  state = replay(state, { type: 'move', from: 'g8', to: 'f8' });
  state = replay(state, { type: 'move', from: 'a1', to: 'a2' });
  assert.equal(state.board.squareOf(whiteQueen.id), 'd3');
  state = replay(state, { type: 'move', from: 'h8', to: 'g7' });
  assert.equal(state.board.squareOf(whiteQueen.id), undefined);
  assert.equal(state.board.squareOf(blackQueen.id), 'f8');
  state = replay(state, { type: 'move', from: 'a2', to: 'b2' });
  assert.equal(state.board.squareOf(blackQueen.id), undefined);
  assert.deepEqual(state.graveyards, createPosition(kings).graveyards);
});

test('a lost future queen causes a blast in the densest 3×3 window while sparing the last king', () => {
  const start = createPosition({
    ...kings, b1: white('rook'), a2: white('bishop'), b2: white('pawn'), c2: white('knight'),
    c3: black('pawn'), g2: white('pawn'), e8: black('rook'),
  });
  const actions: readonly Action[] = [
    { type: 'playCard', card: timewayAidCard, target: 'e2' },
    { type: 'move', from: 'e8', to: 'e2' },
    { type: 'move', from: 'g2', to: 'g3' },
    { type: 'move', from: 'h8', to: 'h7' },
    { type: 'move', from: 'g3', to: 'g4' },
    { type: 'move', from: 'h7', to: 'h8' },
  ];
  const next = actions.reduce((state, action) => {
    assert.equal(state.effectBursts.length, 0);
    return replay(state, action);
  }, start);
  assert.equal(next.effectBursts.length, 1);
  const [blast] = next.effectBursts;
  assert.equal(blast.effect, timewayAidCard);
  assert.deepEqual(next.effectRemovals.map(event => event.square).sort(), ['a2', 'b1', 'b2', 'c2']);
  for (const square of ['a1', 'c3', 'e2', 'g4', 'h8'] as const) assert.ok(blast.after.at(square));
  assert.equal(next.graveyards.white.queen, 1);
  assert.equal(next.graveyards.white.rook, 1);
  assert.equal(next.graveyards.white.bishop, 1);
  assert.equal(next.graveyards.white.knight, 1);
  assert.equal(next.graveyards.white.pawn, 1);
  assert.equal(gameStatus(next).type, 'playing');
  assert.ok(legalActions(next).length);
});
