import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyAction, boardRotationCard, createGame, createPosition, rotateSquare, squareAt } from '../src/engine.ts';
import { replayTurn } from '../src/multiplayer/game.ts';
import {
  advanceKnightAppearances, knightMotion, knightRoute, knightTurnEnd, knightTurnStart, knightYaw,
} from '../ui/knight-motion.ts';

function assertYaw(actual: number, expected: number) {
  assert.ok(Math.abs(Math.sin(actual) - Math.sin(expected)) < 1e-9);
  assert.ok(Math.abs(Math.cos(actual) - Math.cos(expected)) < 1e-9);
}

test('knights face forward and the short leg sets their new heading in all directions', () => {
  assertYaw(knightYaw('white', 0), -Math.PI / 2);
  assertYaw(knightYaw('black', 0), Math.PI / 2);
  for (const [dx, dr] of [[1, 2], [1, -2], [-1, 2], [-1, -2], [2, 1], [2, -1], [-2, 1], [-2, -1]]) {
    const from = 'd4';
    const to = squareAt(3 + dx, 3 + dr);
    const route = knightRoute(from, to)!;
    const horizontalFirst = Math.abs(dx) === 2;
    assert.deepEqual(route.path, [from, squareAt(3 + (horizontalFirst ? dx : 0), 3 + (horizontalFirst ? 0 : dr)), to]);
    assertYaw(route.firstYaw, Math.atan2(horizontalFirst ? 0 : -dr, horizontalFirst ? dx : 0));
    assertYaw(route.lastYaw, Math.atan2(horizontalFirst ? -dr : 0, horizontalFirst ? 0 : dx));
  }
  assert.deepEqual(knightRoute('9,4', 'h4')?.path, ['9,4', 'h5', 'h4']);
  assert.equal(knightRoute('d4', 'e5'), undefined);
});

test('one leap carries the knight to the corner, where it turns before the short leg', () => {
  const route = knightRoute('b1', 'c3')!;
  const startYaw = Math.PI;
  const start = knightMotion(0, startYaw, route);
  const turning = knightMotion((knightTurnStart + knightTurnEnd) / 2, startYaw, route);
  const corner = knightMotion(knightTurnStart, startYaw, route);
  const turned = knightMotion(knightTurnEnd, startYaw, route);
  const landing = knightMotion(1, startYaw, route);
  assert.deepEqual(start, { cursor: 0, yaw: startYaw, lift: 0 });
  assert.equal(corner.cursor, 1);
  assert.equal(turning.cursor, 1);
  assert.equal(turned.cursor, 1);
  assert.equal(turning.lift, 1);
  assertYaw(corner.yaw, -Math.PI / 2);
  assertYaw(turning.yaw, -Math.PI / 4);
  assertYaw(turned.yaw, 0);
  assert.deepEqual(landing, { cursor: 2, yaw: 0, lift: 0 });
});

test('replayed moves keep the same knight heading and a circus tick carries it with the board', () => {
  const initial = createGame({ white: [boardRotationCard] });
  const first = { type: 'playCard', card: boardRotationCard } as const;
  const rotated = applyAction(initial, first);
  const move = { type: 'move', from: 'h7', to: 'f6' } as const;
  const afterMove = applyAction(rotated, move);
  const packet = { type: 'accepted', generation: 1, ply: 2, action: move, rolls: [] } as const;
  const replayed = replayTurn(rotated, packet);
  const initialAppearance = advanceKnightAppearances(new Map(), initial.board, first, rotated);
  const direct = advanceKnightAppearances(initialAppearance, rotated.board, move, afterMove);
  const remote = advanceKnightAppearances(initialAppearance, rotated.board, move, replayed);
  assert.deepEqual(remote, direct);
  assert.equal(initialAppearance.size, 0);
  const knight = replayed.board.at(rotateSquare('f6', 1))!;
  assert.equal(knight.kind, 'knight');
  assertYaw(knightYaw(knight.color, rotated.board.orientation, remote.get(knight.id)?.heading), Math.PI / 2);
  assertYaw(knightYaw(knight.color, replayed.board.orientation, remote.get(knight.id)?.heading), Math.PI);
});

test('Polymorph resets the appearance of the piece to a forward-facing knight', () => {
  const before = createPosition({
    e1: { kind: 'king', color: 'white' }, e8: { kind: 'king', color: 'black' },
    c1: { kind: 'bishop', color: 'white', id: 'polymorph-target' },
  }, { hands: { white: ['polymorph'] } });
  const action = { type: 'playCard', card: 'polymorph', target: 'c1' } as const;
  const next = applyAction(before, action);
  const old = new Map([['polymorph-target', { birthPly: 0, heading: Math.PI }]]);
  const appearance = advanceKnightAppearances(old, before.board, action, next).get('polymorph-target');
  assert.deepEqual(appearance, { birthPly: 1 });
  assertYaw(knightYaw('white', next.board.orientation, appearance?.heading), -Math.PI / 2);
});
