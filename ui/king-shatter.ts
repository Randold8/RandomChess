import type { FragmentMesh, Vec3 } from './board-meshes.ts';

type Body = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  axis: Vec3;
  angle: number;
  spin: number;
  radius: number;
};

const step = 1 / 120;
const gravity = 15;
const restitution = 0.42;
const pieceRestitution = 0.72;
const voidFloor = -0.40;
const aimAtBoardChance = 0.82;
export const paradoxBlastDuration = 1500;

export type PieceCollider = {
  x: number;
  y: number;
  z: number;
  height: number;
  radius: number;
};

type PieceImpact = { nx: number; nz: number; strength: number };

function bounceOffPiece(body: Body, piece: PieceCollider) {
  const dx = body.x - piece.x;
  const dz = body.z - piece.z;
  const top = piece.y + piece.height;
  const dy = body.y - Math.max(piece.y, Math.min(top, body.y));
  const broadRadius = body.radius + piece.radius;
  if (Math.abs(dy) >= body.radius || dx * dx + dz * dz >= broadRadius * broadRadius) return;

  const radial = Math.hypot(dx, dz);
  const radialGap = Math.max(0, radial - piece.radius);
  const distance = Math.hypot(radialGap, dy);
  if (distance >= body.radius) return;

  const unitX = radial ? dx / radial : 1;
  const unitZ = radial ? dz / radial : 0;
  let nx = unitX;
  let ny = 0;
  let nz = unitZ;
  let penetration = body.radius - distance;
  if (distance > 0) {
    nx *= radialGap / distance;
    ny = dy / distance;
    nz *= radialGap / distance;
  } else {
    const side = piece.radius - radial;
    const below = body.y - piece.y;
    const above = top - body.y;
    const cap = Math.min(below, above);
    if (cap < side) {
      nx = nz = 0;
      ny = above < below ? 1 : -1;
      penetration += cap;
    } else {
      penetration += side;
    }
  }

  body.x += nx * penetration;
  body.y += ny * penetration;
  body.z += nz * penetration;
  const approach = body.vx * nx + body.vy * ny + body.vz * nz;
  if (approach >= 0) return;
  const rebound = -(1 + pieceRestitution) * approach;
  body.vx += nx * rebound;
  body.vy += ny * rebound;
  body.vz += nz * rebound;
  body.spin += 0.35 * rebound;
  return { nx, nz, strength: rebound };
}

function simulateBodies(
  bodies: Body[], floorAt: (x: number, z: number) => number, colliders: readonly PieceCollider[],
  onImpact?: (index: number, impact: PieceImpact, seconds: number) => void,
  rollingFriction = 0.95,
) {
  let elapsedSteps = 0;
  return {
    bodies,
    advanceTo(seconds: number) {
      const steps = Math.floor(seconds / step);
      while (elapsedSteps < steps) {
        for (const body of bodies) {
          const floorBefore = floorAt(body.x, body.z);
          const nextX = body.x + body.vx * step;
          const nextZ = body.z + body.vz * step;
          const floorAfter = floorAt(nextX, nextZ);
          if (floorAfter > floorBefore && body.y < floorAfter + body.radius) {
            body.vx *= -restitution;
            body.vz *= -restitution;
          } else {
            body.x = nextX;
            body.z = nextZ;
          }
          body.vy -= gravity * step;
          body.y += body.vy * step;
          body.angle += body.spin * step;
          for (const [index, piece] of colliders.entries()) {
            const impact = bounceOffPiece(body, piece);
            if (impact && onImpact) onImpact(index, impact, (elapsedSteps + 1) * step);
          }
          const contact = floorAt(body.x, body.z) + body.radius;
          if (body.y > contact) continue;
          body.y = contact;
          body.vy = body.vy < -0.65 ? -body.vy * restitution : 0;
          const friction = body.vy ? 0.76 : rollingFriction;
          body.vx *= friction;
          body.vz *= friction;
          body.spin *= friction;
        }
        elapsedSteps++;
      }
    },
  };
}

export function simulateKingShatter(
  fragments: readonly FragmentMesh[],
  origin: Vec3,
  yaw: number,
  tileHeightAt: (x: number, z: number) => number | undefined,
  { colliders = [], random = Math.random, blastCenter }: {
    colliders?: readonly PieceCollider[]; random?: () => number; blastCenter?: readonly [number, number];
  } = {},
) {
  const [x, y, z] = origin;
  const driftX = -x * 0.45;
  const driftZ = -z * 0.45;
  const floorAt = (x: number, z: number) => tileHeightAt(x, z) ?? voidFloor;

  function aimAtTiles(body: Body, direction: number, speed: number) {
    // Estimate the first landing before the simulation takes over.
    const height = Math.max(0, body.y - body.radius - y);
    const flightTime = (body.vy + Math.sqrt(body.vy ** 2 + 2 * gravity * height)) / gravity;
    const pointsOntoBoard = (vx: number, vz: number) =>
      tileHeightAt(body.x + vx * flightTime, body.z + vz * flightTime) !== undefined
      && tileHeightAt(body.x + vx * flightTime * 1.2, body.z + vz * flightTime * 1.2) !== undefined;

    if (pointsOntoBoard(body.vx, body.vz)) return;
    const preference = random();
    if (preference >= aimAtBoardChance) return;

    const firstSide = preference < aimAtBoardChance / 2 ? -1 : 1;
    for (let offset = 1; offset <= 12; offset++) {
      for (const side of [firstSide, -firstSide]) {
        const angle = direction + side * offset * Math.PI / 12;
        const vx = Math.cos(angle) * speed + driftX;
        const vz = Math.sin(angle) * speed + driftZ;
        if (!pointsOntoBoard(vx, vz)) continue;
        body.vx = vx;
        body.vz = vz;
        return;
      }
    }
  }

  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const blastX = blastCenter ? x - blastCenter[0] : 0;
  const blastZ = blastCenter ? z - blastCenter[1] : 0;
  const bodies: Body[] = fragments.map(({ center: [localX, localY, localZ], radius }, index) => {
    const lx = c * localX - s * localZ;
    const lz = s * localX + c * localZ;
    const outward = Math.hypot(blastX + lx, blastZ + lz) > 0.04 ? Math.atan2(blastZ + lz, blastX + lx) : index * 2.4;
    const direction = outward + (random() - 0.5) * 1.35;
    const speed = (6 + random() * 5.5) * (blastCenter ? 1.35 : 1);
    const axisYaw = random() * Math.PI * 2;
    const axisHeight = 0.75 * (2 * random() - 1);
    const axisWidth = Math.sqrt(1 - axisHeight * axisHeight);
    const body: Body = {
      x: x + lx, y: y + localY, z: z + lz,
      vx: Math.cos(direction) * speed + driftX,
      vy: (2 + random() * 3.5) * (blastCenter ? 1.45 : 1),
      vz: Math.sin(direction) * speed + driftZ,
      yaw, axis: [Math.cos(axisYaw) * axisWidth, axisHeight, Math.sin(axisYaw) * axisWidth],
      angle: 0, spin: 8 + random() * 10,
      radius: radius * 0.7,
    };
    if (!blastCenter) aimAtTiles(body, direction, speed);
    return body;
  });

  return simulateBodies(bodies, floorAt, colliders);
}

export function simulateCaptureKnockback(
  origin: Vec3, yaw: number, direction: number, radius: number,
  tileHeightAt: (x: number, z: number) => number | undefined, colliders: readonly PieceCollider[],
) {
  const [x, y, z] = origin;
  // Prefer the strike's direction, deflecting along the board when it would immediately launch into the void.
  const offsets = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6];
  const angle = offsets.map(offset => direction + offset * Math.PI / 6).find(heading =>
    [0.8, 2.15].every(distance => tileHeightAt(x + distance * Math.cos(heading), z + distance * Math.sin(heading)) !== undefined),
  ) ?? direction;
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  const body: Body = {
    x, y, z, vx: 7.6 * dx, vy: 3.0, vz: 7.6 * dz,
    yaw, radius, axis: [dz, 0, -dx], angle: 0, spin: 12,
  };
  const impacts = new Map<number, PieceImpact & { at: number }>();
  const simulation = simulateBodies([body], (x, z) => tileHeightAt(x, z) ?? voidFloor, colliders, (index, hit, at) => {
    impacts.set(index, { ...hit, at });
  });
  return {
    body,
    advanceTo: simulation.advanceTo,
    nudge(index: number, seconds: number): readonly [number, number] {
      const hit = impacts.get(index);
      if (!hit) return [0, 0];
      const time = seconds - hit.at;
      const amount = Math.min(0.12, hit.strength * 0.025) * Math.exp(-8 * time) * Math.sin(25 * time);
      return [-hit.nx * amount, -hit.nz * amount];
    },
  };
}

const headReleaseDelay = 90;
const headRollDuration = 2000;
const headFadeDuration = 260;
export const headPopDuration = headReleaseDelay + headRollDuration + headFadeDuration;

export function headPopTiming(elapsed: number) {
  const released = Math.max(0, elapsed - headReleaseDelay);
  return {
    seconds: released / 1000,
    headOpacity: 1 - Math.min(1, Math.max(0, released - headRollDuration) / headFadeDuration),
    bodyOpacity: 1 - Math.min(1, Math.max(0, released - 230) / 380),
  };
}

export function simulateHeadRoll(
  [x, y, z]: Vec3, yaw: number, radius: number,
  tileHeightAt: (x: number, z: number) => number | undefined, colliders: readonly PieceCollider[],
) {
  const inward = Math.atan2(-z, -x);
  const direction = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6]
    .map(offset => inward + offset * Math.PI / 6)
    .find(angle => [1, 1.8].every(distance =>
      tileHeightAt(x + distance * Math.cos(angle), z + distance * Math.sin(angle)) !== undefined)) ?? inward;
  const dx = Math.cos(direction);
  const dz = Math.sin(direction);
  const body: Body = {
    x, y, z, yaw, radius, axis: [dz, 0, -dx], angle: 0, spin: 8,
    vx: 3.2 * dx, vy: 3.4, vz: 3.2 * dz,
  };
  const { advanceTo } = simulateBodies([body], (x, z) => tileHeightAt(x, z) ?? voidFloor, colliders, undefined, 0.986);
  return { body, advanceTo };
}

export function fragmentRotation(body: Pick<Body, 'axis' | 'angle' | 'yaw'>): number[] {
  const [x, y, z] = body.axis;
  const c = Math.cos(body.angle);
  const s = Math.sin(body.angle);
  const cosYaw = Math.cos(body.yaw);
  const sinYaw = Math.sin(body.yaw);

  function rotate(a: number, b: number, d: number) {
    const dot = (x * a + y * b + z * d) * (1 - c);
    return [
      a * c + (y * d - z * b) * s + x * dot,
      b * c + (z * a - x * d) * s + y * dot,
      d * c + (x * b - y * a) * s + z * dot,
    ];
  }

  return [...rotate(cosYaw, 0, sinYaw), ...rotate(0, 1, 0), ...rotate(-sinYaw, 0, cosYaw)];
}
