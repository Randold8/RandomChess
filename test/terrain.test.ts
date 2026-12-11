import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  applyAction, boardRotationCard, createGame, createPosition, isInCheck, legalActions, lowerTileCard, lowerTileOnce, pieceAt, raiseTileCard,
  rotateSquare, squareAt, squareCoordinates, standardRules,
} from '../src/engine.ts';
import type { GameState, PieceSetup, Square } from '../src/engine.ts';
import { boardMeshes, terrainHeight, terrainMeshes } from '../ui/board-meshes.ts';
import { planTileSlide } from '../ui/board-scene.ts';

const whiteKing = { color: 'white', kind: 'king' } as const;
const blackKing = { color: 'black', kind: 'king' } as const;
const kings = { a1: whiteKing, h8: blackKing };
const whiteRook = { color: 'white', kind: 'rook' } as const;
const whitePawn = { color: 'white', kind: 'pawn' } as const;
const blackPawn = { color: 'black', kind: 'pawn' } as const;
const whiteKnight = { color: 'white', kind: 'knight' } as const;

function move(state: GameState, from: Square, to: Square) {
  return applyAction(state, { type: 'move', from, to });
}

test('raised terrain blocks rays, including check, and can be entered from one adjacent square', () => {
  const terrain = { d4: 'raised' } as const;
  const state = createPosition({ a1: whiteKing, d8: blackKing, d2: whiteRook }, { terrain });
  assert.equal(isInCheck(state, 'black'), false);
  assert.doesNotThrow(() => move(state, 'd2', 'd3'));
  assert.throws(() => move(state, 'd2', 'd4'), /Illegal action/);
  assert.throws(() => move(state, 'd2', 'd5'), /Illegal action/);

  const adjacent = createPosition({ ...kings, d3: whiteRook, d4: blackPawn }, { terrain });
  const climbed = move(adjacent, 'd3', 'd4');
  assert.equal(pieceAt(climbed, 'd4'), pieceAt(adjacent, 'd3'));
  assert.equal(climbed.turn, 'black');
});

test('pieces on raised tiles can travel normally over level terrain and descend into a lowered tile', () => {
  const terrain = { d2: 'raised', d4: 'raised', d6: 'lowered' } as const;
  const state = createPosition({ a1: whiteKing, d8: blackKing, d2: whiteRook }, { terrain });
  assert.equal(isInCheck(state, 'black'), true);
  assert.throws(() => move(state, 'd2', 'd4'), /Illegal action/);
  const descended = move(state, 'd2', 'd6');
  assert.equal(pieceAt(descended, 'd6'), pieceAt(state, 'd2'));
  assert.equal(isInCheck(descended, 'black'), false);

  const blocked = createPosition({ ...kings, d2: whiteRook, d4: whitePawn }, { terrain });
  assert.throws(() => move(blocked, 'd2', 'd6'), /Illegal action/);
});

test('lowered tiles leave rays open, and a piece can escape to an adjacent square by capturing normally', () => {
  const state = createPosition({ ...kings, d2: whiteRook }, { terrain: { d4: 'lowered' } });
  assert.doesNotThrow(() => move(state, 'd2', 'd6'));
  const entered = move(state, 'd2', 'd4');
  assert.equal(entered.board.terrainAt('d4'), 'lowered');

  const trapped = createPosition({ ...kings, d4: whiteRook, d5: blackPawn }, { terrain: { d4: 'lowered' } });
  assert.throws(() => move(trapped, 'd4', 'f4'), /Illegal action/);
  assert.throws(() => move(trapped, 'd4', 'e5'), /Illegal action/);
  assert.equal(pieceAt(move(trapped, 'd4', 'd5'), 'd5'), pieceAt(trapped, 'd4'));
});

test('a pawn in a lowered tile can step out, but cannot double-step, capture, or give check', () => {
  const state = createPosition({
    a1: whiteKing, d3: blackKing, e2: whitePawn, f3: blackPawn,
  }, { terrain: { e2: 'lowered' } });
  assert.equal(isInCheck(state, 'black'), false);
  assert.throws(() => move(state, 'e2', 'f3'), /Illegal action/);
  assert.throws(() => move(state, 'e2', 'e4'), /Illegal action/);
  assert.doesNotThrow(() => move(state, 'e2', 'e3'));

  const blocked = createPosition({ ...kings, e2: whitePawn }, { terrain: { e3: 'raised' } });
  assert.throws(() => move(blocked, 'e2', 'e4'), /Illegal action/);
  assert.doesNotThrow(() => move(blocked, 'e2', 'e3'));
});

test('a pawn in a lowered tile cannot capture en passant', () => {
  const state = createPosition({ ...kings, e5: whitePawn, d7: blackPawn }, {
    turn: 'black', terrain: { e5: 'lowered' },
  });
  const offered = move(state, 'd7', 'd5');
  assert.equal(offered.enPassant, 'd6');
  assert.throws(() => move(offered, 'e5', 'd6'), /Illegal action/);
});

test('a knight can leap over a raised tile and can land in a pit', () => {
  const above = createPosition({ ...kings, c3: whiteKnight }, { terrain: { c4: 'raised', d5: 'raised', b5: 'lowered' } });
  assert.doesNotThrow(() => move(above, 'c3', 'b5'));
  assert.throws(() => move(above, 'c3', 'd5'), /Illegal action/);

  const checked = createPosition({ ...kings, b5: blackKing, h8: undefined, c3: whiteKnight }, {
    terrain: { b5: 'raised' },
  });
  assert.equal(isInCheck(checked, 'black'), false);
});

test('a lowered knight can step or capture on any orthogonally adjacent tile', () => {
  const below = createPosition({ ...kings, c3: whiteKnight, c4: blackPawn }, {
    terrain: { c3: 'lowered', c4: 'raised', b3: 'lowered' },
  });
  const steps = legalActions(below).flatMap(action => action.type === 'move' && action.from === 'c3' ? [action.to] : []);
  assert.deepEqual(steps.sort(), ['b3', 'c2', 'c4', 'd3']);
  for (const to of steps) {
    const stepped = move(below, 'c3', to);
    assert.equal(pieceAt(stepped, 'c3'), null);
    assert.equal(pieceAt(stepped, to), pieceAt(below, 'c3'));
    assert.equal(stepped.turn, 'black');
  }
  assert.throws(() => move(below, 'c3', 'd4'), /Illegal action/);
  assert.throws(() => move(below, 'c3', 'd5'), /Illegal action/);

  const blocked = createPosition({ ...kings, c3: whiteKnight, d3: whitePawn }, { terrain: { c3: 'lowered' } });
  assert.throws(() => move(blocked, 'c3', 'd3'), /Illegal action/);
  const escaped = move(move(below, 'c3', 'd3'), 'h8', 'h7');
  assert.doesNotThrow(() => move(escaped, 'd3', 'f4'));
  assert.throws(() => move(escaped, 'd3', 'd4'), /Illegal action/);
});

test('a lowered knight gives check only along its orthogonal steps', () => {
  for (const [square, checked] of [['c4', true], ['d4', false], ['d5', false]] as const) {
    const state = createPosition({ a1: whiteKing, [square]: blackKing, c3: whiteKnight }, { terrain: { c3: 'lowered' } });
    assert.equal(isInCheck(state, 'black'), checked);
  }
});

test('a knight escaping a pit must keep its king safe', () => {
  const state = createPosition({
    e1: whiteKing, e3: whiteKnight, a8: blackKing, e8: { color: 'black', kind: 'rook' },
  }, { terrain: { e3: 'lowered' } });
  assert.throws(() => move(state, 'e3', 'f3'), /Illegal action/);
  assert.doesNotThrow(() => move(state, 'e3', 'e2'));
});

test('a jumper stops its chain in a lowered tile and cannot jump from it', () => {
  const jumper: PieceSetup = { color: 'white', kind: 'jumper' };
  const state = createPosition({ ...kings, c3: jumper, d4: blackPawn, f6: blackPawn }, { terrain: { e5: 'lowered' } });
  const jump = (path: Square[]) => applyAction(state, { type: 'jump', from: 'c3', path });
  assert.throws(() => jump(['e5', 'g7']), /Illegal action/);
  const landed = jump(['e5']);
  const whiteTurn = move(landed, 'h8', 'h7');
  assert.throws(() => applyAction(whiteTurn, { type: 'jump', from: 'e5', path: ['g7'] }), /Illegal action/);
  assert.doesNotThrow(() => move(whiteTurn, 'e5', 'd6'));

  const blocked = createPosition({ ...kings, c3: jumper, d4: blackPawn }, { terrain: { d4: 'raised' } });
  assert.equal(legalActions(blocked).some(action => action.type === 'jump'), false);
});

test('raised terrain blocks a crowned jumper’s ray and a lowered landing ends its chain', () => {
  const pieces = {
    a1: whiteKing, h7: blackKing, b2: { color: 'white', kind: 'crownedJumper' } as const, d4: blackPawn, g7: blackPawn,
  };
  const blocked = createPosition(pieces, { terrain: { c3: 'raised' } });
  assert.doesNotThrow(() => move(blocked, 'b2', 'c3'));
  assert.equal(legalActions(blocked).some(action => action.type === 'jump'), false);

  const state = createPosition(pieces, { terrain: { e5: 'lowered' } });
  const jump = (path: Square[]) => applyAction(state, { type: 'jump', from: 'b2', path });
  const landed = jump(['e5']);
  assert.equal(pieceAt(landed, 'e5')?.kind, 'crownedJumper');
  assert.equal(pieceAt(landed, 'g7'), pieceAt(state, 'g7'));
  assert.throws(() => jump(['e5', 'h8']), /Illegal action/);
  assert.equal(pieceAt(jump(['f6', 'h8']), 'h8')?.kind, 'crownedJumper');
});

test('castling requires level squares even when an adjacent climb is otherwise legal', () => {
  const state = createPosition({ e1: whiteKing, h1: whiteRook, h8: blackKing }, {
    terrain: { f1: 'raised' }, castling: { white: ['kingSide'] },
  });
  assert.throws(() => move(state, 'e1', 'g1'), /Illegal action/);
  assert.doesNotThrow(() => move(state, 'e1', 'f1'));

  const before = createPosition({ e1: whiteKing, h1: whiteRook, h8: blackKing }, {
    turn: 'black', hands: { black: [lowerTileCard] }, castling: { white: ['kingSide'] },
  });
  const gap = applyAction(before, { type: 'playCard', card: lowerTileCard, target: 'f1', choices: ['f1'] });
  assert.equal(gap.board.hasTile('f1'), false);
  assert.ok(!legalActions(gap).some(action => action.type === 'move' && action.from === 'e1' && action.to === 'g1'));
});

test('terrain is immutable, can change in a card plan, and turns with Three-Ring Circus', () => {
  const rules = standardRules.with({
    cards: { raise: { *plans() { yield { changes: {}, terrain: { e4: 'raised' } as const }; } } },
  });
  const checked = createPosition({ e1: whiteKing, h8: blackKing, e8: { color: 'black', kind: 'rook' } }, {
    rules, hands: { white: ['raise'] },
  });
  assert.equal(isInCheck(checked), true);
  const after = applyAction(checked, { type: 'playCard', card: 'raise' });
  assert.equal(isInCheck(after, 'white'), false);
  assert.equal(checked.board.terrainAt('e4'), 'normal');
  assert.equal(after.board.withTerrain({ e4: 'normal' }).hasTerrain, false);

  const layout = { d2: 'raised', g5: 'lowered' } as const;
  const initial = createPosition({ ...kings, d2: whitePawn }, { terrain: layout, hands: { white: [boardRotationCard] } });
  const rotated = applyAction(initial, { type: 'playCard', card: boardRotationCard, endRotation: 1 });
  assert.equal(rotated.board.terrainAt(rotateSquare('d2', 1)), 'raised');
  assert.equal(rotated.board.terrainAt(rotateSquare('g5', 1)), 'lowered');
  assert.equal(pieceAt(rotated, rotateSquare('d2', 1)), pieceAt(initial, 'd2'));
  assert.equal(initial.board.terrainAt('d2'), 'raised');
});

test('Lower Tile can lower two tiles or lower the same tile twice in one turn', () => {
  const initial = createPosition({ ...kings, d2: whitePawn }, {
    hands: { white: [raiseTileCard, lowerTileCard], black: [lowerTileCard] },
  });
  const pawn = pieceAt(initial, 'd2')!;
  const raised = applyAction(initial, { type: 'playCard', card: raiseTileCard, target: 'd2' });
  assert.equal(raised.board.terrainAt('d2'), 'raised');
  assert.equal(initial.board.terrainAt('d2'), 'normal');
  assert.equal(pieceAt(raised, 'd2'), pawn);
  assert.equal(raised.board.hasMoved(pawn.id), false);
  assert.equal(raised.turn, 'black');
  assert.equal(raised.ply, 1);
  assert.deepEqual(raised.hands.white, [lowerTileCard]);

  const leveled = applyAction(raised, { type: 'playCard', card: lowerTileCard, target: 'd2', choices: ['e4'] });
  assert.equal(leveled.board.terrainAt('d2'), 'normal');
  assert.equal(leveled.board.terrainAt('e4'), 'lowered');
  const lowered = applyAction(leveled, { type: 'playCard', card: lowerTileCard, target: 'd2', choices: ['d2'] });
  assert.equal(lowered.board.hasTile('d2'), false);
  assert.equal(pieceAt(lowered, 'd2'), null);
  assert.equal(lowered.graveyards.white.pawn, 1);
  assert.deepEqual(lowered.effectRemovals, [{ effect: lowerTileCard, square: 'd2', piece: pawn }]);
  assert.equal(lowered.board.terrain.d2, undefined);

  const pit = createPosition(kings, { terrain: { d4: 'lowered' }, hands: { white: [raiseTileCard] } });
  const filled = applyAction(pit, { type: 'playCard', card: raiseTileCard, target: 'd4' });
  assert.equal(filled.board.terrainAt('d4'), 'normal');
});

test('double lowering leaves a hole through the board surface, backing, and floor shadow', () => {
  function hasSurfaceAt(vertices: readonly number[], square: Square): boolean {
    const [file, rank] = squareCoordinates(square);
    const x = file - 3.5;
    const z = 3.5 - rank;
    for (let i = 0; i < vertices.length; i += 18) {
      if (vertices[i + 4] === 0) continue;
      const xs = [vertices[i], vertices[i + 6], vertices[i + 12]];
      const zs = [vertices[i + 2], vertices[i + 8], vertices[i + 14]];
      if (Math.min(...xs) < x && x < Math.max(...xs) && Math.min(...zs) < z && z < Math.max(...zs)) return true;
    }
    return false;
  }

  for (const extraTiles of [[], [squareAt(9, 4)]]) {
    const before = createPosition(kings, { extraTiles, hands: { white: [lowerTileCard] } });
    const after = applyAction(before, { type: 'playCard', card: lowerTileCard, target: 'd4', choices: ['d4'] });
    const shape = terrainMeshes(after.board.tiles, after.board.terrain);
    const meshes = [shape.rim, shape.trim, shape.walls, shape.tops.normal.light, shape.tops.normal.dark, boardMeshes().perimeterShadow];
    assert.equal(after.board.hasTerrain, false);
    assert.ok(meshes.every(mesh => !hasSurfaceAt(mesh, 'd4')));
    assert.ok(hasSurfaceAt(shape.rim, 'e4'));
  }
});

test('Lower Tile previews the first descent and sinks the tile on the second', () => {
  const start = createPosition({ ...kings, d4: whitePawn }, { hands: { white: [lowerTileCard] } });
  const preview = lowerTileOnce(start.board, 'd4');
  const first = planTileSlide(start.board, preview);
  assert.equal(first.removed.size, 0);
  assert.equal(first.heightsAt(0).d4, terrainHeight('normal'));
  assert.equal(first.heightsAt(1).d4, terrainHeight('lowered'));
  assert.equal(preview.at('d4'), start.board.at('d4'));
  assert.equal(start.board.terrainAt('d4'), 'normal');

  const same = applyAction(start, { type: 'playCard', card: lowerTileCard, target: 'd4', choices: ['d4'] });
  const sink = planTileSlide(preview, same.board);
  assert.deepEqual([...sink.removed], ['d4']);
  assert.equal(sink.heightsAt(0).d4, first.heightsAt(1).d4);
  assert.ok(sink.heightsAt(1).d4! < sink.heightsAt(0.5).d4!);
  assert.equal(same.board.hasTile('d4'), false);
  assert.equal(same.ply, start.ply + 1);

  const different = applyAction(start, { type: 'playCard', card: lowerTileCard, target: 'd4', choices: ['e4'] });
  const second = planTileSlide(preview, different.board);
  assert.equal(second.removed.size, 0);
  assert.equal(second.heightsAt(0).d4, undefined);
  assert.equal(second.heightsAt(0).e4, terrainHeight('normal'));
  assert.equal(second.heightsAt(1).e4, terrainHeight('lowered'));
});

test('elevation cards respect height limits and can expose or protect a king', () => {
  const pieces = { e1: whiteKing, h8: blackKing, e8: { color: 'black', kind: 'rook' } } as const;
  const hands = { white: [raiseTileCard, lowerTileCard] };
  const lower = { type: 'playCard', card: lowerTileCard, target: 'e4', choices: ['a5'] } as const;
  const raise = { type: 'playCard', card: raiseTileCard, target: 'e4' } as const;
  const checked = createPosition(pieces, { hands });
  assert.equal(isInCheck(checked), true);
  assert.equal(isInCheck(applyAction(checked, raise), 'white'), false);
  const protectedKing = createPosition(pieces, { terrain: { e4: 'raised', d4: 'lowered' }, hands });
  assert.equal(isInCheck(protectedKing), false);
  assert.equal(isInCheck(applyAction(protectedKing, lower), 'white'), true);
  assert.throws(() => applyAction(protectedKing, raise), /Illegal action/);
  assert.throws(() => applyAction(protectedKing, { ...lower, target: 'd4', choices: ['d4'] }), /Illegal action/);
  const pitRemoved = applyAction(protectedKing, { ...lower, target: 'd4' });
  assert.equal(pitRemoved.board.hasTile('d4'), false);
  assert.deepEqual(protectedKing.hands.white, hands.white);
});

test('an elevation card changes the chosen square before the caster’s end rotation', () => {
  const start = createGame({ white: [boardRotationCard, lowerTileCard] });
  const firstTurn = applyAction(start, { type: 'playCard', card: boardRotationCard, endRotation: 1 });
  const reply = applyAction(firstTurn, { type: 'move', from: 'h7', to: 'f6' });
  const ready = applyAction(reply, { type: 'rotateBoard', direction: 1 });
  const target = 'd4';
  const lowered = applyAction(ready, { type: 'playCard', card: lowerTileCard, target, choices: ['a4'], endRotation: 1 });
  assert.equal(lowered.board.orientation, 3);
  assert.equal(firstTurn.board.terrainAt(target), 'normal');
  assert.equal(lowered.board.terrainAt(rotateSquare(target, 1)), 'lowered');
});
