const fullTurn = 2 * Math.PI;
const goldenAngle = Math.PI * (3 - Math.sqrt(5));

export function starsSeed(id: string): number {
  let seed = 2166136261;
  for (let i = 0; i < id.length; i++) seed = Math.imul(seed ^ id.charCodeAt(i), 16777619);
  return seed >>> 0;
}

function sample(seed: number): number {
  const hash = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
  return ((hash ^ (hash >>> 16)) >>> 0) / 0x100000000;
}

export function* rookSparkles(seconds: number, seed: number, height: number, reduced: boolean) {
  const count = reduced ? 3 : 7;
  for (let index = 0; index < count; index++) {
    const lane = (index + 1) * 0x38a9;
    const clock = seconds / (1.6 + 0.7 * sample(seed + lane)) + index / count;
    const cycle = reduced ? 0 : Math.floor(clock);
    const progress = reduced ? 0.32 : clock - cycle;
    if (progress >= 0.64) continue;
    const life = progress / 0.64;
    const salt = (seed ^ lane) + Math.imul(cycle, 0x167b);
    const phase = sample(seed) * fullTurn + index * goldenAngle + 0.5 * sample(salt);
    const angle = phase + 0.32 * life;
    const radius = 0.27 + 0.23 * sample(salt + 1);
    const pulse = Math.sin(Math.PI * life) ** 2;
    yield {
      x: Math.cos(angle) * radius, z: Math.sin(angle) * radius,
      y: height * (0.26 + 0.75 * sample(salt + 2)) + 0.13 * life,
      size: (0.045 + 0.061 * sample(salt + 3)) * (0.65 + 0.35 * pulse),
      opacity: (0.72 + 0.28 * sample(salt + 4)) * pulse,
      angle: 0.18 * Math.cos(phase) + 0.42 * life,
    };
  }
}

function shootingStar(seed: number, birth: number, height: number, life: number) {
  const salt = seed ^ Math.imul(birth + 1, 0x60a7);
  // A fixed turn between births spreads consecutive origins around the piece without a seam or repeat.
  const angle = fullTurn * sample(seed) + birth * goldenAngle;
  const radialX = Math.cos(angle);
  const radialZ = Math.sin(angle);
  const radius = 0.20 + 0.08 * sample(salt + 1);
  const drift = 0.065 + 0.045 * sample(salt + 2);
  const sky = height + 0.49 + 0.17 * sample(salt + 3);
  const ground = 0.09 + height * 0.27;
  const dx = -radialX * drift - radialZ * 0.10;
  const dy = ground - sky;
  const dz = -radialZ * drift + radialX * 0.10;
  const fall = life * (0.52 + 0.48 * life);
  const tail = (0.25 + 0.105 * sample(salt + 5)) * (0.78 + 0.22 * life);
  return {
    x: radialX * radius + dx * fall, y: sky + dy * fall, z: radialZ * radius + dz * fall,
    dx, dy, dz, size: 0.076 + 0.024 * sample(salt + 4), tail,
    opacity: Math.min(life * 8, (1 - life) * 4, 1) * 0.96,
  };
}

export function* fallingStars(seconds: number, seed: number, height: number, reduced: boolean) {
  if (reduced) {
    yield shootingStar(seed, 0, height, 0.35);
    yield shootingStar(seed, 1, height, 0.68);
    return;
  }
  const interval = 0.84 + 0.12 * sample(seed + 0x38a9);
  const lifetime = 1.18 + 0.16 * sample(seed + 0x167b);
  const clock = seconds / interval + sample(seed + 0x2639);
  for (let birth = Math.floor(clock - lifetime / interval) + 1; birth <= Math.floor(clock); birth++) {
    yield shootingStar(seed, birth, height, (clock - birth) * interval / lifetime);
  }
}
