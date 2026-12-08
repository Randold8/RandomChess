import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fallingStars, rookSparkles, starsSeed } from '../ui/stars-motion.ts';

test('Stars glints pulse around a rook and keep a stable phase for the same piece', () => {
  const seed = starsSeed('rook-id');
  assert.equal(starsSeed('rook-id'), seed);
  assert.notEqual(starsSeed('another-rook'), seed);
  const early = [...rookSparkles(0.2, seed, 0.6, false)];
  const later = [...rookSparkles(0.8, seed, 0.6, false)];
  assert.ok(early.some(light => light.opacity > 0.7));
  assert.notDeepEqual(early, later);
  assert.ok([...early, ...later].every(light => light.opacity >= 0 && light.opacity <= 1 && Math.hypot(light.x, light.z) <= 0.51));
});

test('shooting stars drift downward and inward with room for a visible tail', () => {
  const seed = starsSeed('target-id');
  const high = [...fallingStars(0.20, seed, 0.6, false)].at(-1);
  assert.ok(high);
  const low = [...fallingStars(1.05, seed, 0.6, false)].find(star => star.dx === high.dx && star.dz === high.dz);
  assert.ok(low);
  assert.ok(high.y > 1.06);
  assert.ok(high.y - low.y > 0.55);
  assert.ok(low.dy < 0);
  assert.ok(low.size > 0.075);
  assert.ok(low.tail > high.tail);
  assert.ok(Math.hypot(low.x, low.z) < Math.hypot(high.x, high.z));
  assert.ok(Math.hypot(low.dx, low.dy, low.dz) * low.tail * 1.62 > low.size);
});

test('consecutive meteors launch on well-separated sides of the marked piece', () => {
  for (const seed of [0, 1, starsSeed('pawn'), starsSeed('rook'), 0xffffffff]) {
    const seen = new Set([...fallingStars(0, seed, 0.6, false)].map(star => `${star.dx},${star.dz}`));
    const origins: { x: number; z: number }[] = [];
    for (let tick = 1; tick <= 1200; tick++) {
      for (const star of fallingStars(tick / 100, seed, 0.6, false)) {
        const key = `${star.dx},${star.dz}`;
        if (seen.has(key)) continue;
        seen.add(key);
        origins.push(star);
      }
    }
    assert.ok(origins.length >= 12);
    for (let index = 1; index < origins.length; index++) {
      const from = origins[index - 1];
      const to = origins[index];
      assert.ok(Math.hypot(from.x - to.x, from.z - to.z) > 0.36);
    }
  }
});

test('shooting-star heads and trails stay within the target tile at every sampled phase', () => {
  for (const seed of [0, 1, starsSeed('pawn'), starsSeed('king'), 0xffffffff]) {
    for (let seconds = 0; seconds < 12; seconds += 0.05) {
      for (const star of fallingStars(seconds, seed, 0.82, false)) {
        const distance = Math.hypot(star.x, star.z);
        // The quad reaches ±1.12 from its center, with the head at -0.62 along the tail axis.
        const tail = (1.12 + 0.62) * star.tail * Math.hypot(star.dx, star.dz);
        assert.ok(distance + tail + 1.12 * star.size < 0.5);
      }
    }
  }
});

test('reduced motion keeps Stars visible at fixed positions', () => {
  const seed = starsSeed('piece-id');
  for (const effect of [rookSparkles, fallingStars]) {
    const samples = [...effect(0.1, seed, 0.5, true)];
    assert.ok(samples.length > 0 && samples.every(particle => particle.opacity > 0));
    assert.deepEqual([...effect(123, seed, 0.5, true)], samples);
  }
});
