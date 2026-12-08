import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kingFragments, pieceFragments, pieceMeshes } from '../ui/board-meshes.ts';
import { fragmentRotation, headPopDuration, headPopTiming, simulateCaptureKnockback, simulateHeadRoll, simulateKingShatter } from '../ui/king-shatter.ts';

test('a detached head bounces, rolls and stays visible for two seconds after release', () => {
  const { body, advanceTo } = simulateHeadRoll([1.5, 0.66, -1.5], Math.PI, 0.24, () => 0, []);
  advanceTo(0.36);
  assert.ok(body.y > 0.66);
  advanceTo(0.58);
  assert.ok(body.vy > 0);
  advanceTo(1.1);
  const initial = { x: body.x, angle: body.angle };
  advanceTo(2);
  assert.ok(Math.abs(body.x - initial.x) > 0.25);
  assert.ok(body.angle - initial.angle > 1);
  assert.equal(headPopTiming(2090).headOpacity, 1);
  assert.equal(headPopTiming(2090).bodyOpacity, 0);
  assert.equal(headPopTiming(headPopDuration).headOpacity, 0);
});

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

test('a crowned rook or bishop fractures at its own model height', () => {
  const meshes = pieceMeshes();
  for (const solid of [meshes.rook, [...meshes.bishop, ...meshes.bishopRecess]]) {
    const fragments = pieceFragments(solid);
    const originalHeight = Math.max(...solid.filter((_value, index) => index % 6 === 1));
    assert.ok(fragments.length >= 12);
    assert.ok(fragments.every(({ vertices }) => vertices.every(Number.isFinite)));
    const fragmentHeight = Math.max(...fragments.map(({ vertices, center }) => center[1] +
      Math.max(...vertices.filter((_value, index) => index % 6 === 1))));
    assert.ok(Math.abs(originalHeight - fragmentHeight) < 1e-8);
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

test('capture knockback propels the whole model, bounces, and jolts a struck piece', () => {
  const floor = (x: number, z: number) => Math.abs(x) < 4 && Math.abs(z) < 4 ? 0 : undefined;
  const standing = { x: 1.05, y: 0, z: 0, height: 0.83, radius: 0.29 };
  const launch = () => simulateCaptureKnockback([0, 0.34, 0], 0, 0, 0.28, floor, [standing]);
  const flight = launch();
  assert.ok(flight.body.vx > 7);
  flight.advanceTo(0.04);
  assert.ok(flight.body.x > 0.2 && flight.body.angle > 0);
  flight.advanceTo(0.14);
  assert.ok(flight.body.vx < 0);
  assert.ok(flight.nudge(0, 0.14)[0] > 0);
  assert.ok(Math.abs(flight.nudge(0, 0.9)[0]) < 0.001);
  const frameSkip = launch();
  frameSkip.advanceTo(0.14);
  assert.deepEqual(frameSkip.body, flight.body);
  const edge = simulateCaptureKnockback([3.5, 0.34, 0], 0, 0, 0.28, floor, []);
  assert.ok(edge.body.vx < 1 && Math.abs(edge.body.vz) > 7);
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

test('a paradox throws pieces outward from the same blast center', () => {
  const fragment = { vertices: [], center: [0, 0.45, 0] as const, radius: 0.15 };
  const options = { blastCenter: [0, 0] as const, random: () => 0.5 };
  const west = simulateKingShatter([fragment], [-1, 0, 0], 0, () => 0, options);
  const east = simulateKingShatter([fragment], [1, 0, 0], 0, () => 0, options);
  assert.ok(west.bodies[0].vx < -10 && east.bodies[0].vx > 10);
  west.advanceTo(0.1);
  east.advanceTo(0.1);
  assert.ok(west.bodies[0].x < -2 && east.bodies[0].x > 2);
  assert.ok(west.bodies[0].y > 0.65 && east.bodies[0].y > 0.65);
});
