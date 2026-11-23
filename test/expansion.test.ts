import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyAction, boardRotationCard, createPosition, expansionCard, legalActions, pieceAt,
  raiseTileCard, rotateSquare, squareAt, squareCoordinates,
} from '../src/engine.ts';
import { terrainMeshes } from '../ui/board-meshes.ts';
import { fitTileSize } from '../ui/board-scene.ts';

const kings = { a1: { color: 'white', kind: 'king' }, g8: { color: 'black', kind: 'king' } } as const;
const rook = { color: 'white', kind: 'rook' } as const;

test('Expansion places one empty tile along a shared edge and consumes a turn', () => {
  const state = createPosition({ ...kings, h4: rook }, { hands: { white: [expansionCard], black: [expansionCard] } });
  const targets = legalActions(state).flatMap(action => action.type === 'playCard' ? [action.target] : []);
  assert.equal(targets.length, 32);
  assert.ok(targets.includes(squareAt(8, 3)));
  assert.ok(targets.includes(squareAt(0, -1)));
  for (const square of ['h4', squareAt(8, 8), squareAt(9, 3)] as const) {
    assert.throws(() => applyAction(state, { type: 'playCard', card: expansionCard, target: square }), /Illegal action/);
  }
  const first = squareAt(8, 3);
  const next = applyAction(state, { type: 'playCard', card: expansionCard, target: first });
  assert.equal(next.board.tiles.length, 65);
  assert.equal(next.board.terrainAt(first), 'normal');
  assert.equal(pieceAt(next, first), null);
  assert.equal(state.board.hasTile(first), false);
  assert.equal(next.turn, 'black');
  assert.deepEqual(next.hands.white, []);
  const farther = squareAt(9, 3);
  const extended = applyAction(next, { type: 'playCard', card: expansionCard, target: farther });
  const moved = applyAction(extended, { type: 'move', from: 'h4', to: farther });
  assert.equal(pieceAt(moved, farther), pieceAt(state, 'h4'));
});

test('a sliding piece cannot cross a gap between playable tiles', () => {
  const gap = squareAt(8, 3);
  const farther = squareAt(9, 3);
  const aroundGap = [squareAt(8, 4), squareAt(9, 4), farther];
  const state = createPosition({ ...kings, h4: rook }, { extraTiles: aroundGap, hands: { white: [expansionCard] } });
  assert.equal(state.board.hasTile(farther), true);
  assert.throws(() => applyAction(state, { type: 'move', from: 'h4', to: farther }), /Illegal action/);
  const placements = legalActions(state).filter(action => action.type === 'playCard' && action.target === gap);
  assert.equal(placements.length, 1);
  const filled = applyAction(state, placements[0]);
  const replied = applyAction(filled, { type: 'move', from: 'g8', to: 'g7' });
  assert.doesNotThrow(() => applyAction(replied, { type: 'move', from: 'h4', to: farther }));
});

test('pawns promote at the new forward edge and terrain cards can target extension tiles', () => {
  const edge = squareAt(4, 8);
  const state = createPosition({ ...kings, e7: { color: 'white', kind: 'pawn' } }, {
    extraTiles: [edge], hands: { black: [raiseTileCard] },
  });
  const advanced = applyAction(state, { type: 'move', from: 'e7', to: 'e8' });
  assert.equal(pieceAt(advanced, 'e8')?.kind, 'pawn');
  const raised = applyAction(advanced, { type: 'playCard', card: raiseTileCard, target: edge });
  const promoted = applyAction(raised, { type: 'move', from: 'e8', to: edge, promotion: 'rook' });
  assert.equal(pieceAt(promoted, edge)?.kind, 'rook');
  assert.equal(promoted.board.terrainAt(edge), 'raised');
});

test('Three-Ring Circus rotates added tiles, terrain and pieces around the starting center', () => {
  const tile = squareAt(8, 3);
  const state = createPosition({ ...kings, [tile]: rook }, {
    extraTiles: [tile], terrain: { [tile]: 'raised' }, hands: { white: [boardRotationCard], black: [expansionCard] },
  });
  const turned = applyAction(state, { type: 'playCard', card: boardRotationCard });
  const rotated = rotateSquare(tile, 1);
  assert.deepEqual(squareCoordinates(rotated), [3, -1]);
  assert.equal(turned.board.hasTile(tile), false);
  assert.equal(turned.board.terrainAt(rotated), 'raised');
  assert.equal(pieceAt(turned, rotated), pieceAt(state, tile));
  const extension = squareAt(3, -2);
  const extended = applyAction(turned, { type: 'playCard', card: expansionCard, target: extension });
  assert.equal(extended.board.hasTile(rotateSquare(extension, 1)), true);
  assert.equal(pieceAt(extended, rotateSquare(tile, 2)), pieceAt(state, tile));
});

test('camera fits a long extension at multiple angles while keeping the regular board scale', () => {
  const initial = createPosition(kings).board;
  const standard = fitTileSize(initial.tiles, 600, 550, Math.PI / 4, 0.6);
  assert.equal(standard, 48);
  const near = initial.withTiles([squareAt(8, 3)]);
  assert.equal(fitTileSize(near.tiles, 600, 550, 0, 0.6), standard);
  const grown = initial.withTiles(Array.from({ length: 12 }, (_, index) => squareAt(index + 8, 3)));
  for (const yaw of [0, Math.PI / 4, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
    const size = fitTileSize(grown.tiles, 600, 550, yaw, 0.6);
    assert.ok(size < standard);
    const x = 16 * Math.cos(yaw) - 0.5 * Math.sin(yaw);
    const y = -(16 * Math.sin(yaw) + 0.5 * Math.cos(yaw)) * Math.cos(0.6);
    assert.ok(Math.abs(x * size) < 300);
    assert.ok(550 * 0.49 - y * size > 0 && 550 * 0.49 - y * size < 550);
  }
  const { tops } = terrainMeshes(grown.tiles, {});
  assert.equal(tops.normal.light.length + tops.normal.dark.length, grown.tiles.length * 36);
});
