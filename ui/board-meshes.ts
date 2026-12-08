import { squareAt, squareCoordinates, squareIndex } from '../src/engine.ts';
import type { Square, Terrain, TerrainChanges } from '../src/engine.ts';

import publishedModels from '../src/models/chess-models.ts';

type PublishedMesh = { vertices: number[]; headCut?: number; recess?: number[]; eyes?: number[] };
const authoredModels: Readonly<Record<string, PublishedMesh>> = publishedModels;

export type Vec3 = readonly [number, number, number];
type Profile = readonly (readonly [radius: number, height: number])[];

function triangle(data: number[], a: Vec3, b: Vec3, c: Vec3, flatNormal?: Vec3) {
  const ab = b.map((value, i) => value - a[i]);
  const ac = c.map((value, i) => value - a[i]);
  const cross = [
    ab[1] * ac[2] - ab[2] * ac[1],
    ab[2] * ac[0] - ab[0] * ac[2],
    ab[0] * ac[1] - ab[1] * ac[0],
  ];
  const length = Math.hypot(...cross);
  if (length < 1e-10) return;
  const normal = flatNormal ?? cross.map(value => value / length);
  for (const point of [a, b, c]) data.push(...point, ...normal);
}

export function box(data: number[], min: Vec3, max: Vec3) {
  const [x, y, z] = min;
  const [X, Y, Z] = max;
  const faces: readonly (readonly [Vec3, Vec3, Vec3, Vec3, Vec3])[] = [
    [[x,Y,z], [x,Y,Z], [X,Y,Z], [X,Y,z], [0,1,0]],
    [[x,y,z], [X,y,z], [X,y,Z], [x,y,Z], [0,-1,0]],
    [[x,y,Z], [X,y,Z], [X,Y,Z], [x,Y,Z], [0,0,1]],
    [[X,y,z], [x,y,z], [x,Y,z], [X,Y,z], [0,0,-1]],
    [[X,y,Z], [X,y,z], [X,Y,z], [X,Y,Z], [1,0,0]],
    [[x,y,z], [x,y,Z], [x,Y,Z], [x,Y,z], [-1,0,0]],
  ];
  for (const [a, b, c, d, normal] of faces) {
    triangle(data, a, b, c, normal);
    triangle(data, a, c, d, normal);
  }
}

function lathe(data: number[], profile: Profile, x = 0, z = 0, sides = 32) {
  function ring([radius, height]: Profile[number], side: number): Vec3 {
    const angle = side * Math.PI * 2 / sides;
    return [x + radius * Math.cos(angle), height, z + radius * Math.sin(angle)];
  }
  for (let row = 1; row < profile.length; row++) {
    for (let side = 0; side < sides; side++) {
      const a = ring(profile[row - 1], side);
      const b = ring(profile[row], side);
      const c = ring(profile[row], side + 1);
      const d = ring(profile[row - 1], side + 1);
      triangle(data, a, b, c);
      triangle(data, a, c, d);
    }
  }
}

function sphere(data: number[], radius: number, height: number, x = 0, z = 0, sides = 24) {
  const rows = Math.max(8, Math.round(sides / 2));
  const profile: Profile = Array.from({ length: rows + 1 }, (_, row) => {
    const angle = row * Math.PI / rows;
    return [radius * Math.sin(angle), height - radius * Math.cos(angle)] as const;
  });
  lathe(data, profile, x, z, sides);
}

function pedestal(data: number[], top: number, radius = 0.31) {
  lathe(data, [
    [0, 0], [radius * 0.92, 0], [radius, 0.035], [radius, 0.08],
    [radius * 0.91, 0.11], [radius * 0.77, top], [0, top],
  ]);
}

type Point = readonly [number, number];

function turn(a: Point, b: Point, c: Point): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function profileTriangles(points: readonly Point[]): (readonly [number, number, number])[] {
  const live = points.map((_, index) => index);
  const triangles: (readonly [number, number, number])[] = [];
  const epsilon = 0.000001;
  while (live.length > 3) {
    const corner = live.findIndex((b, index) => {
      const a = live[(index + live.length - 1) % live.length];
      const c = live[(index + 1) % live.length];
      if (turn(points[a], points[b], points[c]) <= epsilon) return false;
      return !live.some(p => p !== a && p !== b && p !== c
        && turn(points[a], points[b], points[p]) >= -epsilon
        && turn(points[b], points[c], points[p]) >= -epsilon
        && turn(points[c], points[a], points[p]) >= -epsilon);
    });
    if (corner === -1) throw new Error('Unable to triangulate knight profile');
    triangles.push([live[(corner + live.length - 1) % live.length], live[corner], live[(corner + 1) % live.length]]);
    live.splice(corner, 1);
  }
  triangles.push([live[0], live[1], live[2]]);
  return triangles;
}

function beveledProfile(data: number[], outline: readonly Point[]) {
  const bevel = 0.042;
  const inner: Point[] = outline.map(([x, y], index) => {
    const before = outline[(index + outline.length - 1) % outline.length];
    const after = outline[(index + 1) % outline.length];
    const ax = x - before[0];
    const ay = y - before[1];
    const bx = after[0] - x;
    const by = after[1] - y;
    const a = Math.hypot(ax, ay);
    const b = Math.hypot(bx, by);
    const nx = -ay / a - by / b;
    const ny = ax / a + bx / b;
    const miter = 1 + (ax * bx + ay * by) / (a * b);
    const width = Math.min(bevel, a * 0.37, b * 0.37);
    const distance = Math.min(width / miter, width * 1.35);
    return [x + nx * distance, y + ny * distance];
  });

  const rings = [-1, -0.55, 0.55, 1].map((layer, index) => {
    const profile = index === 0 || index === 3 ? inner : outline;
    return profile.map(([x, y]): Vec3 => {
      const thickness = 0.162 - (y - 0.15) * 0.061 - Math.max(x, 0) * 0.075;
      return [x, y, layer * thickness];
    });
  });

  for (const [a, b, c] of profileTriangles(inner)) {
    triangle(data, rings[0][c], rings[0][b], rings[0][a]);
    triangle(data, rings[3][a], rings[3][b], rings[3][c]);
  }
  for (let layer = 0; layer < rings.length - 1; layer++) {
    const lower = rings[layer];
    const upper = rings[layer + 1];
    for (let index = 0; index < outline.length; index++) {
      const next = (index + 1) % outline.length;
      triangle(data, lower[index], lower[next], upper[next]);
      triangle(data, lower[index], upper[next], upper[index]);
    }
  }
}

function pawn(data: number[]) {
  pedestal(data, 0.16, 0.27);
  lathe(data, [[0.17,0.13], [0.12,0.23], [0.09,0.35], [0.14,0.37], [0.14,0.42], [0.10,0.45], [0,0.45]]);
  sphere(data, 0.13, 0.5);
}

function rook(data: number[]) {
  pedestal(data, 0.16);
  lathe(data, [[0.22,0.15], [0.19,0.3], [0.19,0.52], [0.25,0.56], [0.25,0.65], [0,0.65]]);
  for (const x of [-0.16, 0.16]) {
    for (const z of [-0.16, 0.16]) {
      box(data, [x - 0.07, 0.62, z - 0.07], [x + 0.07, 0.77, z + 0.07]);
    }
  }
}

function knight(data: number[]) {
  pedestal(data, 0.16);
  lathe(data, [[0.22,0.14], [0.19,0.21], [0,0.21]]);
  // Counterclockwise horse profile. The bevel gives the cheeks and mane real lit surfaces.
  beveledProfile(data, [
    [-0.205,0.174], [0.167,0.174], [0.179,0.225], [0.119,0.327],
    [0.075,0.432], [0.105,0.476], [0.200,0.454], [0.272,0.476],
    [0.305,0.522], [0.296,0.563], [0.244,0.592], [0.159,0.636],
    [0.079,0.706], [0.028,0.727], [-0.018,0.842], [-0.064,0.857],
    [-0.088,0.759], [-0.133,0.725], [-0.177,0.660], [-0.198,0.571],
    [-0.246,0.441], [-0.263,0.329], [-0.245,0.228],
  ]);
}

function clipSolid(data: number[], cutFaces: number[], solid: readonly number[], plane: Vec3, limit: number) {
  const boundary = new Map<string, Vec3>();
  const distance = ([x, y, z]: Vec3) => plane[0] * x + plane[1] * y + plane[2] * z - limit;

  for (let index = 0; index < solid.length; index += 18) {
    const vertices: Vec3[] = [0, 6, 12].map(offset => [
      solid[index + offset], solid[index + offset + 1], solid[index + offset + 2],
    ]);
    const polygon: Vec3[] = [];
    for (let side = 0; side < vertices.length; side++) {
      const a = vertices[side];
      const b = vertices[(side + 1) % vertices.length];
      const from = distance(a);
      const to = distance(b);
      if (from <= 0) polygon.push(a);
      if ((from <= 0) === (to <= 0)) continue;

      const fraction = from / (from - to);
      const edge: Vec3 = [
        a[0] + (b[0] - a[0]) * fraction,
        a[1] + (b[1] - a[1]) * fraction,
        a[2] + (b[2] - a[2]) * fraction,
      ];
      polygon.push(edge);
      boundary.set(edge.map(value => value.toFixed(7)).join(','), edge);
    }

    const normal: Vec3 = [solid[index + 3], solid[index + 4], solid[index + 5]];
    for (let point = 1; point < polygon.length - 1; point++) {
      triangle(data, polygon[0], polygon[point], polygon[point + 1], normal);
    }
  }

  // Fan the boundary points around the center of the cut.
  const rim = Array.from(boundary.values());
  if (rim.length < 3) return;
  const center: Vec3 = [
    rim.reduce((sum, [x]) => sum + x, 0) / rim.length,
    rim.reduce((sum, [, y]) => sum + y, 0) / rim.length,
    rim.reduce((sum, [, , z]) => sum + z, 0) / rim.length,
  ];
  function angle(point: Vec3) {
    if (plane[0] === 0 && plane[2] === 0) return Math.atan2(point[2] - center[2], point[0] - center[0]);
    const tangent = -plane[2] * (point[0] - center[0]) + plane[0] * (point[2] - center[2]);
    return Math.atan2(point[1] - center[1], tangent);
  }
  rim.sort((a, b) => angle(a) - angle(b));

  const length = Math.hypot(...plane);
  const normal: Vec3 = [plane[0] / length, plane[1] / length, plane[2] / length];
  for (let index = 0; index < rim.length; index++) {
    triangle(cutFaces, center, rim[index], rim[(index + 1) % rim.length], normal);
  }
}

function bishop(data: number[], recess: number[]) {
  const cutBase = 0.66;
  pedestal(data, 0.17);
  lathe(data, [
    [0.22,0.15], [0.18,0.22], [0.12,0.37], [0.11,0.46],
    [0.19,0.47], [0.20,0.50], [0.18,0.53], [0.12,0.54],
    [0.15,0.56], [0.19,0.61], [0.20,cutBase], [0,cutBase],
  ]);

  const mitre: number[] = [];
  lathe(mitre, [
    [0,cutBase], [0.20,cutBase], [0.192,0.70], [0.165,0.75],
    [0.125,0.80], [0.078,0.85], [0.041,0.90], [0,0.932],
  ], 0, 0, 36);

  // Cut through the head diagonally so the slot is visible from either side of the board.
  const axis = Math.SQRT1_2;
  const tilt = 0.20;
  const slotCenter = -tilt * cutBase + 0.014;
  const halfWidth = 0.056;
  clipSolid(data, recess, mitre, [axis, -tilt, axis], slotCenter - halfWidth);
  clipSolid(data, recess, mitre, [-axis, tilt, -axis], -slotCenter - halfWidth);
}

function queen(data: number[]) {
  pedestal(data, 0.18, 0.33);
  lathe(data, [
    [0.24,0.16], [0.16,0.31], [0.11,0.47], [0.17,0.5], [0.16,0.55],
    [0.19,0.68], [0.25,0.77], [0.20,0.80], [0.12,0.77], [0,0.69],
  ]);
  for (let point = 0; point < 6; point++) {
    const angle = point * Math.PI / 3;
    sphere(data, 0.048, 0.81, 0.22 * Math.cos(angle), 0.22 * Math.sin(angle), 12);
  }
  sphere(data, 0.072, 0.82);
}

function king(data: number[]) {
  pedestal(data, 0.18, 0.34);
  lathe(data, [
    [0.24,0.16], [0.17,0.30], [0.13,0.49], [0.19,0.52], [0.19,0.57],
    [0.17,0.63], [0.23,0.71], [0.23,0.75], [0.12,0.78], [0,0.78],
  ]);
  box(data, [-0.05,0.75,-0.046], [0.05,0.98,0.046]);
  box(data, [-0.13,0.84,-0.046], [0.13,0.917,0.046]);
}

function jumper(data: number[], crowned = false) {
  pedestal(data, 0.13, 0.31);
  lathe(data, [[0.27,0.08], [0.30,0.135], [0.30,0.18], [0.26,0.21], [0,0.21]]);
  if (crowned) {
    lathe(data, [[0.22,0.20], [0.26,0.26], [0.26,0.31], [0.21,0.35], [0,0.35]]);
    sphere(data, 0.079, 0.355);
  }
}

type NormalSample = { offset: number; weight: number; normal: Vec3 };

function smoothCurves(vertices: number[]) {
  const coincident = new Map<string, NormalSample[]>();
  for (let face = 0; face < vertices.length; face += 18) {
    for (let corner = 0; corner < 3; corner++) {
      const offset = face + 6 * corner;
      const next = face + 6 * ((corner + 1) % 3);
      const other = face + 6 * ((corner + 2) % 3);
      const x = vertices[offset];
      const y = vertices[offset + 1];
      const z = vertices[offset + 2];
      const a: Vec3 = [vertices[next] - x, vertices[next + 1] - y, vertices[next + 2] - z];
      const b: Vec3 = [vertices[other] - x, vertices[other + 1] - y, vertices[other + 2] - z];
      const cosine = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(...a) * Math.hypot(...b));
      const key = [x, y, z].map(value => Math.round(value * 1_000_000)).join(',');
      const samples = coincident.get(key) ?? [];
      samples.push({
        offset,
        weight: Math.acos(Math.max(-1, Math.min(1, cosine))),
        normal: [vertices[offset + 3], vertices[offset + 4], vertices[offset + 5]],
      });
      coincident.set(key, samples);
    }
  }

  // Weight by corner angle so the diagonals used to split a surface into triangles stay invisible.
  const creaseCosine = Math.cos(55 * Math.PI / 180);
  for (const samples of coincident.values()) {
    if (samples.length < 2) continue;
    for (const { offset, normal: [x, y, z] } of samples) {
      let nx = 0;
      let ny = 0;
      let nz = 0;
      for (const { normal: [a, b, c], weight } of samples) {
        if (x * a + y * b + z * c < creaseCosine) continue;
        nx += a * weight;
        ny += b * weight;
        nz += c * weight;
      }
      const length = Math.hypot(nx, ny, nz);
      if (length === 0) continue;
      vertices[offset + 3] = nx / length;
      vertices[offset + 4] = ny / length;
      vertices[offset + 5] = nz / length;
    }
  }
}

export function pieceMeshes(): Record<string, number[]> {
  const bishopRecess: number[] = [];
  const builders = {
    pawn, rook, knight,
    bishop: (data: number[]) => bishop(data, bishopRecess),
    queen, king, jumper,
    crownedJumper: (data: number[]) => jumper(data, true),
  };
  const meshes = Object.fromEntries(Object.entries(builders).map(([kind, build]) => {
    if (authoredModels[kind]) return [kind, authoredModels[kind].vertices];
    const vertices: number[] = [];
    build(vertices);
    smoothCurves(vertices);
    return [kind, vertices];
  }));
  for (const [name, model] of Object.entries(authoredModels)) meshes[name] = model.vertices;
  return { ...meshes, bishopRecess: authoredModels.bishop ? authoredModels.bishop.recess ?? [] : bishopRecess };
}

export function knightEyeMesh(): readonly number[] {
  return authoredModels.knight?.eyes ?? [];
}

export function pieceHeadCut(kind: string): number {
  const neckHeights: Readonly<Record<string, number>> = {
    pawn: 0.425, rook: 0.545, knight: 0.455, bishop: 0.548, queen: 0.58,
    king: 0.61, jumper: 0.146, crownedJumper: 0.227,
  };
  return authoredModels[kind]?.headCut ?? neckHeights[kind] ?? neckHeights.pawn;
}

export function splitPieceHead(kind: string, solid: readonly number[]) {
  const height = pieceHeadCut(kind);
  const body: number[] = [];
  const head: number[] = [];
  clipSolid(body, body, solid, [0, 1, 0], height);
  clipSolid(head, head, solid, [0, -1, 0], -height);
  smoothCurves(body);
  smoothCurves(head);
  return { body, head, height };
}

export type FragmentMesh = { vertices: number[]; center: Vec3; radius: number };

export function kingFragments(): FragmentMesh[] {
  if (authoredModels.king) return pieceFragments(authoredModels.king.vertices);
  const solid: number[] = [];
  king(solid);
  return pieceFragments(solid);
}

export function pieceFragments(solid: readonly number[]): FragmentMesh[] {
  const fragments: FragmentMesh[] = [];
  let height = 0;
  for (let index = 1; index < solid.length; index += 6) height = Math.max(height, solid[index]);
  const levels = [-0.01, 0.13, 0.34, 0.56, 0.77, 1].map(level => level * height / 0.98);
  const cut = (source: number[], plane: Vec3, limit: number) => {
    const slice: number[] = [];
    clipSolid(slice, slice, source, plane, limit);
    return slice;
  };

  function add(vertices: number[]) {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let index = 0; index < vertices.length; index += 6) {
      for (let axis = 0; axis < 3; axis++) {
        min[axis] = Math.min(min[axis], vertices[index + axis]);
        max[axis] = Math.max(max[axis], vertices[index + axis]);
      }
    }
    const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    let radius = 0;
    for (let index = 0; index < vertices.length; index += 6) {
      for (let axis = 0; axis < 3; axis++) vertices[index + axis] -= center[axis];
      radius = Math.max(radius, Math.hypot(vertices[index], vertices[index + 1], vertices[index + 2]));
    }
    if (radius > 0) fragments.push({ vertices, center, radius });
  }

  for (let band = 0; band < levels.length - 1; band++) {
    const low = levels[band];
    const high = levels[band + 1];
    const slice = cut(cut(solid, [0, -1, 0], -low), [0, 1, 0], high);
    if (band === levels.length - 2) {
      add(slice);
      continue;
    }
    const mid = (low + high) / 2;
    for (const side of [-1, 1]) {
      const half = cut(slice, [side, side * 0.27, side * 0.13], side * 0.27 * mid);
      for (const end of [-1, 1]) {
        add(cut(half, [-end * 0.18, end * 0.21, end], end * 0.21 * mid));
      }
    }
  }
  return fragments;
}

export function floatingCrownMesh(): number[] {
  const vertices: number[] = [];
  const sides = 48;
  const points = 6;
  function edge(index: number, radius: number, top: boolean): Vec3 {
    const angle = index * Math.PI * 2 / sides;
    const phase = index % (sides / points) / (sides / points);
    const peak = Math.abs(2 * phase - 1) ** 2;
    return [radius * Math.cos(angle), top ? 0.045 + 0.095 * peak : 0, radius * Math.sin(angle)];
  }
  function quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3) {
    triangle(vertices, a, b, c);
    triangle(vertices, a, c, d);
  }
  for (let index = 0; index < sides; index++) {
    const next = index + 1;
    const a = edge(index, 0.13, false);
    const b = edge(next, 0.13, false);
    const c = edge(index, 0.158, true);
    const d = edge(next, 0.158, true);
    const innerA = edge(index, 0.106, false);
    const innerB = edge(next, 0.106, false);
    const innerC = edge(index, 0.135, true);
    const innerD = edge(next, 0.135, true);
    quad(a, c, d, b);
    quad(innerA, innerB, innerD, innerC);
    quad(c, innerC, innerD, d);
    quad(a, b, innerB, innerA);
  }
  for (let index = 0; index < points; index++) {
    const [x, y, z] = edge(index * sides / points, 0.146, true);
    sphere(vertices, 0.016, y, x, z, 12);
  }
  smoothCurves(vertices);
  return vertices;
}

export function bubbleSphere(): number[] {
  const vertices: number[] = [];
  sphere(vertices, 1, 0, 0, 0, 24);
  for (let offset = 0; offset < vertices.length; offset += 6) {
    vertices[offset + 3] = vertices[offset];
    vertices[offset + 4] = vertices[offset + 1];
    vertices[offset + 5] = vertices[offset + 2];
  }
  return vertices;
}

function tileRectangle(vertices: number[], left: number, front: number, right: number, back: number) {
  const a: Vec3 = [left, 0, front];
  const b: Vec3 = [left, 0, back];
  const c: Vec3 = [right, 0, back];
  const d: Vec3 = [right, 0, front];
  triangle(vertices, a, b, c, [0, 1, 0]);
  triangle(vertices, a, c, d, [0, 1, 0]);
}

export function tileTopMesh(): number[] {
  const top: number[] = [];
  tileRectangle(top, -0.5, -0.5, 0.5, 0.5);
  return top;
}

export function tileBorderMesh(dashed = false): number[] {
  const border: number[] = [];
  const edge = 0.475;
  const inside = 0.435;
  if (dashed) {
    for (const center of [-0.36, -0.18, 0, 0.18, 0.36]) {
      const start = center - 0.055;
      const end = center + 0.055;
      tileRectangle(border, start, -edge, end, -inside);
      tileRectangle(border, start, inside, end, edge);
      tileRectangle(border, -edge, start, -inside, end);
      tileRectangle(border, inside, start, edge, end);
    }
  } else {
    tileRectangle(border, -edge, -edge, edge, -inside);
    tileRectangle(border, -edge, inside, edge, edge);
    tileRectangle(border, -edge, -inside, -inside, inside);
    tileRectangle(border, inside, -inside, edge, inside);
  }
  return border;
}

export function tilePlusMesh(): number[] {
  const plus: number[] = [];
  tileRectangle(plus, -0.13, -0.028, 0.13, 0.028);
  tileRectangle(plus, -0.028, -0.13, 0.028, -0.028);
  tileRectangle(plus, -0.028, 0.028, 0.028, 0.13);
  return plus;
}

export function tileTargetMeshes() {
  const dot: number[] = [];
  const ring: number[] = [];
  const fill: number[] = [];
  lathe(dot, [[0.115, 0], [0, 0]], 0, 0, 48);
  lathe(ring, [[0.392, 0], [0.35, 0]], 0, 0, 64);
  lathe(fill, [[0.35, 0], [0, 0]], 0, 0, 64);
  return { dot, ring, fill };
}

export function queenStampMesh(): number[] {
  const vertices: number[] = [];
  const silhouette: readonly Point[] = [
    [-0.128, 0.055], [-0.153, -0.105], [-0.074, -0.025], [-0.073, -0.14], [-0.025, -0.05],
    [0, -0.167], [0.025, -0.05], [0.073, -0.14], [0.074, -0.025], [0.153, -0.105],
    [0.128, 0.055], [0.088, 0.081], [0.063, 0.111], [0.109, 0.138], [0.117, 0.164],
    [-0.117, 0.164], [-0.109, 0.138], [-0.063, 0.111], [-0.088, 0.081],
  ];
  function point(index: number): Vec3 {
    const [x, z] = silhouette[index];
    return [x - 0.28, 0, z + 0.25];
  }
  for (const [a, b, c] of profileTriangles(silhouette)) {
    triangle(vertices, point(a), point(c), point(b), [0, 1, 0]);
  }
  for (const index of [1, 3, 5, 7, 9]) {
    const [x, , z] = point(index);
    lathe(vertices, [[0.021, 0], [0, 0]], x, z - 0.027, 12);
  }
  return vertices;
}

export function aimArrowMesh(): number[] {
  const vertices: number[] = [];
  tileRectangle(vertices, 0, -0.021, 0.70, 0.021);
  triangle(vertices, [0.70, 0, -0.10], [0.70, 0, 0.10], [1, 0, 0], [0, 1, 0]);
  return vertices;
}

export function boardMeshes() {
  const rim: number[] = [];
  const trim: number[] = [];
  const light: number[] = [];
  const dark: number[] = [];
  const shadow: number[] = [];
  box(rim, [-4.23,-0.32,-4.23], [4.23,-0.05,4.23]);
  box(trim, [-4.16,-0.051,-4.16], [4.16,-0.006,4.16]);
  for (let column = 0; column < 8; column++) {
    for (let row = 0; row < 8; row++) {
      const x = column - 4;
      const z = row - 4;
      const color = (column + row) % 2 === 0 ? light : dark;
      const a: Vec3 = [x, 0, z];
      const b: Vec3 = [x, 0, z + 1];
      const c: Vec3 = [x + 1, 0, z + 1];
      const d: Vec3 = [x + 1, 0, z];
      triangle(color, a, b, c, [0,1,0]);
      triangle(color, a, c, d, [0,1,0]);
    }
  }
  function shadowQuad(vertices: number[], x: number, z: number) {
    const a: Vec3 = [-x,0,-z];
    const b: Vec3 = [-x,0,z];
    const c: Vec3 = [x,0,z];
    const d: Vec3 = [x,0,-z];
    triangle(vertices, a, b, c, [0,1,0]);
    triangle(vertices, a, c, d, [0,1,0]);
  }
  const floorShadow: number[] = [];
  shadowQuad(shadow, 0.58, 0.50);
  shadowQuad(floorShadow, 4.6, 4.6);
  const tileFloorShadow: number[] = [];
  shadowQuad(tileFloorShadow, 0.87, 0.87);
  const holyHalo: number[] = [];
  shadowQuad(holyHalo, 1.12, 1.12);
  return { rim, trim, light, dark, shadow, floorShadow, tileFloorShadow, holyHalo };
}

export function terrainHeight(level: Terrain = 'normal'): number {
  if (level === 'raised') return 0.27;
  if (level === 'lowered') return -0.24;
  return 0;
}

export type TileHeights = Readonly<Partial<Record<Square, number>>>;

export function terrainMeshes(tiles: readonly Square[], terrain: TerrainChanges, elevations?: TileHeights) {
  const rim: number[] = [];
  const trim: number[] = [];
  const walls: number[] = [];
  const tops: Record<Terrain, { light: number[]; dark: number[] }> = {
    normal: { light: [], dark: [] },
    raised: { light: [], dark: [] },
    lowered: { light: [], dark: [] },
  };
  const moving: { square: Square; light: boolean; vertices: number[] }[] = [];
  const expanded = tiles.length > 64;
  const layout = new Set(tiles);
  const heightAt = (square: Square): number => elevations?.[square] ?? terrainHeight(terrain[square]);
  const edgeHeight = -0.05;

  // The rim is open in the middle so the lowered tiles are visible inside the board.
  if (expanded) {
    box(rim, [-4,-0.32,-4], [4,-0.27,4]);
  } else {
    box(rim, [-4.23,-0.32,-4.23], [4.23,-0.27,4.23]);
    box(rim, [-4.23,-0.27,-4.23], [-4,-0.05,4.23]);
    box(rim, [4,-0.27,-4.23], [4.23,-0.05,4.23]);
    box(rim, [-4,-0.27,-4.23], [4,-0.05,-4]);
    box(rim, [-4,-0.27,4], [4,-0.05,4.23]);
    box(trim, [-4.16,-0.05,-4.16], [-4,-0.006,4.16]);
    box(trim, [4,-0.05,-4.16], [4.16,-0.006,4.16]);
    box(trim, [-4,-0.05,-4.16], [4,-0.006,-4]);
    box(trim, [-4,-0.05,4], [4,-0.006,4.16]);
  }

  const sides: readonly (readonly [number, number, Vec3])[] = [
    [-1,0,[-1,0,0]], [1,0,[1,0,0]], [0,-1,[0,0,-1]], [0,1,[0,0,1]],
  ];
  for (const square of tiles) {
    const [column, rank] = squareCoordinates(square);
    const row = 7 - rank;
    const level = terrain[square] ?? 'normal';
    const height = heightAt(square);
    const x = column - 4;
    const z = row - 4;
    if (squareIndex(square) < 0) box(rim, [x,-0.32,z], [x + 1,-0.27,z + 1]);
    const light = (column + row) % 2 === 0;
    const animating = elevations?.[square] !== undefined;
    const top = animating ? [] : light ? tops[level].light : tops[level].dark;
    if (animating) moving.push({ square, light, vertices: top });
    const a: Vec3 = [x, height, z];
    const b: Vec3 = [x, height, z + 1];
    const c: Vec3 = [x + 1, height, z + 1];
    const d: Vec3 = [x + 1, height, z];
    triangle(top, a, b, c, [0,1,0]);
    triangle(top, a, c, d, [0,1,0]);

    const edges = [[a, b], [c, d], [d, a], [b, c]] as const;
    for (const [index, [dx, dz, normal]] of sides.entries()) {
      const neighbor = squareAt(column + dx, rank - dz);
      const exposed = !layout.has(neighbor);
      if (expanded && exposed) {
        const exposedCorner = (step: number) => dx !== 0 && !layout.has(squareAt(column, rank - step))
          && !layout.has(squareAt(column + dx, rank - step));
        const before = exposedCorner(-1);
        const after = exposedCorner(1);
        const border = (data: number[], width: number, bottom: number, top: number) => {
          const minX = dx < 0 ? x - width : x + dx;
          const maxX = dx < 0 ? x : x + 1 + dx * width;
          const minZ = dz < 0 ? z - width : z + dz - (before ? width : 0);
          const maxZ = dz < 0 ? z : z + 1 + dz * width + (after ? width : 0);
          box(data, [minX, bottom, minZ], [maxX, top, maxZ]);
        };
        border(rim, 0.23, -0.32, edgeHeight);
        border(trim, 0.16, edgeHeight, -0.006);
      }
      const otherHeight = exposed ? edgeHeight : heightAt(neighbor);
      if (otherHeight >= height) continue;
      const [start, end] = edges[index];
      const baseStart: Vec3 = [start[0], otherHeight, start[2]];
      const baseEnd: Vec3 = [end[0], otherHeight, end[2]];
      triangle(walls, start, baseStart, baseEnd, normal);
      triangle(walls, start, baseEnd, end, normal);
    }
  }
  return { rim, trim, walls, tops, moving };
}
