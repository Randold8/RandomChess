export const windupDuration = 1000;
export const dashDuration = 90;
export const trailDuration = 510;
const knockbackDuration = 1120;
const knockbackHold = 710;
export const ultimatumDuration = windupDuration + dashDuration + knockbackDuration;

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const smooth = (value: number) => value * value * (3 - 2 * value);
const headings = [[1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1], [1, 1]] as const;

export function ultimatumHeading(dx: number, dz: number): readonly [number, number] | undefined {
  if (Math.hypot(dx, dz) < 0.04) return;
  const octant = Math.round(Math.atan2(dz, dx) / (Math.PI / 4));
  return headings[(octant + headings.length) % headings.length];
}

export function ultimatumMotion(elapsed: number, distance: number) {
  const creep = 0.15 / Math.max(1, distance);
  const windup = clamp(elapsed / windupDuration);
  const dash = clamp((elapsed - windupDuration) / dashDuration);
  const afterImpact = elapsed - windupDuration - dashDuration;
  const decay = clamp(afterImpact / trailDuration);
  const victimFade = clamp((afterImpact - knockbackHold) / (knockbackDuration - knockbackHold));
  return {
    progress: windup < 1 ? creep * windup ** 2 : creep + (1 - creep) * smooth(dash),
    lift: 0.10 * Math.sin(Math.PI * dash),
    impacted: afterImpact >= 0,
    impactSeconds: Math.max(0, afterImpact) / 1000,
    victimOpacity: 1 - smooth(victimFade),
    trailStart: creep + (1 - creep) * decay * 0.34,
    trailOpacity: smooth(dash) * (1 - decay) ** 2,
  };
}
