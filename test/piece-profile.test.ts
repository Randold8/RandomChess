import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction, createPosition, pieceAt, squareAt, topsyTurvyEffect, vowAbstentionEffect } from '../src/engine.ts';
import type { GameState, Square } from '../src/engine.ts';
import { pieceProfile } from '../ui/piece-profile.ts';

const kings = { h1: { kind: 'king', color: 'white' }, h8: { kind: 'king', color: 'black' } } as const;
const pawn = { kind: 'pawn', color: 'white' } as const;

function profile(state: GameState, square: Square) {
  const piece = pieceAt(state, square);
  assert.ok(piece);
  return pieceProfile(state, square, piece, tile => tile);
}

test('the pawn diagram shows a double-step only while the pawn has an open two-tile move', () => {
  const start = createPosition({ ...kings, d2: pawn });
  const open = profile(start, 'd2');
  assert.deepEqual([...open.moves].sort(), ['d5', 'd6']);
  assert.deepEqual([...open.captures].sort(), ['c5', 'e5']);
  assert.ok(open.statuses.includes('Double-step available.'));

  const blocked = profile(createPosition({ ...kings, d2: pawn, d4: pawn }), 'd2');
  assert.deepEqual([...blocked.moves], ['d5']);
  assert.ok(blocked.statuses.includes('Double-step blocked.'));

  const pinned = profile(createPosition({
    c1: kings.h1, h8: kings.h8, d2: pawn, h6: { kind: 'bishop', color: 'black' },
  }), 'd2');
  assert.deepEqual([...pinned.moves], ['d5']);
  assert.ok(pinned.statuses.includes('Double-step blocked.'));

  const moved = applyAction(start, { type: 'move', from: 'd2', to: 'd3' });
  assert.deepEqual([...profile(moved, 'd3').moves], ['d5']);
  assert.ok(profile(moved, 'd3').statuses.includes('Double-step unavailable after the first move.'));
});

test('the diagrams reflect altered move and capture rules', () => {
  const state = createPosition({
    ...kings,
    d2: { ...pawn, effects: [{ kind: topsyTurvyEffect }] },
    e2: { kind: 'bishop', color: 'white', effects: [{ kind: vowAbstentionEffect }] },
    f2: { kind: 'knight', color: 'white' },
  }, { terrain: { f2: 'lowered' } });
  const topsy = profile(state, 'd2');
  assert.deepEqual([...topsy.moves].sort(), ['b6', 'c5', 'e5', 'f6']);
  assert.deepEqual([...topsy.captures], ['d5']);
  assert.equal(profile(state, 'e2').captures.size, 0);
  const loweredKnight = profile(state, 'f2');
  assert.deepEqual([...loweredKnight.moves].sort(), ['c4', 'd3', 'd5', 'e4']);
  assert.deepEqual([...loweredKnight.captures].sort(), ['c4', 'd3', 'd5', 'e4']);
});

test('jumper diagrams mark the piece to jump over as the capture tile', () => {
  const state = createPosition({
    ...kings,
    d2: { kind: 'jumper', color: 'black' },
    e2: { kind: 'crownedJumper', color: 'white' },
  });
  assert.deepEqual([...profile(state, 'd2').captures].sort(), ['c3', 'e3']);
  assert.ok(profile(state, 'e2').captures.has('a1'));
  assert.ok(profile(state, 'e2').captures.has('g7'));
  assert.ok(!profile(state, 'e2').captures.has('d5'));
});

test('promotion line and zone remain distinct when the board expands, rotates, or moves the goalpost', () => {
  const { board } = createPosition(kings);
  const sideways = squareAt(8, 7);
  const beyond = squareAt(0, 8);
  const expanded = board.withTiles([sideways, beyond]);
  assert.equal(expanded.isPromotionLine(sideways, 'white'), true);
  assert.equal(expanded.isPromotionLine(beyond, 'white'), false);
  assert.equal(expanded.isPromotionTile(beyond, 'white'), true);
  const extended = expanded.withExtendedPromotionLine('white').rotated(1);
  assert.equal(extended.isPromotionLine('h7', 'white'), true);
  assert.equal(extended.isPromotionLine('h8', 'white'), false);
  assert.equal(extended.isPromotionTile('h8', 'white'), true);
  assert.equal(extended.isPromotionLine('a1', 'black'), true);
});
