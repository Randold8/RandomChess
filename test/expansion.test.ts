import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyAction, boardRotationCard, createPosition, expansionCard, legalActions, pieceAt,
  moveTheGoalpostCard, raiseTileCard, rotateSquare, squareAt, squareCoordinates,
} from '../src/engine.ts';
import { expansionBorderMesh, terrainMeshes } from '../ui/board-meshes.ts';
import { fitTileSize, matchViewportTileSize } from '../ui/board-scene.ts';

const kings = { a1: { color: 'white', kind: 'king' }, g8: { color: 'black', kind: 'king' } } as const;
const rook = { color: 'white', kind: 'rook' } as const;

test('Expansion adds a full strip along a shared edge and consumes a turn', () => {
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
  assert.equal(next.board.tiles.length, 72);
  assert.ok(Array.from({ length: 8 }, (_, rank) => squareAt(8, rank)).every(tile => next.board.hasTile(tile)));
  assert.equal(next.board.terrainAt(first), 'normal');
  assert.equal(pieceAt(next, first), null);
  assert.equal(state.board.hasTile(first), false);
  assert.equal(next.turn, 'black');
  assert.deepEqual(next.hands.white, []);
  const farther = squareAt(9, 3);
  const extended = applyAction(next, { type: 'playCard', card: expansionCard, target: farther });
  assert.equal(extended.board.tiles.length, 80);
  const moved = applyAction(extended, { type: 'move', from: 'h4', to: farther });
  assert.equal(pieceAt(moved, farther), pieceAt(state, 'h4'));
  const south = applyAction(next, { type: 'playCard', card: expansionCard, target: squareAt(8, -1) });
  assert.equal(south.board.tiles.length, 81);
  assert.ok(Array.from({ length: 9 }, (_, file) => squareAt(file, -1)).every(tile => south.board.hasTile(tile)));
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

test('all squares in a partial Expansion column select the same strip and fill just its gaps', () => {
  const built = squareAt(8, 3);
  const beyond = squareAt(9, 3);
  const state = createPosition({ ...kings, [built]: rook }, {
    extraTiles: [built, beyond], terrain: { [built]: 'raised' }, hands: { white: [expansionCard] },
  });
  const row = state.board.expansionRows().find(edge => edge.tiles.includes(built));
  assert.ok(row);
  assert.equal(row.horizontal, false);
  assert.equal(row.tiles.length, 8);
  assert.equal(row.missing.length, 7);
  assert.ok(!row.missing.includes(built));
  const expanded = applyAction(state, { type: 'playCard', card: expansionCard, target: row.missing[0] });
  for (const target of row.tiles) {
    const selected = applyAction(state, { type: 'playCard', card: expansionCard, target });
    assert.deepEqual(selected.board.tiles, expanded.board.tiles);
    assert.equal(pieceAt(selected, built), pieceAt(state, built));
    assert.equal(selected.board.terrainAt(built), 'raised');
  }
  assert.throws(() => applyAction(state, { type: 'playCard', card: expansionCard, target: beyond }), /Illegal action/);
});

test('the Expansion preview outline caps only the ends of the strip', () => {
  const middle = expansionBorderMesh(false, false);
  assert.equal(middle.length, 72);
  assert.equal(expansionBorderMesh(true, false).length, middle.length + 36);
  assert.equal(expansionBorderMesh(false, true).length, middle.length + 36);
});

test('promotion stays on the back rank and includes tiles beside and beyond it', () => {
  const edge = squareAt(4, 8);
  const side = squareAt(8, 7);
  const gap = squareAt(8, 6);
  const state = createPosition({ ...kings, e7: { color: 'white', kind: 'pawn' } }, {
    extraTiles: [edge, side, gap],
  });
  assert.deepEqual(state.board.tileAt(edge)?.promotes, { white: true, black: false });
  assert.equal(state.board.isPromotionTile(side, 'white'), true);
  assert.equal(state.board.isPromotionTile(gap, 'white'), false);
  assert.throws(() => applyAction(state, { type: 'move', from: 'e7', to: 'e8' }), /Illegal action/);
  assert.equal(pieceAt(applyAction(state, { type: 'move', from: 'e7', to: 'e8', promotion: 'king' }), 'e8')?.isKing, true);

  const onBackRank = createPosition({ ...kings, e8: { color: 'white', kind: 'pawn' } }, {
    extraTiles: [edge], hands: { black: [raiseTileCard] }, turn: 'black',
  });
  const raised = applyAction(onBackRank, { type: 'playCard', card: raiseTileCard, target: edge });
  const promoted = applyAction(raised, { type: 'move', from: 'e8', to: edge, promotion: 'rook' });
  assert.equal(pieceAt(promoted, edge)?.kind, 'rook');
  assert.equal(promoted.board.terrainAt(edge), 'raised');
});

test('Move the Goalpost extends each player’s promotion zone and stays fixed during rotation', () => {
  const side = squareAt(8, 6);
  const state = createPosition(kings, {
    hands: { white: [moveTheGoalpostCard, expansionCard], black: [moveTheGoalpostCard, boardRotationCard] },
  });
  const white = applyAction(state, { type: 'playCard', card: moveTheGoalpostCard });
  const black = applyAction(white, { type: 'playCard', card: moveTheGoalpostCard });
  assert.equal(state.board.isPromotionTile('e7', 'white'), false);
  assert.equal(white.board.isPromotionTile('e7', 'white'), true);
  assert.equal(white.board.isPromotionTile('e2', 'black'), false);
  assert.equal(black.board.isPromotionTile('e2', 'black'), true);
  assert.equal(black.board.isPromotionTile('e6', 'white'), false);
  assert.equal(black.board.isPromotionTile('e3', 'black'), false);
  const expanded = applyAction(black, { type: 'playCard', card: expansionCard, target: side });
  assert.equal(expanded.board.isPromotionTile(side, 'white'), true);
  const rotated = applyAction(expanded, { type: 'playCard', card: boardRotationCard, endRotation: 1 });
  assert.deepEqual(rotated.board.tileAt(rotateSquare(side, 1))?.promotes, { white: false, black: true });
  assert.equal(rotated.board.isPromotionTile('e7', 'white'), true);
  assert.equal(rotated.board.isPromotionTile('e2', 'black'), true);
  assert.equal(rotated.board.isPromotionTile('e6', 'white'), false);
});

test('Three-Ring Circus rotates added tiles, terrain and pieces around the starting center', () => {
  const tile = squareAt(8, 3);
  const state = createPosition({ ...kings, [tile]: rook }, {
    extraTiles: [tile], terrain: { [tile]: 'raised' }, hands: { white: [boardRotationCard], black: [expansionCard] },
  });
  const turned = applyAction(state, { type: 'playCard', card: boardRotationCard, endRotation: 1 });
  const rotated = rotateSquare(tile, 1);
  assert.deepEqual(squareCoordinates(rotated), [3, -1]);
  assert.equal(turned.board.hasTile(tile), false);
  assert.equal(turned.board.terrainAt(rotated), 'raised');
  assert.equal(pieceAt(turned, rotated), pieceAt(state, tile));
  const extension = squareAt(2, -1);
  const extended = applyAction(turned, { type: 'playCard', card: expansionCard, target: extension });
  assert.equal(extended.board.hasTile(extension), true);
  assert.equal(extended.board.hasTile(squareAt(3, -2)), false);
  assert.equal(extended.board.tiles.length, 72);
  assert.equal(pieceAt(extended, rotated), pieceAt(state, tile));
});

test('match camera fills wide and narrow stages while keeping square tiles in frame', () => {
  const wide = matchViewportTileSize(832, 500);
  assert.ok(wide * 8 > 450);
  assert.ok(wide * (4 * 0.84 + 1.55 * Math.sqrt(1 - 0.84 ** 2)) < 0.53 * 500);
  assert.equal(wide, matchViewportTileSize(1024, 500));
  const narrow = matchViewportTileSize(320, 500);
  assert.ok(narrow * 8 > 270);
  assert.ok(narrow * 8.46 < 320);
  assert.equal(matchViewportTileSize(832, 0), 0);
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
