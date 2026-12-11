import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyAction, checkedKingSquares, chessdleCard, createGame, createPosition, CrownedJumper, gameStatus, holyHellCard, isInCheck, legalActions, matriarchyCard,
  moveTheGoalpostCard, pieceAt, raiseTileCard, squareAt, standardRules, topsyTurvyEffect,
} from '../src/engine.ts';
import type { Action, GameState, Piece, PieceKind, Promotion, Square } from '../src/engine.ts';

const white = (kind: PieceKind) => ({ color: 'white' as const, kind });
const black = (kind: PieceKind) => ({ color: 'black' as const, kind });

function assertPiece(actual: Piece | null, expected: { color: string; kind: string }) {
  assert.deepEqual(actual && { color: actual.color, kind: actual.kind }, expected);
}

function move(state: GameState, from: Square, to: Square, promotion?: Promotion): GameState {
  return applyAction(state, { type: 'move', from, to, promotion });
}

function countPositions(state: GameState, depth: number): number {
  if (depth === 0) return 1;
  return legalActions(state).reduce(
    (total, action) => total + countPositions(applyAction(state, action), depth - 1),
    0,
  );
}

test('the standard opening has the expected legal move tree', () => {
  const state = createGame();
  assert.equal(countPositions(state, 1), 20);
  assert.equal(countPositions(state, 2), 400);
  assert.equal(countPositions(state, 3), 8902);
});

test('checkmate checks whether any known card in hand escapes check and ends the turn if left exposed', () => {
  let state = move(createGame({ white: [raiseTileCard], black: [raiseTileCard] }), 'f2', 'f3');
  state = move(state, 'e7', 'e5');
  state = move(state, 'g2', 'g4');
  state = move(state, 'd8', 'h4');
  assert.deepEqual(gameStatus(state), { type: 'playing', inCheck: true });
  assert.ok(legalActions(state).every(action => action.type === 'playCard'));
  assert.throws(() => move(state, 'a2', 'a3'), /Illegal action/);

  const noCards = { ...state, hands: { white: [], black: [raiseTileCard] } };
  assert.deepEqual(gameStatus(noCards), { type: 'checkmate', winner: 'black' });
  assert.deepEqual(legalActions(noCards), []);
  assert.throws(() => applyAction(noCards, { type: 'pass' }), /Illegal action/);

  const uselessCards = { ...state, hands: { white: [holyHellCard, moveTheGoalpostCard], black: [] } };
  assert.deepEqual(gameStatus(uselessCards), { type: 'checkmate', winner: 'black' });
  assert.deepEqual(legalActions(uselessCards), []);

  const rescued = applyAction(state, { type: 'playCard', card: raiseTileCard, target: 'f2' });
  assert.equal(isInCheck(rescued, 'white'), false);
  assert.deepEqual(gameStatus(rescued), { type: 'playing', inCheck: false });

  const exposed = applyAction(state, { type: 'playCard', card: raiseTileCard, target: 'a3' });
  assert.equal(isInCheck(exposed, 'white'), true);
  assert.deepEqual(gameStatus(exposed), { type: 'checkmate', winner: 'black' });
  assert.deepEqual(legalActions(exposed), []);
  assert.throws(() => move(exposed, 'h4', 'e1'), /Illegal action/);
});

test('Chessdle prevents checkmate only when eliminating a staked attacker can save every king', () => {
  const singleCheck = createPosition({
    e1: white('king'), d1: white('pawn'), f1: white('pawn'), d2: white('pawn'), e2: white('pawn'),
    h4: black('queen'), a8: black('king'),
  }, { turn: 'black', hands: { white: [chessdleCard] } });
  const checked = move(singleCheck, 'a8', 'b8');
  assert.deepEqual(gameStatus(checked), { type: 'playing', inCheck: true });
  const challenged = applyAction(checked, { type: 'playCard', card: chessdleCard, target: 'h4' });
  assert.equal(gameStatus(challenged).type, 'playing');
  assert.deepEqual(gameStatus(applyAction(challenged, { type: 'resolveChessdle', won: false })), { type: 'playing', inCheck: false });
  assert.deepEqual(gameStatus(applyAction(challenged, { type: 'resolveChessdle', won: true })), { type: 'checkmate', winner: 'black' });

  const doubleCheck = createPosition({
    a1: white('king'), a2: white('pawn'), a3: black('pawn'), b2: white('pawn'), b3: black('pawn'),
    h1: black('rook'), c2: black('knight'), a8: black('king'), c8: black('king'),
  }, { turn: 'black', hands: { white: [chessdleCard] } });
  assert.deepEqual(gameStatus(move(doubleCheck, 'a8', 'b8')), { type: 'checkmate', winner: 'black' });
});

test('ending a turn with multiple kings exposed checkmates only if one turn can capture every king', () => {
  const twoRooks = createPosition({
    a1: white('king'), e1: white('king'), a8: black('rook'), e8: black('rook'), h8: black('king'),
  }, { hands: { white: [holyHellCard] } });
  const afterTwoRooks = applyAction(twoRooks, { type: 'playCard', card: holyHellCard });
  assert.deepEqual(gameStatus(afterTwoRooks), { type: 'playing', inCheck: false });

  const jumperSweep = createPosition({
    d4: white('king'), f6: white('king'), c3: black('crownedJumper'), a8: black('king'),
  }, { hands: { white: [holyHellCard] } });
  const afterSweepExposure = applyAction(jumperSweep, { type: 'playCard', card: holyHellCard });
  assert.deepEqual(gameStatus(afterSweepExposure), { type: 'checkmate', winner: 'black' });
});

test('a blocked player with a king must pass and the game continues', () => {
  const blocked = Object.fromEntries(Array.from({ length: 8 }, (_, rank) => [
    ['a' + (rank + 1), black('pawn')], ['b' + (rank + 1), black('pawn')],
  ]).flat());
  const state = createPosition({ ...blocked, a8: black('king'), h1: white('king') }, { turn: 'black' });
  assert.deepEqual(gameStatus(state), { type: 'playing', inCheck: false });
  assert.deepEqual(legalActions(state), [{ type: 'pass' }]);
  assert.equal(applyAction(state, { type: 'pass' }).turn, 'white');
  assert.throws(() => applyAction(createGame(), { type: 'pass' }), /Illegal action/);
});

test('castling moves both pieces and requires at least one safe king throughout', () => {
  const castling = { white: ['kingSide' as const] };
  const pieces = { e1: white('king'), h1: white('rook'), a8: black('king') };
  const state = createPosition(pieces, { castling });
  const castled = move(state, 'e1', 'g1');
  assertPiece(pieceAt(castled, 'g1'), white('king'));
  assertPiece(pieceAt(castled, 'f1'), white('rook'));
  assert.equal(pieceAt(castled, 'h1'), null);
  assert.deepEqual(castled.castling.white, []);

  const attacked = createPosition({ ...pieces, f8: black('rook') }, { castling });
  assert.throws(() => move(attacked, 'e1', 'g1'), /Illegal action/);
  const attackedDestination = createPosition({ ...pieces, g8: black('rook') }, { castling });
  assert.throws(() => move(attackedDestination, 'e1', 'g1'), /Illegal action/);

  const secondKingChecked = createPosition({ ...pieces, d1: white('king'), d8: black('rook') }, { castling });
  assert.deepEqual(checkedKingSquares(secondKingChecked), ['d1']);
  assert.deepEqual(move(secondKingChecked, 'e1', 'g1').board.kingSquares('white'), ['d1', 'g1']);

  const backup = createPosition({ ...pieces, c1: white('king'), f8: black('rook'), g8: black('rook') }, { castling });
  assert.deepEqual(checkedKingSquares(move(backup, 'e1', 'g1'), 'white'), ['g1']);

  const rookMoved = move(state, 'h1', 'h2');
  const kingMoved = move(rookMoved, 'a8', 'b8');
  const rookReturned = move(kingMoved, 'h2', 'h1');
  assert.deepEqual(rookReturned.castling.white, []);
});

test('en passant is available for one action and requires a safe king', () => {
  const pieces = { e1: white('king'), e5: white('pawn'), a8: black('king'), d7: black('pawn') };
  const state = createPosition({ ...pieces, a2: white('pawn') }, {
    turn: 'black', hands: { white: ['bizarreMutation'] },
  });
  const offered = move(state, 'd7', 'd5');
  assert.equal(offered.enPassant, 'd6');
  const captured = move(offered, 'e5', 'd6');
  assert.equal(pieceAt(captured, 'd5'), null);
  assertPiece(pieceAt(captured, 'd6'), white('pawn'));

  const cardPlayed = applyAction(offered, { type: 'playCard', card: 'bizarreMutation', target: 'a2' });
  assert.equal(cardPlayed.enPassant, null);
  assert.throws(() => move(move(cardPlayed, 'a8', 'b8'), 'e5', 'd6'), /Illegal action/);

  const pinned = move(createPosition({ ...pieces, e8: black('rook') }, { turn: 'black' }), 'd7', 'd5');
  assert.throws(() => move(pinned, 'e5', 'd6'), /Illegal action/);
});

test('standard promotion requires a piece choice', () => {
  const state = createPosition({ a1: white('king'), c7: white('pawn'), h8: black('king') });
  assert.throws(() => move(state, 'c7', 'c8'), /Illegal action/);
  assertPiece(pieceAt(move(state, 'c7', 'c8', 'knight'), 'c8'), white('knight'));
});

test('Bizarre Mutation consumes one copy and the whole turn', () => {
  const state = createGame({ white: ['bizarreMutation', 'bizarreMutation'] });
  const card: Action = { type: 'playCard', card: 'bizarreMutation', target: 'd2' };
  const next = applyAction(state, card);
  assert.equal(next.turn, 'black');
  assert.equal(next.ply, 1);
  assert.deepEqual(next.hands.white, ['bizarreMutation']);
  assertPiece(pieceAt(next, 'd2'), white('jumper'));
  assertPiece(pieceAt(state, 'd2'), white('pawn'));
  assert.deepEqual(state.hands.white, ['bizarreMutation', 'bizarreMutation']);
  assert.throws(() => applyAction(createGame(), card), /Illegal action/);
  assert.throws(() => applyAction(state, { ...card, target: 'e8' }), /Illegal action/);
  assert.throws(() => createGame({ white: ['jumper'] }), /Unknown card: jumper/);
  assert.throws(() => move(next, 'e2', 'e4'), /Illegal action/);
});

test('a jumper steps diagonally into empty squares and can choose to start a capture', () => {
  const state = createPosition({
    a1: white('king'), c3: white('jumper'), d4: black('pawn'), h8: black('king'),
  });
  assertPiece(pieceAt(move(state, 'c3', 'b4'), 'b4'), white('jumper'));
  assert.throws(() => move(state, 'c3', 'd4'), /Illegal action/);
  assert.throws(() => move(state, 'c3', 'd2'), /Illegal action/);
  assert.deepEqual(legalActions(state).filter(action => action.type === 'jump'), [
    { type: 'jump', from: 'c3', path: ['e5'] },
  ]);
});

test('branched jump chains must finish and consume a single turn', () => {
  const state = createPosition({
    a1: white('king'), c3: white('jumper'), a8: black('king'),
    d4: black('pawn'), d6: black('bishop'), f6: black('rook'),
  });
  assert.deepEqual(legalActions(state).filter(action => action.type === 'jump'), [
    { type: 'jump', from: 'c3', path: ['e5', 'g7'] },
    { type: 'jump', from: 'c3', path: ['e5', 'c7'] },
  ]);
  assert.throws(() => applyAction(state, { type: 'jump', from: 'c3', path: ['e5'] }), /Illegal action/);
  const next = applyAction(state, { type: 'jump', from: 'c3', path: ['e5', 'g7'] });
  assertPiece(pieceAt(next, 'g7'), white('jumper'));
  assertPiece(pieceAt(next, 'd6'), black('bishop'));
  assert.equal(pieceAt(next, 'd4'), null);
  assert.equal(pieceAt(next, 'f6'), null);
  assert.equal(next.turn, 'black');
  assert.equal(next.ply, 1);
  assertPiece(pieceAt(state, 'f6'), black('rook'));
});

test('crowning ends the jump chain and allows backward jumps on later turns', () => {
  const state = createPosition({
    h8: black('king'), b3: black('jumper'), h1: white('king'),
    c2: white('rook'), e2: white('knight'),
  }, { turn: 'black' });
  const crowned = applyAction(state, { type: 'jump', from: 'b3', path: ['d1'] });
  assertPiece(pieceAt(crowned, 'd1'), black('crownedJumper'));
  assertPiece(pieceAt(crowned, 'e2'), white('knight'));
  const backward = applyAction(move(crowned, 'h1', 'h2'), { type: 'jump', from: 'd1', path: ['f3'] });
  assert.equal(pieceAt(backward, 'e2'), null);
  assertPiece(pieceAt(backward, 'f3'), black('crownedJumper'));
});

test('a crowned jumper slides in every diagonal direction and stops at occupied tiles', () => {
  const state = createPosition({
    a2: white('king'), d4: white('crownedJumper'), b2: black('pawn'), f6: white('pawn'), h8: black('king'),
  });
  assert.deepEqual(legalActions(state).filter(action => action.type === 'move' && action.from === 'd4').map(action => action.to).sort(),
    ['a7', 'b6', 'c3', 'c5', 'e3', 'e5', 'f2', 'g1']);
  assert.throws(() => move(state, 'd4', 'b2'), /Illegal action/);
  assertPiece(pieceAt(move(state, 'd4', 'g1'), 'g1'), white('crownedJumper'));
});

test('a crowned jumper can land at different distances and must finish its chosen capture chain', () => {
  const state = createPosition({
    a1: white('king'), b2: white('crownedJumper'), d4: black('pawn'), g7: black('pawn'), h7: black('king'),
  });
  const jump = (path: Square[]) => applyAction(state, { type: 'jump', from: 'b2', path });
  const jumper = pieceAt(state, 'b2');
  assert.ok(jumper instanceof CrownedJumper);
  for (const landing of ['e5', 'f6'] as const) {
    assert.deepEqual(jumper.jumpCaptures(state.board, 'b2', [landing]), ['d4']);
    assert.deepEqual(jumper.jumpCaptures(state.board, 'b2', [landing, 'h8']), ['d4', 'g7']);
    assert.throws(() => jump([landing]), /Illegal action/);
    const next = jump([landing, 'h8']);
    assert.equal(pieceAt(next, 'h8'), jumper);
    assert.equal(pieceAt(next, 'd4'), null);
    assert.equal(pieceAt(next, 'g7'), null);
  }
  assert.throws(() => jump(['h8']), /Illegal action/);
  assert.doesNotThrow(() => move(state, 'b2', 'c3'));
});

test('a crowned jumper can change directions and return to its origin in a capture chain', () => {
  const state = createPosition({
    a1: white('king'), d4: white('crownedJumper'), h8: black('king'),
    e5: black('pawn'), g5: black('pawn'), g3: black('pawn'), e3: black('pawn'),
  });
  const next = applyAction(state, { type: 'jump', from: 'd4', path: ['f6', 'h4', 'f2', 'd4'] });
  const jumper = pieceAt(state, 'd4')!;
  assert.equal(pieceAt(next, 'd4'), jumper);
  for (const square of ['e5', 'g5', 'g3', 'e3'] as const) assert.equal(pieceAt(next, square), null);
  assert.equal(next.board.hasMoved(jumper.id), true);
  assert.equal(next.board.hasCaptured(jumper.id), true);
});

test('a crowned jumper gives check only if it can leap the king and land, including beyond the original board', () => {
  const pieces = { a1: white('king'), f5: white('crownedJumper'), h7: black('king') };
  const landing = squareAt(8, 7);
  const beyond = squareAt(9, 8);
  assert.equal(isInCheck(createPosition(pieces, { extraTiles: [beyond] }), 'black'), false);
  const extended = createPosition(pieces, { extraTiles: [landing, beyond] });
  assert.equal(isInCheck(extended, 'black'), true);
  const captured = applyAction(extended, { type: 'jump', from: 'f5', path: [beyond] });
  assert.deepEqual(gameStatus(captured), { type: 'checkmate', winner: 'white' });
  const blocked = createPosition({ ...pieces, [landing]: black('rook') }, { extraTiles: [landing, beyond] });
  assert.equal(isInCheck(blocked, 'black'), false);
  assert.throws(() => applyAction(blocked, { type: 'jump', from: 'f5', path: [beyond] }), /Illegal action/);
});

test('a jumper can give check through a chain when its landing is open', () => {
  const blackKing = black('king');
  const pieces = {
    a1: white('king'), c3: white('jumper'), d4: black('pawn'), f6: blackKing,
  };
  assert.equal(isInCheck(createPosition(pieces), 'black'), true);
  assert.equal(isInCheck(createPosition({ ...pieces, g7: black('rook') }), 'black'), false);
  const captured = applyAction(createPosition({ ...pieces, d4: blackKing }), { type: 'jump', from: 'c3', path: ['e5', 'g7'] });
  assert.deepEqual(gameStatus(captured), { type: 'checkmate', winner: 'white' });
  assert.equal(pieceAt(captured, 'd4'), null);
  assert.equal(pieceAt(captured, 'f6'), null);

  const before = createPosition({ ...pieces, f6: undefined, f7: blackKing }, { turn: 'black' });
  assert.throws(() => move(before, 'f7', 'f6'), /Illegal action/);
});

test('a jump must leave a safe king while a card can leave the last king exposed', () => {
  const state = createPosition({
    e1: white('king'), b2: white('pawn'), d3: white('jumper'),
    e4: black('rook'), a8: black('king'),
  }, { hands: { white: ['bizarreMutation'] } });
  assert.equal(isInCheck(state), true);
  assert.equal(isInCheck(applyAction(state, { type: 'playCard', card: 'bizarreMutation', target: 'b2' }), 'white'), true);
  const next = applyAction(state, { type: 'jump', from: 'd3', path: ['f5'] });
  assert.equal(isInCheck(next, 'white'), false);

  const pinned = createPosition({
    c1: white('king'), c3: white('jumper'), d4: black('pawn'), c8: black('rook'), a8: black('king'),
  });
  assert.throws(() => applyAction(pinned, { type: 'jump', from: 'c3', path: ['e5'] }), /Illegal action/);
});

test('Matriarchy spends a turn and crowns only the player’s own queen', () => {
  const state = createPosition({
    a1: white('king'), h8: black('king'), h7: black('queen'),
    c2: { ...white('queen'), id: 'royal', effects: [{ kind: topsyTurvyEffect }] },
  }, { terrain: { c3: 'raised' }, hands: { white: [matriarchyCard] } });
  const moved = move(move(state, 'c2', 'c3'), 'h8', 'g8');
  const queen = pieceAt(moved, 'c3')!;
  const card = { type: 'playCard', card: matriarchyCard } as const;
  assert.deepEqual(legalActions(moved).filter(action => action.type === 'playCard'), [{ ...card, target: 'c3' }]);
  assert.throws(() => applyAction(moved, { ...card, target: 'h7' }), /Illegal action/);
  const played = applyAction(moved, { ...card, target: 'c3' });
  const king = pieceAt(played, 'c3')!;
  assertPiece(king, white('queen'));
  assert.equal(king.isKing, true);
  assert.equal(king.id, queen.id);
  assert.deepEqual(king.effects, queen.effects);
  assert.equal(played.board.hasMoved(king.id), true);
  assert.equal(played.board.terrainAt('c3'), 'raised');
  assert.deepEqual(played.board.kingSquares('white'), ['a1', 'c3']);
  assert.deepEqual(moved.board.kingSquares('white'), ['a1']);
  assert.equal(played.ply, moved.ply + 1);
  assert.equal(played.turn, 'black');
  assert.deepEqual(played.hands.white, []);
  const reply = move(played, 'g8', 'f8');
  assert.equal(pieceAt(move(reply, 'c3', 'c6'), 'c6'), king);
});

test('a king can capture a king, and a pawn can capture the last king while promoting', () => {
  const state = createPosition({
    b2: white('king'), c3: black('king'), d8: black('king'), c7: white('pawn'),
  });
  assert.deepEqual(checkedKingSquares(state, 'black'), ['c3', 'd8']);
  assert.deepEqual(checkedKingSquares(state, 'white'), ['b2']);
  const oneLeft = move(state, 'b2', 'c3');
  assert.deepEqual(oneLeft.board.kingSquares('black'), ['d8']);
  assert.deepEqual(gameStatus(oneLeft), { type: 'playing', inCheck: true });
  assert.equal(isInCheck(move(oneLeft, 'd8', 'c8'), 'black'), false);
  const lastKing = createPosition({ b2: white('king'), d8: black('king'), c7: white('pawn'), b8: black('rook') });
  assert.equal(isInCheck(lastKing), true);
  const won = move(lastKing, 'c7', 'd8', 'rook');
  assertPiece(pieceAt(won, 'd8'), white('rook'));
  assert.deepEqual(gameStatus(won), { type: 'checkmate', winner: 'white' });
});

test('an ordinary move can sacrifice one king but must keep another safe', () => {
  const pieces = {
    a1: white('king'), e1: white('king'), a2: white('pawn'),
    a8: black('rook'), b3: black('pawn'), h8: black('king'),
  };
  const capture = { type: 'move', from: 'a2', to: 'b3' } as const;
  const state = createPosition(pieces);
  const exposed = applyAction(state, capture);
  assert.deepEqual(checkedKingSquares(exposed, 'white'), ['a1']);
  const survived = move(exposed, 'a8', 'a1');
  assert.deepEqual(survived.board.kingSquares('white'), ['e1']);
  assert.deepEqual(gameStatus(survived), { type: 'playing', inCheck: true });
  assert.doesNotThrow(() => move(survived, 'e1', 'e2'));

  const secondThreat = createPosition({ ...pieces, e8: black('rook') });
  assert.deepEqual(checkedKingSquares(secondThreat), ['e1']);
  assert.ok(!legalActions(secondThreat).some(action => action.type === 'move' && action.from === 'a2' && action.to === 'b3'));
  assert.throws(() => applyAction(secondThreat, capture), /Illegal action/);
});

test('ordinary moves check king safety after scheduled effects resolve', () => {
  const rules = standardRules.with({
    cards: {
      erase: {
        *plans({ ply }) {
          yield { changes: {}, schedule: [{ kind: 'erase', afterPly: ply + 2 }] };
        },
      },
    },
    scheduledEffects: { erase: () => ({ e7: null }) },
  });
  const start = createPosition({
    a1: white('king'), e1: white('rook'), e8: black('king'), e7: black('pawn'), h7: black('pawn'),
  }, { rules, hands: { white: ['erase'], black: [raiseTileCard] } });
  const armed = applyAction(start, { type: 'playCard', card: 'erase' });
  assert.equal(isInCheck(armed), false);
  assert.throws(() => move(armed, 'h7', 'h6'), /Illegal action/);
  assert.equal(isInCheck(move(armed, 'e8', 'f8'), 'black'), false);
  const exposed = applyAction(armed, { type: 'playCard', card: raiseTileCard, target: 'a3' });
  assert.equal(isInCheck(exposed, 'black'), true);
  assert.deepEqual(gameStatus(exposed), { type: 'checkmate', winner: 'white' });
  assert.deepEqual(legalActions(exposed), []);
});

test('scheduled effects can eliminate either player or leave both without kings', () => {
  const rules = standardRules.with({
    cards: {
      erase: {
        *plans({ ply }) {
          yield { changes: {}, schedule: [{ kind: 'erase', afterPly: ply + 1 }] };
        },
      },
    },
    scheduledEffects: { erase: () => ({ a1: null, g8: null }) },
  });
  const hands = { white: ['erase', matriarchyCard] };
  const pieces = { a1: white('king'), h8: black('king'), c2: white('queen') };
  const erase = { type: 'playCard', card: 'erase' } as const;
  const lost = applyAction(createPosition(pieces, { rules, hands }), erase);
  assert.deepEqual(gameStatus(lost), { type: 'checkmate', winner: 'black' });
  assert.deepEqual(legalActions(lost), []);
  const drawn = applyAction(createPosition({ ...pieces, h8: undefined, g8: black('king') }, { rules, hands }), erase);
  assert.deepEqual(gameStatus(drawn), { type: 'draw', reason: 'mutualElimination' });
  assert.deepEqual(legalActions(drawn), []);
});
