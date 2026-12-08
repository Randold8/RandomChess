import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ultimatumDuration, ultimatumHeading, ultimatumMotion } from '../ui/ultimatum-motion.ts';

test('Ultimatum creeps for a second and covers the rest of the path in 90 ms', () => {
  for (const distance of [1, 7]) {
    const start = ultimatumMotion(0, distance);
    const halfway = ultimatumMotion(500, distance);
    const poised = ultimatumMotion(1000, distance);
    const dashing = ultimatumMotion(1045, distance);
    assert.equal(start.progress, 0);
    assert.ok(halfway.progress > 0 && halfway.progress < poised.progress / 2);
    assert.ok(Math.abs(poised.progress * distance - 0.15) < 1e-9);
    assert.equal(poised.trailOpacity, 0);
    assert.ok(dashing.progress > 0.5 && dashing.progress < 1);
    assert.ok(dashing.trailOpacity > 0);
    assert.equal(dashing.impacted, false);
    assert.equal(ultimatumMotion(1089, distance).impacted, false);
    assert.equal(ultimatumMotion(1090, distance).impacted, true);
    assert.equal(ultimatumMotion(1090, distance).progress, 1);
  }
});

test('the queen stays on the target as the blur contracts and disappears', () => {
  const impact = ultimatumMotion(1090, 4);
  const fading = ultimatumMotion(1310, 4);
  const done = ultimatumMotion(ultimatumDuration, 4);
  assert.equal(fading.progress, 1);
  assert.equal(done.progress, 1);
  assert.ok(fading.trailStart > impact.trailStart);
  assert.ok(fading.trailOpacity < impact.trailOpacity && fading.trailOpacity > 0);
  assert.equal(done.trailOpacity, 0);
  assert.equal(impact.victimOpacity, 1);
  assert.equal(done.victimOpacity, 0);
});

test('cursor angles map to chess rays in each octant', () => {
  assert.equal(ultimatumHeading(0.01, -0.02), undefined);
  assert.deepEqual(ultimatumHeading(3, 0.4), [1, 0]);
  assert.deepEqual(ultimatumHeading(1, -1), [1, 1]);
  assert.deepEqual(ultimatumHeading(0.18, -2), [0, 1]);
  assert.deepEqual(ultimatumHeading(-1, 1), [-1, -1]);
});
