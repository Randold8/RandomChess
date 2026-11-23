export type PawnBubbleSettings = Readonly<{
  rate: number;
  radius: number;
  sizeVariation: number;
  riseSpeed: number;
  lifetime: number;
  drift: number;
  outlineWidth: number;
  outlineOpacity: number;
  fillOpacity: number;
  glare: number;
}>;

function randomSample(seed: number): number {
  let value = Math.imul(seed ^ (seed >>> 16), 0x21f0aaad);
  value = Math.imul(value ^ (value >>> 15), 0x735a2d97);
  return ((value ^ (value >>> 15)) >>> 0) / 0x100000000;
}

export function* pawnBubbleSamples(settings: PawnBubbleSettings, seconds: number, emitter: number) {
  if (settings.rate <= 0 || settings.lifetime <= 0 || settings.radius <= 0) return;
  const clock = seconds * settings.rate + randomSample(emitter);
  for (let birth = Math.floor(clock); birth > clock - settings.lifetime * settings.rate; birth--) {
    const age = (clock - birth) / settings.rate;
    const seed = Math.imul(birth, 0x7001cb) ^ emitter;
    const radius = settings.radius * (1 + (2 * randomSample(seed) - 1) * settings.sizeVariation);
    const angle = randomSample(seed + 1) * Math.PI * 2;
    const sway = settings.drift * Math.sin(angle + age * 3.2) * 0.5;
    const outward = settings.drift * (0.24 + 0.76 * age / settings.lifetime);
    const rise = age * settings.riseSpeed * (0.88 + 0.24 * randomSample(seed + 2));
    yield {
      x: outward * Math.cos(angle) - sway * Math.sin(angle),
      y: 0.04 + radius * 0.55 + rise,
      z: outward * Math.sin(angle) + sway * Math.cos(angle),
      radius,
      opacity: Math.min(1, age / 0.12, (settings.lifetime - age) / 0.28),
    };
  }
}
