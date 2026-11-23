import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kingFragments } from '../ui/board-meshes.ts';
import { fragmentRotation, simulateKingShatter } from '../ui/king-shatter.ts';

test('the king can fracture into centered meshes with finite vertices and normals', () => {
  const fragments = kingFragments();
  assert.ok(fragments.length >= 12);
  for (const { vertices, center, radius } of fragments) {
    assert.ok(vertices.length > 0 && vertices.length % 18 === 0);
    assert.ok(vertices.every(Number.isFinite));
    assert.ok(center.every(Number.isFinite));
    assert.ok(radius > 0);
  }
});

test('fragments launch, tumble and bounce with fixed steps regardless of render cadence', () => {
  const floor = 0.27;
  const fragments = kingFragments();
  const launch = () => simulateKingShatter(fragments, [0.5, floor, -3.5], Math.PI, () => floor, { random: () => 0.4 });
  const simulation = launch();
  const start = simulation.bodies.map(({ x, y, z }) => [x, y, z]);
  simulation.advanceTo(0.18);
  assert.ok(simulation.bodies.every((part, index) => part.y > start[index][1] && part.angle > 0));
  assert.ok(simulation.bodies.some((part, index) => Math.hypot(part.x - start[index][0], part.z - start[index][2]) > 0.35));
  const matrix = fragmentRotation(simulation.bodies[0]);
  assert.ok(Math.abs(matrix[1]) + Math.abs(matrix[7]) > 0.1);
  assert.ok(Math.abs(Math.hypot(...matrix.slice(0, 3)) - 1) < 1e-9);

  let bounced = false;
  for (let frame = 19; frame <= 140; frame++) {
    const verticalSpeeds = simulation.bodies.map(part => part.vy);
    simulation.advanceTo(frame / 100);
    for (const [index, part] of simulation.bodies.entries()) {
      assert.ok(part.y >= floor + part.radius);
      if (verticalSpeeds[index] < 0 && part.vy > 0) bounced = true;
    }
  }
  assert.ok(bounced);
  const skippedFrames = launch();
  skippedFrames.advanceTo(1.4);
  assert.deepEqual(skippedFrames.bodies, simulation.bodies);
});


test('a fragment ricochets off another piece and can pass above a shorter piece', () => {
  const fragment = { vertices: [], center: [0.1, 0.3, 0] as const, radius: 0.15 };
  const piece = { x: 0.84, y: 0, z: 0, height: 1.1, radius: 0.27 };
  const withPiece = simulateKingShatter([fragment], [0, 0, 0], 0, () => 0, {
    colliders: [piece], random: () => 0.5,
  });
  const overPiece = simulateKingShatter([fragment], [0, 0, 0], 0, () => 0, {
    colliders: [{ ...piece, height: 0.3 }], random: () => 0.5,
  });
  assert.ok(withPiece.bodies[0].vx > 8.5);
  withPiece.advanceTo(0.17);
  overPiece.advanceTo(0.17);
  assert.ok(withPiece.bodies[0].vx < 0);
  assert.ok(withPiece.bodies[0].x < piece.x - piece.radius);
  assert.ok(overPiece.bodies[0].vx > 0);
  assert.ok(overPiece.bodies[0].x > piece.x);
});

test('a fragment at the edge usually aims toward tiles while a high roll keeps its outward path', () => {
  const fragment = { vertices: [], center: [0.1, 0.45, 0] as const, radius: 0.15 };
  const edge = [3.5, 0, 0] as const;
  const boardHeightAt = (x: number, z: number) => x >= -4 && x < 4 && z >= -4 && z < 4 ? 0 : undefined;
  const launch = (preference: number, tiles = boardHeightAt) => {
    let rolls = 0;
    return simulateKingShatter([fragment], edge, 0, tiles, { random: () => rolls++ < 6 ? 0.5 : preference });
  };

  const redirected = launch(0.1);
  const outward = launch(0.95);
  assert.ok(redirected.bodies[0].vx < outward.bodies[0].vx);
  assert.ok(outward.bodies[0].vx > 7);
  redirected.advanceTo(0.55);
  outward.advanceTo(0.55);
  assert.equal(boardHeightAt(redirected.bodies[0].x, redirected.bodies[0].z), 0);
  assert.equal(boardHeightAt(outward.bodies[0].x, outward.bodies[0].z), undefined);

  const withExtension = launch(0.1, (x, z) => {
    const extension = x >= 4 && x < 9 && z >= -0.5 && z < 0.5;
    return extension ? 0 : boardHeightAt(x, z);
  });
  assert.deepEqual(withExtension.bodies[0], launch(0.95).bodies[0]);
});
