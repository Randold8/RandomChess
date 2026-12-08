import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyAction, chessdleCard, createPosition, darkBargainCard, gameStatus, holyHellCard, isInCheck, jailCard, legalActions,
  mindControlCard, pieceAt, preciousSilverCard, princeAndPauperCard, raiseTileCard, starsCard, YellowKing,
} from '../src/engine.ts';
import type { Action, Board, GameState, PieceKind, Square } from '../src/engine.ts';
import { replayTurn } from '../src/multiplayer/game.ts';
import { decodeTurn, encodeTurn } from '../src/multiplayer/packets.ts';

const white = (kind: PieceKind) => ({ color: 'white' as const, kind });
const black = (kind: PieceKind) => ({ color: 'black' as const, kind });
const kings = { a1: white('king'), h8: black('king') };
const move = (state: GameState, from: Square, to: Square) => applyAction(state, { type: 'move', from, to });
const summon = (target: Square, kind: 'rook' | 'bishop') => (
  { type: 'playCard', card: darkBargainCard, target, summon: kind } as const
);

test('Dark Bargain offers both pieces on empty back-rank tiles and spawns Yellow on the caster’s next turn', () => {
  const state = createPosition({ ...kings, h5: black('pawn') }, { hands: { white: [darkBargainCard] } });
  const actions = legalActions(state);
  assert.ok(actions.some(action => action.type === 'playCard' && action.target === 'b1' && action.summon === 'rook'));
  assert.ok(actions.some(action => action.type === 'playCard' && action.target === 'b1' && action.summon === 'bishop'));
  assert.throws(() => applyAction(state, summon('a1', 'rook')), /Illegal action/);
  assert.throws(() => applyAction(state, summon('b2', 'rook')), /Illegal action/);
  assert.throws(() => applyAction(state, { type: 'playCard', card: darkBargainCard, target: 'b1' }), /Illegal action/);
  const cast = applyAction(state, summon('b1', 'bishop'));
  assert.equal(pieceAt(cast, 'b1')?.kind, 'bishop');
  assert.equal(pieceAt(cast, 'b1')?.color, 'white');
  assert.deepEqual(cast.board.kingSquares('yellow'), []);
  const arrived = move(cast, 'h8', 'g8');
  assert.deepEqual(arrived.board.kingSquares('yellow'), ['a5']);
  assert.deepEqual(arrived.board.kingSquares('white'), ['a1']);
  assert.equal(arrived.effectMoves.length, 0);
});

test('each Yellow King alternates turns independently after its own caster’s turns', () => {
  const state = createPosition(kings, { hands: {
    white: [darkBargainCard, darkBargainCard, raiseTileCard, raiseTileCard],
    black: [darkBargainCard, raiseTileCard, raiseTileCard],
  } });
  const raise = (position: GameState, target: Square) => applyAction(position, { type: 'playCard', card: raiseTileCard, target });
  const movedIds = (position: GameState) => position.effectMoves.map(effect => effect.before.at(effect.from)?.id);
  const first = applyAction(state, summon('b1', 'rook'));
  const second = applyAction(first, summon('b8', 'bishop'));
  const firstWhiteKing = second.board.at('h5');
  assert.ok(firstWhiteKing);
  const third = applyAction(second, summon('c1', 'bishop'));
  assert.deepEqual(movedIds(third), [firstWhiteKing.id]);
  const blackKing = third.board.at('a4');
  assert.ok(blackKing);
  const ready = raise(third, 'h1');
  assert.equal(ready.board.kingSquares('yellow').length, 3);
  assert.deepEqual(movedIds(ready), [blackKing.id]);
  const secondWhiteKing = ready.board.kingSquares('yellow').map(square => ready.board.at(square))
    .find(king => king instanceof YellowKing && king.caster === 'white' && king.id !== firstWhiteKing.id);
  assert.ok(secondWhiteKing);
  const next = raise(ready, 'h2');
  assert.deepEqual(movedIds(next), [secondWhiteKing.id]);
  const blackRest = raise(next, 'h3');
  assert.deepEqual(movedIds(blackRest), []);
  assert.deepEqual(movedIds(raise(blackRest, 'h4')), [firstWhiteKing.id]);
});

test('Yellow cannot be captured, jumped, converted, jailed, challenged, marked, or controlled', () => {
  const state = createPosition({
    ...kings, d4: new YellowKing('yellow', 'black'), d1: white('rook'), d3: white('bishop'), e3: white('jumper'), c3: white('pawn'),
  }, { hands: { white: [jailCard, preciousSilverCard, chessdleCard, starsCard, mindControlCard] } });
  const actions = legalActions(state);
  for (const action of actions) {
    if (action.type === 'move') assert.notEqual(action.to, 'd4');
    if (action.type === 'jump') assert.notEqual(action.from, 'e3');
    if (action.type === 'playCard') {
      assert.notEqual(action.target, 'd4');
      assert.ok(!action.choices?.includes('d4'));
      assert.notEqual(action.move?.from, 'd4');
    }
  }
  const blocker = createPosition({ ...kings, d1: white('rook'), d4: new YellowKing('blocker', 'black') });
  assert.throws(() => move(blocker, 'd1', 'd5'), /Illegal action/);
});

test('Yellow chooses a move with the fewest combined legal moves and replays without private cards', () => {
  const start = createPosition({ ...kings, d4: new YellowKing('yellow', 'white'), b2: white('rook'), g7: black('rook') });
  const privateState = { ...start, hands: { white: [darkBargainCard], black: [jailCard] } };
  const action = { type: 'move', from: 'b2', to: 'b3' } as const;
  const authoritative = applyAction(privateState, action);
  const [effect] = authoritative.effectMoves;
  assert.ok(effect);
  const king = start.board.at('d4')!;
  const count = (board: Board) => (['white', 'black'] as const).reduce((sum, turn) =>
    sum + legalActions({ ...start, board, turn }).filter(action => action.type === 'move' || action.type === 'jump').length, 0);
  const context = start.rules.context(effect.before, start.castling, null);
  const scores = [...king.moves(context, 'd4')].map(plan => count(effect.before.withChanges(plan.changes)));
  assert.ok(Math.max(...scores) > Math.min(...scores));
  assert.equal(count(authoritative.board), Math.min(...scores));
  const packet = { type: 'accepted' as const, generation: 1, ply: 1, action, rolls: [] };
  const replayed = replayTurn(start, packet, { color: 'black', drawEvery: 5 });
  assert.deepEqual(replayed.board.kingSquares('yellow'), authoritative.board.kingSquares('yellow'));
});

test('Yellow takes an available checkmate even against the side it is not targeting', () => {
  const blackCornered = createPosition({
    a1: black('king'), h1: white('king'), c3: new YellowKing('yellow', 'white'), h8: white('queen'), g8: white('rook'),
  });
  const mated = move(blackCornered, 'h1', 'h2');
  assert.equal(pieceAt(mated, 'b2')?.color, 'yellow');
  assert.equal(isInCheck(mated, 'black'), true);
  assert.equal(pieceAt(mated, 'a1')?.kind, 'king');
  assert.deepEqual(gameStatus(mated), { type: 'checkmate', winner: 'yellow' });
  assert.deepEqual(legalActions(mated), []);

  const whiteInReach = createPosition({ ...kings, b2: new YellowKing('yellow', 'black') }, { turn: 'black' });
  const captured = move(whiteInReach, 'h8', 'h7');
  assert.equal(pieceAt(captured, 'a1')?.color, 'yellow');
  assert.equal(captured.graveyards.white.king, 1);
  assert.deepEqual(gameStatus(captured), { type: 'checkmate', winner: 'yellow' });
});

test('Yellow switches its focus when its caster trails by exactly five pawn points', () => {
  const hands = { white: [raiseTileCard] };
  const position = {
    c3: white('king'), d4: new YellowKing('yellow', 'white'), e5: black('king'),
    a1: white('rook'), g1: white('queen'), a8: black('rook'), h8: black('queen'),
  };
  const action = { type: 'playCard', card: raiseTileCard, target: 'h1' } as const;
  const nearlyBehind = { ...position, a7: black('pawn'), b7: black('pawn'), c7: black('pawn'), d7: black('pawn') };

  for (const pieces of [position, nearlyBehind]) {
    const next = applyAction(createPosition(pieces, { hands }), action);
    assert.deepEqual(next.board.kingSquares('white'), []);
    assert.deepEqual(next.board.kingSquares('black'), ['e5']);
    assert.deepEqual(gameStatus(next), { type: 'checkmate', winner: 'yellow' });
  }

  const behind = { ...nearlyBehind, e7: black('pawn') };
  const strongerOpponent = createPosition(behind, { hands });
  const next = applyAction(strongerOpponent, action);
  assert.deepEqual(next.board.kingSquares('white'), ['c3']);
  assert.deepEqual(next.board.kingSquares('black'), []);
  const packet = { type: 'accepted' as const, generation: 1, ply: 1, action, rolls: [] };
  const replayed = replayTurn(createPosition(behind), packet, { color: null, drawEvery: 5 });
  assert.deepEqual(replayed.board.kingSquares('yellow'), next.board.kingSquares('yellow'));
});

test('Yellow takes a checkmate against the stronger side over capturing the other side’s king', () => {
  const state = createPosition({
    a1: black('king'), d3: white('king'), c2: new YellowKing('yellow', 'white'), h8: black('rook'), h6: black('queen'),
  }, {
    hands: { white: [raiseTileCard] },
  });
  const next = applyAction(state, { type: 'playCard', card: raiseTileCard, target: 'h1' });
  assert.equal(isInCheck(next, 'black'), true);
  assert.deepEqual(next.board.kingSquares('white'), ['d3']);
  assert.deepEqual(next.board.kingSquares('black'), ['a1']);
  assert.deepEqual(gameStatus(next), { type: 'checkmate', winner: 'yellow' });
});

test('Yellow minimizes only the target’s mobility until both sides have ten pawn points or less', () => {
  const position = { ...kings, d4: new YellowKing('yellow', 'white') };
  const action = { type: 'playCard', card: raiseTileCard, target: 'h1' } as const;
  const hands = { white: [], black: [] };
  const cases = [
    { pieces: { b2: white('queen'), g2: white('rook'), d2: black('rook') }, minimize: 'white', differsFrom: 'both' },
    { pieces: { b2: white('rook'), f6: black('queen'), g6: black('rook') }, minimize: 'black', differsFrom: 'both' },
    { pieces: { b2: white('rook'), f6: black('queen'), g6: black('pawn') }, minimize: 'both', differsFrom: 'black' },
  ] as const;
  for (const { pieces, minimize, differsFrom } of cases) {
    const state = createPosition({ ...position, ...pieces }, { hands: { white: [raiseTileCard] } });
    const next = applyAction(state, action);
    assert.equal(gameStatus(next).type, 'playing');
    const [effect] = next.effectMoves;
    assert.ok(effect);
    const score = (board: Board) => {
      const count = (turn: 'white' | 'black') => legalActions({ ...state, board, turn, hands })
        .filter(action => action.type === 'move' || action.type === 'jump').length;
      const white = count('white');
      const black = count('black');
      return { white, black, both: white + black };
    };
    const context = state.rules.context(effect.before, state.castling, null);
    const scores = [...position.d4.moves(context, 'd4')].map(plan => score(effect.before.withChanges(plan.changes)));
    const chosen = score(next.board);
    assert.equal(chosen[minimize], Math.min(...scores.map(score => score[minimize])));
    assert.ok(chosen[differsFrom] > Math.min(...scores.map(score => score[differsFrom])));
  }
});

test('Dark Bargain’s summon choice and move cadence replay from a private hand', () => {
  const spectator = createPosition(kings);
  const raise = (target: Square): Action => ({ type: 'playCard', card: raiseTileCard, target });
  const actions: readonly Action[] = [
    summon('b1', 'rook'), { type: 'move', from: 'h8', to: 'g8' },
    raise('f1'), raise('f2'), raise('f3'), raise('f4'), raise('f5'),
  ];
  const moveCounts = [0, 0, 1, 0, 0, 0, 1];
  const final = actions.reduce((state, action, index) => {
    const packet = decodeTurn(encodeTurn({ type: 'accepted', generation: 1, ply: index + 1, action, rolls: [] }));
    if (packet.type !== 'accepted') assert.fail('Expected accepted packet');
    assert.deepEqual(packet.action, action);
    const next = replayTurn(state, packet, { color: null, drawEvery: 5 });
    if (index === 1) assert.deepEqual(next.board.kingSquares('yellow'), ['h5']);
    assert.equal(next.effectMoves.length, moveCounts[index]);
    return next;
  }, spectator);
  assert.equal(pieceAt(final, 'b1')?.kind, 'rook');
});

test('Yellow does not steal checkmate when a player puts themselves in harm’s way or the opponent already delivered mate', () => {
  const whiteSelfExposes = createPosition({
    e1: white('king'), d1: white('pawn'), f1: white('pawn'), d2: white('pawn'), e2: white('pawn'),
    h4: black('queen'), h8: black('king'), a5: new YellowKing('yellow', 'white'),
  }, { hands: { white: [raiseTileCard] } });
  const blundered = applyAction(whiteSelfExposes, { type: 'playCard', card: raiseTileCard, target: 'a3' });
  assert.equal(blundered.effectMoves.length, 1);
  assert.deepEqual(gameStatus(blundered), { type: 'checkmate', winner: 'black' });

  const afterUnrelatedBlackAndYellow = createPosition({
    e1: white('king'), a2: white('pawn'), d4: new YellowKing('yellow', 'black'), h8: black('king'),
  }, { turn: 'black', hands: { white: [princeAndPauperCard] } });
  const blackTurn = move(afterUnrelatedBlackAndYellow, 'h8', 'g8');
  assert.equal(blackTurn.effectMoves.length, 1);
  const yellowSquare = blackTurn.board.kingSquares('yellow')[0];
  const adjacentPawn = (['c3', 'c4', 'c5', 'd3', 'd5', 'e3', 'e4', 'e5'] as const)
    .find(square => square !== yellowSquare)!;
  const withAdjacentPawn = createPosition({
    e1: white('king'), [adjacentPawn]: white('pawn'), [yellowSquare]: new YellowKing('yellow', 'black'), g8: black('king'),
  }, { turn: 'black', hands: { white: [princeAndPauperCard] } });
  const afterBlack = move(withAdjacentPawn, 'g8', 'h8');
  const nextYellow = afterBlack.board.kingSquares('yellow')[0];
  const intoYellow = applyAction(
    createPosition({ e1: white('king'), c3: white('pawn'), d4: new YellowKing('yellow', 'black'), h8: black('king') }, {
      turn: 'black', hands: { white: [princeAndPauperCard] },
    }),
    { type: 'move', from: 'h8', to: 'g8' },
  );
  assert.ok(nextYellow);
  const dangerSquare = (['c3', 'c4', 'c5', 'd3', 'd5', 'e3', 'e4', 'e5'] as const)
    .find(square => {
      const target = intoYellow.board.kingSquares('yellow')[0];
      return square !== target && Math.max(
        Math.abs(square.charCodeAt(0) - target.charCodeAt(0)),
        Math.abs(Number(square[1]) - Number(target[1])),
      ) === 1;
    })!;
  const readyForWhite = {
    ...intoYellow,
    board: intoYellow.board.withChanges({ c3: null, [dangerSquare]: pieceAt(intoYellow, 'c3') }),
  };
  const putInHarmsWay = applyAction(readyForWhite, {
    type: 'playCard', card: princeAndPauperCard, target: dangerSquare, choices: ['e1'],
  });
  assert.deepEqual(gameStatus(putInHarmsWay), { type: 'checkmate', winner: 'black' });

  const blackDeliversMate = createPosition({
    a1: white('king'), a2: white('pawn'), b2: white('pawn'), a3: black('pawn'), b3: black('pawn'),
    h2: black('rook'), h8: black('king'), e5: new YellowKing('yellow', 'black'),
  }, { turn: 'black', hands: { white: [holyHellCard] } });
  const matedByBlack = move(blackDeliversMate, 'h2', 'h1');
  assert.equal(matedByBlack.effectMoves.length, 1);
  assert.deepEqual(gameStatus(matedByBlack), { type: 'checkmate', winner: 'black' });

  const savedFromYellowByCard = createPosition({
    a1: black('king'), e7: black('pawn'), h1: white('king'), c3: new YellowKing('yellow', 'white'), h8: white('queen'), g8: white('rook'),
  }, { hands: { black: [princeAndPauperCard] } });
  const checkedByYellow = move(savedFromYellowByCard, 'h1', 'h2');
  assert.equal(pieceAt(checkedByYellow, 'b2')?.color, 'yellow');
  assert.deepEqual(gameStatus(checkedByYellow), { type: 'playing', inCheck: true });
  const escaped = applyAction(checkedByYellow, { type: 'playCard', card: princeAndPauperCard, target: 'e7', choices: ['a1'] });
  assert.deepEqual(gameStatus(escaped), { type: 'playing', inCheck: false });
});
