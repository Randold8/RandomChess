import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  actualZombiesCard, applyAction, boardRotationCard, charlieHorseCard, charlieHorseCasters, chessdleCard,
  createPosition, CrownedJumper, gameStatus, ilVaticanoCard, isInCheck, jailCard, Jumper, kingMeCard,
  legalActions, paintTheRosesCard, pieceAt, preciousSilverCard, squareAt, suddenlyBishopCard,
  throughTheLookingGlassCard, ultimatumCard, ultimatumStrikeRay, vowOfAbsolutionCard, YellowKing,
} from '../src/engine.ts';
import type { Action, CardAction, GameState, PieceKind, Square } from '../src/engine.ts';
import { gameCards, replayTurn } from '../src/multiplayer/game.ts';
import { decodeTurn, encodeTurn } from '../src/multiplayer/packets.ts';
import { advanceKnightAppearances, knightRoute } from '../ui/knight-motion.ts';
import { pieceProfile } from '../ui/piece-profile.ts';
import { buildStrikeLeg, buildTravelLegs, flatTravelKeyframes, sampleLeg, sampleLegIntervals } from '../ui/wrap-motion.ts';

const white = (kind: PieceKind) => ({ color: 'white' as const, kind });
const black = (kind: PieceKind) => ({ color: 'black' as const, kind });

function move(state: GameState, from: Square, to: Square): GameState {
  return applyAction(state, { type: 'move', from, to });
}

function cardActions(state: GameState, card: string): CardAction[] {
  return legalActions(state).filter((action): action is CardAction => action.type === 'playCard' && action.card === card);
}

test('Il Vaticano swaps two friendly bishops across two adjacent non-king enemies and destroys both', () => {
  const state = createPosition({
    e1: white('king'), h8: black('king'),
    b4: white('bishop'), c4: black('rook'), d4: black('knight'), e4: white('bishop'),
    g2: white('bishop'), g3: black('pawn'), g4: black('queen'), g5: white('bishop'),
  }, { hands: { white: [ilVaticanoCard, vowOfAbsolutionCard] } });

  const b4Id = pieceAt(state, 'b4')!.id;
  const e4Id = pieceAt(state, 'e4')!.id;
  const actions = cardActions(state, ilVaticanoCard);
  assert.deepEqual(
    actions.map(action => [action.target, action.choices]),
    [
      ['g2', ['g5']],
      ['b4', ['e4']],
      ['e4', ['b4']],
      ['g5', ['g2']],
    ],
  );

  const after = applyAction(state, { type: 'playCard', card: ilVaticanoCard, target: 'b4', choices: ['e4'] });
  assert.equal(pieceAt(after, 'b4')?.id, e4Id);
  assert.equal(pieceAt(after, 'e4')?.id, b4Id);
  assert.equal(pieceAt(after, 'c4'), null);
  assert.equal(pieceAt(after, 'd4'), null);
  assert.equal(after.graveyards.black.rook, 1);
  assert.equal(after.graveyards.black.knight, 1);
  assert.equal(after.turn, 'black');
});

test('Il Vaticano rejects kings, friendly blockers, impassable terrain, and Vow of Absolution bishops', () => {
  const invalid = createPosition({
    e1: white('king'),
    // Enemy king in the middle:
    b2: white('bishop'), c2: black('king'), d2: black('pawn'), e2: white('bishop'),
    // Friendly piece in the middle:
    b3: white('bishop'), c3: white('pawn'), d3: black('pawn'), e3: white('bishop'),
    // Raised tile blocking travel from normal height:
    b5: white('bishop'), c5: black('pawn'), d5: black('pawn'), e5: white('bishop'),
    // Only one enemy between bishops:
    b6: white('bishop'), c6: black('pawn'), d6: white('bishop'),
  }, {
    terrain: { c5: 'raised' },
    hands: { white: [ilVaticanoCard] },
  });
  assert.deepEqual(cardActions(invalid, ilVaticanoCard), []);

  for (const terrain of [{ b4: 'lowered' }, { e4: 'lowered' }, { b4: 'raised' }, { e4: 'raised' }] as const) {
    const uneven = createPosition({
      e1: white('king'), h8: black('king'),
      b4: white('bishop'), c4: black('pawn'), d4: black('pawn'), e4: white('bishop'),
    }, { terrain, hands: { white: [ilVaticanoCard] } });
    assert.deepEqual(cardActions(uneven, ilVaticanoCard), [], JSON.stringify(terrain));
  }

  // A bishop under Vow of Absolution cannot capture via Il Vaticano.
  let vowed = createPosition({
    e1: white('king'), h8: black('king'),
    b4: white('bishop'), c4: black('pawn'), d4: black('pawn'), e4: white('bishop'),
  }, { hands: { white: [vowOfAbsolutionCard, ilVaticanoCard] } });
  vowed = applyAction(vowed, { type: 'playCard', card: vowOfAbsolutionCard, target: 'b4' });
  vowed = move(vowed, 'h8', 'g8');
  assert.deepEqual(cardActions(vowed, ilVaticanoCard), []);
});

test('Il Vaticano removes zombie bishops after the swap and credits all four losses', () => {
  const zombie = { ...white('bishop'), isZombie: true };
  const state = createPosition({
    e1: white('king'), h8: black('king'), b4: zombie, c4: black('rook'), d4: black('pawn'), e4: zombie,
  }, { hands: { white: [ilVaticanoCard] } });
  const after = applyAction(state, { type: 'playCard', card: ilVaticanoCard, target: 'b4', choices: ['e4'] });
  assert.ok((['b4', 'c4', 'd4', 'e4'] as const).every(square => pieceAt(after, square) === null));
  assert.equal(after.graveyards.white.bishop, 2);
  assert.equal(after.graveyards.black.rook, 1);
  assert.equal(after.graveyards.black.pawn, 1);
  assert.deepEqual(after.effectRemovals.map(({ effect, square, piece }) => [effect, square, piece.id]), [
    [ilVaticanoCard, 'c4', 'piece-c4'], [ilVaticanoCard, 'd4', 'piece-d4'],
    ['zombieCapture', 'e4', 'piece-b4'], ['zombieCapture', 'b4', 'piece-e4'],
  ]);
});

test('King Me! crowns uncrowned or crowned friendly jumpers and grants king status', () => {
  const state = createPosition({
    e1: white('king'), h8: black('king'),
    c3: white('jumper'), f4: white('crownedJumper'), d6: black('jumper'),
  }, { hands: { white: [kingMeCard, kingMeCard] } });

  assert.deepEqual(cardActions(state, kingMeCard).map(action => action.target), ['c3', 'f4']);

  const crownedId = pieceAt(state, 'c3')!.id;
  let next = applyAction(state, { type: 'playCard', card: kingMeCard, target: 'c3' });
  const royal = pieceAt(next, 'c3');
  assert.ok(royal instanceof CrownedJumper);
  assert.equal(royal.kind, 'crownedJumper');
  assert.equal(royal.isKing, true);
  assert.equal(royal.id, crownedId);
  assert.deepEqual([...next.board.kingSquares('white')].sort(), ['c3', 'e1']);

  next = move(next, 'h8', 'g8');
  // Already-royal c3 cannot be targeted again, while non-royal crownedJumper f4 can.
  assert.deepEqual(cardActions(next, kingMeCard).map(action => action.target), ['f4']);
  next = applyAction(next, { type: 'playCard', card: kingMeCard, target: 'f4' });
  assert.equal(pieceAt(next, 'f4')?.isKing, true);
  assert.equal(pieceAt(next, 'f4')?.kind, 'crownedJumper');
});

test('King Me! keeps a jumper’s identity, zombie status, and move history', () => {
  let state = createPosition({
    e1: white('king'), h8: black('king'), c3: { ...white('jumper'), isZombie: true },
  }, { hands: { white: [kingMeCard] } });
  const id = pieceAt(state, 'c3')!.id;
  state = move(state, 'c3', 'b4');
  state = move(state, 'h8', 'g8');
  const crowned = applyAction(state, { type: 'playCard', card: kingMeCard, target: 'b4' });
  const jumper = pieceAt(crowned, 'b4')!;
  assert.equal(jumper.id, id);
  assert.equal(jumper.isKing, true);
  assert.equal(jumper.isZombie, true);
  assert.equal(crowned.board.hasTakenTurn(id), true);
});

test('Suddenly Bishop only targets threatened friendly pawns and can rescue a checked king', () => {
  const calm = createPosition({
    e1: white('king'), h8: black('king'),
    d4: white('pawn'), a7: black('pawn'),
  }, { hands: { white: [suddenlyBishopCard] } });
  assert.deepEqual(cardActions(calm, suddenlyBishopCard), []);

  // Smothered rook check on e1 where a threatened pawn on d2 can summon a bishop onto e2 to block check.
  const rescate = createPosition({
    e1: white('king'), d1: white('rook'), f1: white('rook'), d2: white('pawn'), f2: white('pawn'),
    e8: black('rook'), b4: black('bishop'), h8: black('king'),
  }, { turn: 'black', hands: { white: [suddenlyBishopCard] } });

  const checked = move(rescate, 'h8', 'g8');
  assert.deepEqual(gameStatus(checked), { type: 'playing', inCheck: true });

  // Without Suddenly Bishop in hand, White would be checkmated.
  assert.deepEqual(gameStatus({ ...checked, hands: { white: [], black: [] } }), { type: 'checkmate', winner: 'black' });

  const escapes = cardActions(checked, suddenlyBishopCard);
  assert.ok(escapes.some(action => action.target === 'd2' && action.choices?.[0] === 'e2'));

  const saved = applyAction(checked, { type: 'playCard', card: suddenlyBishopCard, target: 'd2', choices: ['e2'] });
  assert.equal(pieceAt(saved, 'e2')?.kind, 'bishop');
  assert.equal(pieceAt(saved, 'e2')?.color, 'white');
  assert.equal(isInCheck(saved, 'white'), false);
  assert.deepEqual(gameStatus(saved), { type: 'playing', inCheck: false });
});

test('Through the Looking-Glass wraps the board edges strictly for the player who played it', () => {
  let state = createPosition({
    e1: white('king'), e8: black('king'),
    a4: white('rook'), b4: white('pawn'), a3: white('knight'), h5: white('pawn'),
    a6: black('rook'), b6: black('pawn'), h3: black('knight'), a5: black('pawn'),
  }, { hands: { white: [throughTheLookingGlassCard], black: [throughTheLookingGlassCard] } });

  state = applyAction(state, { type: 'playCard', card: throughTheLookingGlassCard });
  assert.deepEqual(state.playerEffects.white, [throughTheLookingGlassCard]);
  assert.deepEqual(state.playerEffects.black, []);

  // Black has NOT played Through the Looking-Glass: Black's rook on a6, knight on h3, and pawn on a5 cannot wrap.
  const blackTargets = legalActions(state);
  assert.equal(blackTargets.some(action => action.type === 'move' && action.from === 'a6' && action.to === 'h6'), false);
  assert.equal(blackTargets.some(action => action.type === 'move' && action.from === 'h3' && (action.to === 'a5' || action.to === 'b4')), false);
  assert.equal(blackTargets.some(action => action.type === 'move' && action.from === 'a5' && action.to === 'h4'), false);

  // Black makes a normal move; now White CAN wrap with rook, knight, and pawn!
  state = move(state, 'e8', 'd8');
  const whiteMoves = legalActions(state);
  // White rook on a4 wraps left to h4, g4, ... b4 without revisiting a4 or duplicating squares.
  const rookMoves = whiteMoves.filter(action => action.type === 'move' && action.from === 'a4');
  const rookDestinations = rookMoves.map(action => action.type === 'move' ? action.to : '');
  assert.equal(new Set(rookDestinations).size, rookDestinations.length);
  assert.equal(rookDestinations.includes('a4'), false);
  assert.ok(rookDestinations.includes('h4'));
  // White knight on a3 wraps left to g4, g2, h5(blocked by friendly pawn), h1.
  assert.ok(whiteMoves.some(action => action.type === 'move' && action.from === 'a3' && action.to === 'g4'));
  assert.ok(whiteMoves.some(action => action.type === 'move' && action.from === 'a3' && action.to === 'h1'));
  // White pawn on h5 attacks wrapped a6!
  assert.ok(whiteMoves.some(action => action.type === 'move' && action.from === 'h5' && action.to === 'a6'));

  // White rook moves to a8, giving wrapped check to Black's king on d8? Wait: b8..c8 is direct, let's test wrapped check across h8!
  const wrappedCheck = createPosition({
    e1: white('king'), h8: black('king'), g8: black('pawn'),
    b8: white('rook'),
  }, {
    playerEffects: { white: [throughTheLookingGlassCard] },
    turn: 'black',
  });
  // White rook on b8 wraps left through a8 -> h8, putting Black's king on h8 in check despite g8 blocker!
  assert.equal(isInCheck(wrappedCheck, 'black'), true);

  // Reverse colors without Black having Looking-Glass: Black rook on b8 does NOT check White king on h8!
  const noEnemyWrapCheck = createPosition({
    h8: white('king'), g8: white('pawn'),
    e1: black('king'), b8: black('rook'),
  }, {
    playerEffects: { white: [throughTheLookingGlassCard] },
    turn: 'white',
  });
  assert.equal(isInCheck(noEnemyWrapCheck, 'white'), false);
});

test('Through the Looking-Glass supports wrapped en passant, Il Vaticano, Ultimatum, CrownedJumper dedup, and keeps Jail isolated', () => {
  // Wrapped en passant: White pawn on h5 captures Black pawn double-stepping a7 -> a5.
  let epState = createPosition({
    e1: white('king'), e8: black('king'),
    h5: white('pawn'), a7: black('pawn'),
  }, {
    turn: 'black',
    playerEffects: { white: [throughTheLookingGlassCard] },
  });
  epState = move(epState, 'a7', 'a5');
  assert.equal(epState.enPassant, 'a6');
  epState = move(epState, 'h5', 'a6');
  assert.equal(pieceAt(epState, 'a6')?.color, 'white');
  assert.equal(pieceAt(epState, 'a5'), null);

  // Wrapped Il Vaticano: bishops on g4 and b4 swap across enemies on h4 and a4.
  const vaticanoWrap = createPosition({
    e1: white('king'), e8: black('king'),
    g4: white('bishop'), h4: black('rook'), a4: black('knight'), b4: white('bishop'),
  }, {
    playerEffects: { white: [throughTheLookingGlassCard] },
    hands: { white: [ilVaticanoCard] },
  });
  const afterVaticano = applyAction(vaticanoWrap, { type: 'playCard', card: ilVaticanoCard, target: 'g4', choices: ['b4'] });
  assert.equal(pieceAt(afterVaticano, 'h4'), null);
  assert.equal(pieceAt(afterVaticano, 'a4'), null);
  assert.equal(pieceAt(afterVaticano, 'g4')?.kind, 'bishop');
  assert.equal(pieceAt(afterVaticano, 'b4')?.kind, 'bishop');

  // Wrapped Ultimatum: queen on a4 aims left to h4 and strikes enemy rook on g4 after White's next turn.
  let ultimatumWrap = createPosition({
    e1: white('king'), e8: black('king'),
    a4: white('queen'), g4: black('rook'), b4: white('pawn'),
  }, {
    playerEffects: { white: [throughTheLookingGlassCard] },
    hands: { white: [ultimatumCard] },
  });
  ultimatumWrap = applyAction(ultimatumWrap, { type: 'playCard', card: ultimatumCard, target: 'a4', choices: ['h4'] });
  ultimatumWrap = move(ultimatumWrap, 'e8', 'd8');
  ultimatumWrap = move(ultimatumWrap, 'e1', 'f1');
  assert.equal(pieceAt(ultimatumWrap, 'g4')?.kind, 'queen');
  assert.equal(pieceAt(ultimatumWrap, 'g4')?.color, 'white');

  // CrownedJumper on d1 with Looking-Glass reaches h5 in 4 steps both NE and NW without emitting duplicate actions.
  const cylinderJumper = createPosition({
    e1: white('king'), e8: black('king'),
    d1: white('crownedJumper'),
  }, {
    playerEffects: { white: [throughTheLookingGlassCard] },
  });
  const h5Moves = legalActions(cylinderJumper).filter(a => a.type === 'move' && a.from === 'd1' && a.to === 'h5');
  assert.equal(h5Moves.length, 1);

  // Isolated 1-tile Jail island does not wrap into the main board.
  let jailed = createPosition({
    e1: white('king'), e8: black('king'),
    d4: white('rook'),
  }, {
    playerEffects: { white: [throughTheLookingGlassCard] },
    hands: { white: [jailCard] },
  });
  jailed = applyAction(jailed, { type: 'playCard', card: jailCard, target: 'd4' });
  jailed = move(jailed, 'e8', 'd8');
  const jailSquare = squareAt(9, 4);
  assert.equal(pieceAt(jailed, jailSquare)?.kind, 'rook');
  assert.equal(legalActions(jailed).some(action => 'from' in action && action.from === jailSquare), false);
});

test('Through the Looking-Glass continues wrapping left-to-right relative to the viewer after Three-Ring Circus rotation', () => {
  let rotated = createPosition({
    e1: white('king'), e8: black('king'),
    a4: white('rook'),
  }, {
    playerEffects: { white: [throughTheLookingGlassCard] },
    hands: { white: [boardRotationCard] },
  });
  // Rotate 90° clockwise: a4 rotates to d8 (file 3, rank 7); horizontal move wraps around rank 8.
  rotated = applyAction(rotated, { type: 'playCard', card: boardRotationCard, endRotation: 1 });
  assert.equal(pieceAt(rotated, 'd8')?.kind, 'rook');
  rotated = move(rotated, 'h4', 'g3');
  rotated = applyAction(rotated, { type: 'rotateBoard', direction: 1 });
  assert.equal(pieceAt(rotated, 'h5')?.kind, 'rook');
  // Put a blocker on g5? No, from h5 moving right (+1, 0) wraps directly to a5!
  assert.ok(legalActions(rotated).some(action => action.type === 'move' && action.from === 'h5' && action.to === 'a5'));
});

test('Looking-Glass wraps outward at an uneven edge without turning an inward step into a wrap', () => {
  const a9 = squareAt(0, 8);
  const b9 = squareAt(1, 8);
  const state = createPosition({ e1: white('king'), d6: black('king'), h8: white('bishop') }, {
    extraTiles: [a9, b9], playerEffects: { white: [throughTheLookingGlassCard] },
  });
  const view = state.rules.boardFor(state.board, 'white', state.playerEffects);
  assert.equal(view.offset('h8', -1, 1), undefined);
  assert.equal(view.offset('h8', 1, 1), a9);
  assert.equal(view.offset('g8', 1, 1), undefined);
});

test('Looking-Glass does not animate a Jail relocation as a seam crossing', () => {
  const state = createPosition({
    e1: white('king'), h8: black('king'), a4: white('bishop'),
  }, { playerEffects: { white: [throughTheLookingGlassCard] } });
  const view = state.rules.boardFor(state.board, 'white', state.playerEffects);
  const [leg] = buildTravelLegs(view, pieceAt(state, 'a4')!, ['a4', squareAt(9, 4)], () => 0, { card: jailCard });
  assert.deepEqual(leg.segments.map(segment => [segment.from.file, segment.to.file]), [[0, 9]]);
});

test('Looking-Glass uses the same capture route for commands, threats, and wrapped jumper animation', () => {
  const state = createPosition({
    h1: white('king'), c4: black('king'), f1: white('crownedJumper'), a4: black('pawn'),
  }, {
    terrain: { b5: 'lowered', a6: 'raised', c6: 'raised' }, playerEffects: { white: [throughTheLookingGlassCard] },
  });
  const piece = pieceAt(state, 'f1') as CrownedJumper;
  const view = state.rules.boardFor(state.board, 'white', state.playerEffects);
  assert.deepEqual(piece.jumpCaptures(view, 'f1', ['b5']), ['a4']);
  assert.equal(isInCheck(state, 'black'), false);
  const [leg] = buildTravelLegs(view, piece, ['f1', 'b5'], () => 0, { jump: true });
  assert.deepEqual(leg.segments.map(segment => [segment.from.file, segment.to.file]), [[5, 7.5], [-0.5, 1]]);
  const next = applyAction(state, { type: 'jump', from: 'f1', path: ['b5'] });
  assert.equal(pieceAt(next, 'a4'), null);
  assert.equal(pieceAt(next, 'c4')?.kind, 'king');
});

test('Suddenly Bishop can target a pawn threatened by a Yellow King and summon across the seam', () => {
  const state = createPosition({
    e1: white('king'), e8: black('king'), a4: white('pawn'), a5: new YellowKing('yellow', 'black'),
  }, { hands: { white: [suddenlyBishopCard] }, playerEffects: { white: [throughTheLookingGlassCard] } });
  const next = applyAction(state, { type: 'playCard', card: suddenlyBishopCard, target: 'a4', choices: ['h4'] });
  assert.equal(pieceAt(next, 'h4')?.kind, 'bishop');
  assert.equal(pieceAt(next, 'a4')?.kind, 'pawn');
});

test('Charlie horse can prevent checkmate and replays the same move with private hands', () => {
  const pieces = {
    h1: white('king'), g2: white('pawn'), a8: black('king'), g3: black('queen'), f2: black('bishop'), f8: black('rook'),
    f5: { ...black('knight'), effects: [{ kind: charlieHorseCard, data: 'white' }] },
  };
  const action = { type: 'move', from: 'f8', to: 'h8' } as const;
  const unmarked = createPosition({ ...pieces, f5: black('knight') }, { turn: 'black' });
  assert.deepEqual(gameStatus(applyAction(unmarked, action)), { type: 'checkmate', winner: 'black' });
  const hidden = createPosition(pieces, { turn: 'black', hands: { white: [suddenlyBishopCard] } });
  const roll = 0.2;
  const after = applyAction(hidden, action, () => roll);
  const spectator = createPosition(pieces, { turn: 'black' });
  const replayed = replayTurn(spectator, { type: 'accepted', generation: 1, ply: 1, action, rolls: [roll] },
    { color: null, drawEvery: 5 });
  assert.equal(after.effectMoves[0]?.to, 'h6');
  assert.equal(replayed.effectMoves[0]?.to, 'h6');
  assert.deepEqual(gameStatus(replayed), { type: 'playing', inCheck: false });
});

test('Charlie horse waits for the incoming player’s queued promotions and then moves once', () => {
  const state = createPosition({
    e1: white('king'), e8: black('king'), a7: white('pawn'),
    b1: { ...white('knight'), effects: [{ kind: charlieHorseCard, data: 'white' }] },
  }, { turn: 'black', hands: { black: ['telekinesis'] } });
  const queued = applyAction(state, { type: 'playCard', card: 'telekinesis', target: 'a7', choices: ['a8'] },
    () => assert.fail('Charlie horse rolled before promotion'));
  assert.equal(queued.effectMoves.length, 0);
  let rolls = 0;
  const promoted = applyAction(queued, { type: 'promote', square: 'a8', promotion: 'bishop' }, () => {
    rolls++;
    return 0;
  });
  assert.equal(rolls, 1);
  assert.equal(promoted.effectMoves[0]?.before.at('a8')?.kind, 'bishop');
  assert.equal(promoted.turn, 'white');
  assert.equal(promoted.ply, queued.ply);
});

test('Charlie horse! marks friendly or enemy knights and fires randomly at the start of the caster’s turn', () => {
  let state = createPosition({
    e1: white('king'), e8: black('king'),
    b1: white('knight'), g8: black('knight'),
  }, {
    hands: { white: [charlieHorseCard, charlieHorseCard], black: [charlieHorseCard] },
  });

  // Both friendly and enemy knights are valid targets.
  assert.deepEqual(cardActions(state, charlieHorseCard).map(action => action.target), ['b1', 'g8']);

  // White marks Black's knight on g8.
  state = applyAction(state, { type: 'playCard', card: charlieHorseCard, target: 'g8' }, () => 0);
  // Does NOT move immediately when Black's turn starts!
  assert.equal(pieceAt(state, 'g8')?.kind, 'knight');
  assert.deepEqual(charlieHorseCasters(pieceAt(state, 'g8')!), ['white']);
  assert.equal(state.effectMoves.length, 0);

  // Black CAN also mark the same knight on g8 for Black's own turn starts!
  assert.ok(cardActions(state, charlieHorseCard).some(action => action.target === 'g8'));
  // Instead, Black plays a king move, ending Black's turn and starting White's turn -> g8 knight jumps randomly!
  const rolls: number[] = [];
  state = applyAction(state, { type: 'move', from: 'e8', to: 'd8' }, () => {
    rolls.push(0.99);
    return 0.99;
  });
  assert.equal(state.turn, 'white');
  assert.equal(rolls.length, 1);
  assert.equal(pieceAt(state, 'g8'), null);
  const charlieEvents = state.effectMoves.filter(event => event.effect === charlieHorseCard);
  assert.equal(charlieEvents.length, 1);
  assert.equal(charlieEvents[0].from, 'g8');
  const landed = charlieEvents[0].to;
  assert.equal(pieceAt(state, landed)?.kind, 'knight');
  assert.equal(pieceAt(state, landed)?.color, 'black');

  // White still gets their full regular turn, and cannot mark the already-White-marked knight a second time.
  assert.deepEqual(cardActions(state, charlieHorseCard).map(action => action.target), ['b1']);
});

test('Charlie horse! skips pinned knights without rolling RNG and resolves after Chessdle rounds', () => {
  // White knight on e2 is pinned to White king on e1 by Black rook on e8.
  let pinned = createPosition({
    e1: white('king'), e2: white('knight'),
    e8: black('rook'), h8: black('king'),
  }, {
    hands: { white: [charlieHorseCard], black: [chessdleCard] },
  });
  pinned = applyAction(pinned, { type: 'playCard', card: charlieHorseCard, target: 'e2' });
  let rollCount = 0;
  pinned = applyAction(pinned, { type: 'move', from: 'h8', to: 'g8' }, () => {
    rollCount++;
    return 0.5;
  });
  assert.equal(rollCount, 0);
  assert.equal(pieceAt(pinned, 'e2')?.kind, 'knight');
  assert.equal(pinned.effectMoves.length, 0);

  // Unpin the knight by challenging Black's rook on e8? Wait: Black challenges White's rook on a1 via Chessdle;
  // Charlie horse waits until resolveChessdle finishes and White's turn actually starts!
  let withChessdle = createPosition({
    e1: white('king'), b1: white('knight'), a1: white('rook'),
    h8: black('king'),
  }, {
    hands: { white: [charlieHorseCard], black: [chessdleCard] },
  });
  withChessdle = applyAction(withChessdle, { type: 'playCard', card: charlieHorseCard, target: 'b1' });
  withChessdle = applyAction(withChessdle, { type: 'playCard', card: chessdleCard, target: 'a1' });
  // Paused in Chessdle: White's turn hasn't started yet, so b1 hasn't jumped.
  assert.equal(pieceAt(withChessdle, 'b1')?.kind, 'knight');
  assert.equal(withChessdle.effectMoves.length, 0);

  withChessdle = applyAction(withChessdle, { type: 'resolveChessdle', won: true }, () => 0);
  assert.equal(withChessdle.turn, 'white');
  assert.equal(pieceAt(withChessdle, 'b1'), null);
  assert.equal(withChessdle.effectMoves.filter(e => e.effect === charlieHorseCard).length, 1);
});

test('all five new cards round-trip through binary packets, replay deterministically, and surface UI profiles', () => {
  assert.equal(gameCards.length, 36);
  const actions: Action[] = [
    { type: 'playCard', card: ilVaticanoCard, target: 'b4', choices: ['e4'] },
    { type: 'playCard', card: kingMeCard, target: 'c3' },
    { type: 'playCard', card: suddenlyBishopCard, target: 'd2', choices: ['e2'] },
    { type: 'playCard', card: throughTheLookingGlassCard },
    { type: 'playCard', card: charlieHorseCard, target: 'g8' },
  ];
  for (const action of actions) {
    const packet = { type: 'command', generation: 2, ply: 7, action } as const;
    assert.deepEqual(decodeTurn(encodeTurn(packet)), packet);
  }

  // Deterministic replay of Charlie horse! via AcceptedPacket.rolls + knight heading updates + pieceProfile statuses.
  const start = createPosition({
    e1: white('king'), e8: black('king'),
    a3: white('knight'),
  }, {
    playerEffects: { white: [throughTheLookingGlassCard] },
    hands: { white: [charlieHorseCard], black: [] },
  });
  const marked = applyAction(start, { type: 'playCard', card: charlieHorseCard, target: 'a3' });
  const profile = pieceProfile(marked, 'a3', pieceAt(marked, 'a3')!, square => square);
  assert.ok(profile.statuses.some(line => line.includes('Charlie horse!') && line.includes('White’s turn')));
  assert.ok(profile.statuses.some(line => line.includes('Through the Looking-Glass')));

  const rolls: number[] = [];
  const blackMove: Action = { type: 'move', from: 'e8', to: 'd8' };
  const live = applyAction(marked, blackMove, () => {
    const sample = 0.99; // last knight move for a3 with Looking-Glass wraps left: (-2, -1) -> g2!
    rolls.push(sample);
    return sample;
  });
  const packet = decodeTurn(encodeTurn({
    type: 'accepted', generation: 0, ply: live.sequence, action: blackMove, rolls,
  }));
  assert.equal(packet.type, 'accepted');
  const replayed = replayTurn(marked, packet);
  assert.deepEqual([...replayed.board.entries()], [...live.board.entries()]);
  assert.equal(pieceAt(replayed, 'g2')?.kind, 'knight');

  const appearances = advanceKnightAppearances(new Map(), marked.board, blackMove, live);
  assert.notEqual(appearances.get(pieceAt(live, 'g2')!.id)?.heading, undefined);
});

test('zombie Charlie horse self-destructs on capture and UI TypeScript assets link all runtime imports', async () => {
  const { stripTypeScriptTypes } = await import('node:module');
  const { readdirSync, readFileSync } = await import('node:fs');
  const serverSource = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
  const strippedUi = new Map<string, { code: string; exports: Set<string> }>();
  for (const entry of readdirSync(new URL('../ui/', import.meta.url))) {
    if (!entry.endsWith('.ts')) continue;
    assert.ok(serverSource.includes(`'/ui/${entry}'`), `server.mjs is missing asset route for /ui/${entry}`);
    const fileUrl = new URL('../ui/' + entry, import.meta.url);
    const code = stripTypeScriptTypes(readFileSync(fileUrl, 'utf8'));
    assert.ok(code.length > 0);
    const exports = new Set<string>();
    for (const m of code.matchAll(/\bexport\s+(?:async\s+)?(?:function\s*\*?|const|let|var|class)\s+([A-Za-z0-9_$]+)/g)) {
      exports.add(m[1]);
    }
    for (const m of code.matchAll(/\bexport\s*\{([^}]*)\}/g)) {
      for (const part of m[1].split(',')) {
        const alias = part.trim().split(/\s+as\s+/).pop()?.trim();
        if (alias) exports.add(alias);
      }
    }
    strippedUi.set('./' + entry, { code, exports });
  }
  for (const [key, { code }] of strippedUi) {
    const entry = key.slice(2);
    const fileUrl = new URL('../ui/' + entry, import.meta.url);
    for (const match of code.matchAll(/\bimport\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)) {
      const names = match[1].split(',').map(part => part.trim().split(/\s+as\s+/)[0].trim()).filter(Boolean);
      const specifier = match[2];
      if (specifier.startsWith('../src/')) {
        const targetModule = await import(new URL(specifier, fileUrl).href);
        for (const name of names) {
          assert.ok(name in targetModule, `ui/${entry} imports missing export '${name}' from ${specifier}`);
        }
      } else if (specifier.startsWith('./')) {
        const targetUi = strippedUi.get(specifier);
        assert.ok(targetUi, `ui/${entry} imports missing UI module ${specifier}`);
        for (const name of names) {
          assert.ok(targetUi.exports.has(name), `ui/${entry} imports missing export '${name}' from ${specifier}`);
        }
      }
    }
  }

  // Zombie knight with Charlie horse captures an enemy piece at turn start and dies immediately.
  let state = createPosition({
    e1: white('king'), e8: black('king'),
    b1: { color: 'white', kind: 'knight', isZombie: true },
    c3: black('rook'),
  }, {
    terrain: { a3: 'raised', d2: 'raised' }, // b1 can jump over raised tiles? Wait: raised tiles require adjacent entry! So b1 CANNOT land on raised a3 or d2, leaving c3 as its ONLY legal move!
    hands: { white: [charlieHorseCard] },
  });
  state = applyAction(state, { type: 'playCard', card: charlieHorseCard, target: 'b1' });
  state = move(state, 'e8', 'd8');
  assert.equal(pieceAt(state, 'b1'), null);
  assert.equal(pieceAt(state, 'c3'), null);
  assert.equal(state.graveyards.black.rook, 1);
  assert.equal(state.graveyards.white.knight, 1);
});

test('wrapped moves, knight leaps, Il Vaticano swaps, and Ultimatum strikes exit the board edge and teleport across', () => {
  const flatHeight = () => 0;

  // 1. Wrapped rook slide a4 -> h4 exits at file -0.5 and enters at file +7.5 without crossing files 1..6.
  const rookState = createPosition({
    e1: white('king'), e8: black('king'),
    a4: white('rook'),
  }, { playerEffects: { white: [throughTheLookingGlassCard] } });
  const rookView = rookState.rules.boardFor(rookState.board, 'white', rookState.playerEffects);
  const [rookLeg] = buildTravelLegs(rookView, pieceAt(rookState, 'a4')!, ['a4', 'h4'], flatHeight);
  assert.equal(rookLeg.segments.length, 2);
  assert.deepEqual(
    rookLeg.segments.map(s => [s.from.file, s.to.file]),
    [[0, -0.5], [7.5, 7]],
  );
  for (let step = 0; step <= 20; step++) {
    const pos = sampleLeg(rookLeg, step / 20);
    assert.ok(pos.file <= 0 || pos.file >= 7, `expected wrapped position outside interior, got file=${pos.file}`);
  }
  // 2D keyframes also teleport at the exact same offset from -0.5 to 7.5 with zero interior frames.
  const flatFrames = flatTravelKeyframes([rookLeg], false);
  assert.ok(flatFrames.every(kf => kf.file <= 0 || kf.file >= 7));
  const exitIndex = flatFrames.findIndex(kf => kf.file === -0.5);
  assert.ok(exitIndex > 0);
  assert.equal(flatFrames[exitIndex + 1].file, 7.5);
  assert.equal(flatFrames[exitIndex + 1].offset, flatFrames[exitIndex].offset);

  // 2. Blocker-aware direction choice: a4 -> g4 wraps left when b4 is blocked, but slides directly right when h4 is blocked.
  const blockedRight = createPosition({
    e1: white('king'), e8: black('king'), a4: white('rook'), b4: white('pawn'),
  }, { playerEffects: { white: [throughTheLookingGlassCard] } });
  const [leftWrapLeg] = buildTravelLegs(
    blockedRight.rules.boardFor(blockedRight.board, 'white', blockedRight.playerEffects),
    pieceAt(blockedRight, 'a4')!, ['a4', 'g4'], flatHeight,
  );
  assert.deepEqual(leftWrapLeg.segments.map(s => [s.from.file, s.to.file]), [[0, -0.5], [7.5, 6]]);

  const blockedLeft = createPosition({
    e1: white('king'), e8: black('king'), a4: white('rook'), h4: white('pawn'),
  }, { playerEffects: { white: [throughTheLookingGlassCard] } });
  const [directRightLeg] = buildTravelLegs(
    blockedLeft.rules.boardFor(blockedLeft.board, 'white', blockedLeft.playerEffects),
    pieceAt(blockedLeft, 'a4')!, ['a4', 'g4'], flatHeight,
  );
  assert.deepEqual(directRightLeg.segments.map(s => [s.from.file, s.to.file]), [[0, 6]]);

  // 3. Wrapped knight L-moves: horizontal-first (a3 -> g4) wraps on leg 0; vertical-first (a3 -> h5) wraps on leg 1.
  const knightState = createPosition({
    e1: white('king'), e8: black('king'), a3: white('knight'),
  }, { playerEffects: { white: [throughTheLookingGlassCard] } });
  const knightView = knightState.rules.boardFor(knightState.board, 'white', knightState.playerEffects);
  const knight = pieceAt(knightState, 'a3')!;

  const horizRoute = knightRoute('a3', 'g4', knightView)!;
  assert.ok(horizRoute);
  assert.deepEqual(horizRoute.blockers, ['h3', 'g3']);
  const horizLegs = buildTravelLegs(knightView, knight, horizRoute.path, flatHeight, { knight: horizRoute });
  assert.deepEqual(horizLegs[0].segments.map(s => [s.from.file, s.to.file]), [[0, -0.5], [7.5, 6]]);
  assert.deepEqual(horizLegs[1].segments.map(s => [s.from.file, s.to.file, s.from.rank, s.to.rank]), [[6, 6, 2, 3]]);

  const vertRoute = knightRoute('a3', 'h5', knightView)!;
  assert.ok(vertRoute);
  const vertLegs = buildTravelLegs(knightView, knight, vertRoute.path, flatHeight, { knight: vertRoute });
  assert.deepEqual(vertLegs[0].segments.map(s => [s.from.file, s.to.file, s.from.rank, s.to.rank]), [[0, 0, 2, 4]]);
  assert.deepEqual(vertLegs[1].segments.map(s => [s.from.file, s.to.file]), [[0, -0.5], [7.5, 7]]);

  // 4. Wrapped Il Vaticano swap (g4 <-> b4 across h4, a4): g4 exits right (+7.5 -> -0.5 -> 1) and b4 exits left (-0.5 -> +7.5 -> 6).
  const vaticanoState = createPosition({
    e1: white('king'), e8: black('king'),
    g4: white('bishop'), h4: black('rook'), a4: black('knight'), b4: white('bishop'),
  }, { playerEffects: { white: [throughTheLookingGlassCard] } });
  const vaticanoView = vaticanoState.rules.boardFor(vaticanoState.board, 'white', vaticanoState.playerEffects);
  const [g4ToB4] = buildTravelLegs(vaticanoView, pieceAt(vaticanoState, 'g4')!, ['g4', 'b4'], flatHeight, { card: ilVaticanoCard });
  const [b4ToG4] = buildTravelLegs(vaticanoView, pieceAt(vaticanoState, 'b4')!, ['b4', 'g4'], flatHeight, { card: ilVaticanoCard });
  assert.deepEqual(g4ToB4.segments.map(s => [s.from.file, s.to.file]), [[6, 7.5], [-0.5, 1]]);
  assert.deepEqual(b4ToG4.segments.map(s => [s.from.file, s.to.file]), [[1, -0.5], [7.5, 6]]);

  // 5. Wrapped Ultimatum strike (a4 aiming left through h4 to g4) splits blur trail across the seam and knocks leftward.
  let ultState = createPosition({
    e1: white('king'), e8: black('king'),
    a4: white('queen'), g4: black('rook'),
  }, {
    playerEffects: { white: [throughTheLookingGlassCard] },
    hands: { white: [ultimatumCard] },
  });
  ultState = applyAction(ultState, { type: 'playCard', card: ultimatumCard, target: 'a4', choices: ['h4'] });
  const ray = ultimatumStrikeRay(ultState.board, ultState.scheduledEffects, 'a4', 'g4');
  assert.deepEqual(ray, ['a4', 'h4', 'g4']);
  const ultView = ultState.rules.boardFor(ultState.board, 'white', ultState.playerEffects);
  const strikeLeg = buildStrikeLeg(ultView, 'a4', 'g4', flatHeight, ray);
  assert.equal(strikeLeg.length, 2);
  assert.deepEqual(strikeLeg.segments.map(s => [s.from.file, s.to.file]), [[0, -0.5], [7.5, 6]]);
  // Trail straddling the seam (0.1 .. 0.8) splits into 2 disconnected intervals on opposite sides of the board.
  const splitTrails = sampleLegIntervals(strikeLeg, 0.1, 0.8);
  assert.equal(splitTrails.length, 2);
  assert.equal(splitTrails[0].head.file, -0.5);
  assert.equal(splitTrails[1].tail.file, 7.5);

  // 6. Wrapped jumper jump leg (a3 jumping Black pawn on h4 to land on g5) exits at (-0.5, 2.5) and enters at (7.5, 2.5).
  const jumperState = createPosition({
    e1: white('king'), e8: black('king'),
    a3: white('jumper'), h4: black('pawn'),
  }, { playerEffects: { white: [throughTheLookingGlassCard] } });
  const jumperView = jumperState.rules.boardFor(jumperState.board, 'white', jumperState.playerEffects);
  const [jumpLeg] = buildTravelLegs(jumperView, pieceAt(jumperState, 'a3')!, ['a3', 'g5'], flatHeight, { jump: true });
  assert.deepEqual(
    jumpLeg.segments.map(s => [s.from.file, s.from.rank, s.to.file, s.to.rank]),
    [[0, 2, -0.5, 2.5], [7.5, 2.5, 6, 4]],
  );
});


