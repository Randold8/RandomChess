import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyAction, boardRotationCard, createGame, createPosition, expansionCard, jailCard, jailSquares,
  legalActions, pieceAt, rotateSquare, squareAt, topsyTurvyEffect,
} from '../src/engine.ts';
import type { GameState, Square } from '../src/engine.ts';

const kings = { a1: { color: 'white', kind: 'king' }, h8: { color: 'black', kind: 'king' } } as const;

function imprison(state: GameState, target: Square) {
  return applyAction(state, { type: 'playCard', card: jailCard, target });
}

function move(state: GameState, from: Square, to: Square) {
  return applyAction(state, { type: 'move', from, to });
}

test('each side sends a selected piece to its own isolated tile', () => {
  const state = createPosition({
    ...kings,
    e2: { id: 'marked', color: 'white', kind: 'pawn', effects: [{ kind: topsyTurvyEffect }] },
    g8: { color: 'black', kind: 'knight' },
  }, { hands: { white: [jailCard], black: [jailCard] } });
  const pawn = pieceAt(state, 'e2');
  assert.throws(() => imprison(state, 'e3'), /Illegal action/);
  const whitePlayed = imprison(state, 'e2');
  assert.equal(jailSquares.white, squareAt(9, 4));
  assert.equal(whitePlayed.board.hasTile(jailSquares.white), true);
  assert.equal(state.board.hasTile(jailSquares.white), false);
  assert.equal(whitePlayed.board.hasTile(squareAt(8, 4)), false);
  assert.equal(pieceAt(whitePlayed, 'e2'), null);
  assert.equal(pieceAt(whitePlayed, jailSquares.white), pawn);
  assert.equal(whitePlayed.board.hasMoved('marked'), true);
  assert.deepEqual(whitePlayed.hands.white, []);
  assert.equal(whitePlayed.turn, 'black');
  assert.equal(whitePlayed.ply, 1);

  const blackPlayed = imprison(whitePlayed, 'g8');
  assert.equal(jailSquares.black, squareAt(-2, 3));
  assert.equal(blackPlayed.board.hasTile(squareAt(-1, 3)), false);
  assert.equal(pieceAt(blackPlayed, jailSquares.black), pieceAt(state, 'g8'));
  assert.equal(pieceAt(blackPlayed, jailSquares.white), pawn);
  assert.equal(legalActions(blackPlayed).some(action => action.type !== 'playCard' && action.from === jailSquares.white), false);
});

test('knights can enter and escape jail across the void while sliding pieces cannot move across it', () => {
  const state = createPosition({
    ...kings,
    b8: { color: 'black', kind: 'knight' },
    f5: { color: 'white', kind: 'rook' },
  }, { hands: { white: [jailCard] } });
  const jailed = imprison(state, 'b8');
  const escapes = legalActions(jailed).filter(action => action.type === 'move' && action.from === jailSquares.white);
  assert.deepEqual(escapes, [
    { type: 'move', from: jailSquares.white, to: 'h6' },
    { type: 'move', from: jailSquares.white, to: 'h4' },
  ]);
  const escaped = move(jailed, jailSquares.white, 'h6');
  assert.equal(pieceAt(escaped, 'h6'), pieceAt(state, 'b8'));
  assert.throws(() => move(escaped, 'f5', jailSquares.white), /Illegal action/);

  const rookJailed = imprison(state, 'f5');
  const canTryEscape = move(rookJailed, 'b8', 'c6');
  assert.equal(legalActions(canTryEscape).some(action => action.type !== 'playCard' && action.from === jailSquares.white), false);
  const approached = createPosition({
    ...kings, h6: { color: 'black', kind: 'knight' },
    [jailSquares.white]: { color: 'white', kind: 'rook' },
  }, { extraTiles: [jailSquares.white], turn: 'black' });
  assert.equal(pieceAt(move(approached, 'h6', jailSquares.white), jailSquares.white), pieceAt(approached, 'h6'));
});

test('a full jail cannot be played into, and the tile can be reused when vacated', () => {
  const state = createGame({ white: [jailCard, jailCard] });
  const jailed = move(imprison(state, 'b8'), 'a7', 'a6');
  assert.throws(() => imprison(jailed, 'a6'), /Illegal action/);
  assert.deepEqual(jailed.hands.white, [jailCard]);
  const escaped = move(move(jailed, 'a2', 'a3'), jailSquares.white, 'h6');
  const reused = imprison(escaped, 'a6');
  assert.equal(reused.board.tiles.length, 65);
  assert.equal(pieceAt(reused, jailSquares.white), pieceAt(escaped, 'a6'));
});

test('jail tiles rotate with the board and Expansion can bridge their gap', () => {
  const start = createGame({ white: [boardRotationCard], black: [jailCard] });
  const rotated = applyAction(start, { type: 'playCard', card: boardRotationCard });
  const target = rotateSquare('b1', 1);
  const jailed = imprison(rotated, target);
  assert.equal(jailed.board.hasTile(jailSquares.black), false);
  assert.equal(pieceAt(jailed, rotateSquare(jailSquares.black, 1)), pieceAt(start, 'b1'));

  const bridgeStart = createGame({ white: [jailCard], black: [expansionCard] });
  const prisoner = pieceAt(bridgeStart, 'h8');
  const stranded = imprison(bridgeStart, 'h8');
  const connected = applyAction(stranded, { type: 'playCard', card: expansionCard, target: squareAt(8, 4) });
  const released = move(move(connected, 'a2', 'a3'), jailSquares.white, 'h5');
  assert.equal(pieceAt(released, 'h5'), prisoner);
});
