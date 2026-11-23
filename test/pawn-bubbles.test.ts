import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bubbleSphere } from '../ui/board-meshes.ts';
import { pawnBubbleSamples } from '../ui/pawn-bubbles.ts';
import { gameTopsyMaterial } from '../ui/topsy-material.ts';

test('bubbles rise with varied sizes and fade within their lifetime', () => {
  const settings = { ...gameTopsyMaterial.bubbles, rate: 3.4 };
  const bubbles = [...pawnBubbleSamples(settings, 1.32, 123)];
  assert.ok(bubbles.length > 2 && bubbles.length <= Math.ceil(settings.rate * settings.lifetime));
  assert.ok(bubbles.every(({ radius, opacity }) => radius >= settings.radius * (1 - settings.sizeVariation)
    && radius <= settings.radius * (1 + settings.sizeVariation) && opacity >= 0 && opacity <= 1));
  assert.ok(new Set(bubbles.map(bubble => bubble.radius)).size > 1);
  assert.ok(bubbles.some(bubble => bubble.opacity < 1));
  assert.deepEqual([...pawnBubbleSamples({ ...settings, rate: 0 }, 1.32, 123)], []);
});

test('zero drift and size variation produce straight, uniform bubbles', () => {
  const settings = { ...gameTopsyMaterial.bubbles, rate: 2, drift: 0, sizeVariation: 0 };
  const before = [...pawnBubbleSamples(settings, 0.62, 0)];
  const after = [...pawnBubbleSamples(settings, 0.74, 0)];
  assert.equal(before.length, after.length);
  for (const [index, bubble] of before.entries()) {
    assert.equal(bubble.radius, settings.radius);
    assert.ok(Math.abs(bubble.x) + Math.abs(bubble.z) === 0);
    assert.ok(after[index].y > bubble.y);
  }
});

test('the bubble mesh has smooth unit normals for spherical reflections', () => {
  const mesh = bubbleSphere();
  assert.ok(mesh.length > 0 && mesh.length % 18 === 0);
  for (let index = 0; index < mesh.length; index += 6) {
    const [x, y, z, nx, ny, nz] = mesh.slice(index, index + 6);
    assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-8);
    assert.ok(Math.abs(x * nx + y * ny + z * nz - 1) < 1e-8);
  }
});
