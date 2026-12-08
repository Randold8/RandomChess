import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction, createGame, createPosition, pieceAt, squareAt } from '../src/engine.ts';
import { assignPieceNames } from '../ui/piece-names.ts';

test('both clients name the starting pieces consistently from the match seed', () => {
  const { board } = createGame();
  const names = new Map<string, string>();
  const replayed = new Map<string, string>();
  const rematch = new Map<string, string>();
  assignPieceNames(names, board, 'room:1');
  assignPieceNames(replayed, board, 'room:1');
  assignPieceNames(rematch, board, 'room:2');
  assert.deepEqual(names, replayed);
  assert.notDeepEqual(names, rematch);
  assert.equal(names.size, 32);
  assert.equal(new Set(names.values()).size, 32);
  for (const rank of [1, 6]) {
    for (const [file, letter] of [...'ABCDEFGH'].entries()) {
      const pawn = board.at(squareAt(file, rank))!;
      assert.equal(names.get(pawn.id)?.[0], letter);
    }
  }
});

test('a displaced pawn retains its personal name when it promotes', () => {
  const start = createPosition({
    h1: { kind: 'king', color: 'white' }, h8: { kind: 'king', color: 'black' },
    b7: { kind: 'pawn', color: 'white' }, c8: { kind: 'rook', color: 'black' },
  });
  const names = new Map<string, string>();
  assignPieceNames(names, start.board, 'room:1');
  const pawn = pieceAt(start, 'b7')!;
  const name = names.get(pawn.id);
  const promoted = applyAction(start, { type: 'move', from: 'b7', to: 'c8', promotion: 'queen' });
  assignPieceNames(names, promoted.board.rotated(1), 'room:1');
  assert.match(name ?? '', /^B/);
  assert.equal(pieceAt(promoted, 'c8')?.id, pawn.id);
  assert.equal(names.get(pawn.id), name);
});
