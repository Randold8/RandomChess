import { squareAt, squareCoordinates, squareIndex } from '../src/engine.ts';
import type { Color, ExpansionRow, PieceView, Square, Terrain, TerrainChanges } from '../src/engine.ts';
import {
  aimArrowMesh, boardMeshes, box, bubbleSphere, expansionBorderMesh, floatingCrownMesh, knightEyeMesh, pieceFragments, pieceMeshes, queenStampMesh,
  splitPieceHead, terrainHeight, terrainMeshes, tileBorderMesh, tileTargetMeshes, tileTopMesh,
} from './board-meshes.ts';
import type { TileHeights } from './board-meshes.ts';
import { fragmentRotation, headPopDuration, headPopTiming, paradoxBlastDuration, simulateCaptureKnockback, simulateHeadRoll, simulateKingShatter } from './king-shatter.ts';
import { knightMotion, knightMoveDuration, knightYaw, turnToward } from './knight-motion.ts';
import type { KnightRoute } from './knight-motion.ts';
import { pawnBubbleSamples } from './pawn-bubbles.ts';
import type { PawnBubbleSettings } from './pawn-bubbles.ts';
import { basePieceColors, coatedColor, gameTopsyMaterial, pigmentColor } from './topsy-material.ts';
import type { Rgb, TopsyMaterial } from './topsy-material.ts';
import { ultimatumDuration, ultimatumMotion } from './ultimatum-motion.ts';
import { pawnSpillDuration, pawnSpillPose } from './trenchcoat-motion.ts';
import type { PawnSpill } from './trenchcoat-motion.ts';
import { fallingStars, rookSparkles } from './stars-motion.ts';
import { sampleLeg, sampleLegIntervals, unwrappedLegs } from './wrap-motion.ts';
import type { TravelLeg, TravelPoint } from './wrap-motion.ts';

export type StarsAura = Readonly<{ seed: number; rook: boolean; target: boolean }>;
export type DisplayPiece = PieceView & Readonly<{
  square: Square; topsyTurvy?: boolean; irisColor?: Rgb; knightHeading?: number; stars?: StarsAura;
}>;
export type PieceTravel = Readonly<{ path: readonly Square[]; leap: boolean; knight?: KnightRoute; legs?: readonly TravelLeg[] }>;
type CardAim = Readonly<{ source: Square; dx: number; dz: number; ultimatumRay: readonly Square[] }>;
export type TileTarget = Readonly<{ square: Square; kind: 'move' | 'card'; occupied: boolean }>;
export type TileHighlight = Readonly<{ selected: boolean; last: boolean; inCheck: boolean }>;
export type BoardFrame = Readonly<{
  pieces: readonly DisplayPiece[];
  targets?: readonly TileTarget[];
  expansionRows?: readonly ExpansionRow[];
  highlights?: ReadonlyMap<Square, TileHighlight>;
  ultimatum?: ReadonlySet<Square>;
  paintedRoses?: ReadonlySet<Square>;
  tiles: readonly Square[];
  terrain: TerrainChanges;
  orientation: number;
  view: Color;
}>;
type BubbleEmitter = { piece: DisplayPiece; x: number; y: number; z: number };
type DragModel = {
  piece: DisplayPiece; x: number; y: number; target: Square | null;
  landing?: { square: Square; progress: number; yaw?: number };
};
type Mesh = { buffer: WebGLBuffer; vertices: number };
type ElevationFrame = { start: TerrainChanges; heights: TileHeights; removed: ReadonlySet<Square>; progress: number };
type ShatterFrame = {
  bursts: readonly { finish: Rgb; meshes: readonly Mesh[]; simulation: ReturnType<typeof simulateKingShatter> }[];
  opacity: number;
};
type HolyLight = { victims: readonly DisplayPiece[]; intensity: number; intact: boolean; blastCenter?: Square };
type PiecePosition = { x: number; y: number; z: number; yaw?: number };
type StrikeTrail = { tail: PiecePosition; head: PiecePosition; finish: Rgb; opacity: number };
type KnockedPiece = { piece: DisplayPiece; body: ReturnType<typeof simulateCaptureKnockback>['body']; center: number; opacity: number };
type HeadSplit = { body: Mesh; head: Mesh; center: number; radius: number };
type Beheading = {
  victim: DisplayPiece; split: HeadSplit; pose: ReturnType<typeof simulateHeadRoll>['body']; elapsed: number;
};
type DrawOptions = {
  spin?: number; motion?: ElevationFrame; shatter?: ShatterFrame; holyLight?: HolyLight;
  travel?: ReadonlyMap<Square, PiecePosition>;
  entrance?: { squares: ReadonlySet<Square>; progress: number };
  strikeTrails?: readonly StrikeTrail[];
  knocked?: KnockedPiece;
  beheading?: Beheading;
};

const defaultZoom = 0.08;
const minZoom = 0.008;
const maxZoom = 0.18;
const wheelZoomDuration = 220;
const boardFitDuration = 300;
const boardHeight = 0.84;
const boardCenter = 0.49;
const matchBoardCenter = 0.53;
const elevation = Math.sqrt(1 - boardHeight * boardHeight);
const quarterTurn = Math.PI / 2;
const spinDuration = 1250;
const slideDuration = 520;
const removedTileHeight = -1.2;
export const yellowEntranceDuration = 1600;
const holyLightDuration = 2000;
const fragmentHoldDuration = 3000;
const fragmentFadeDuration = 1200;
const cameraReturnDuration = 900;
const restingPitch = Math.acos(boardHeight);
const colors = {
  rim: [0.22, 0.29, 0.23],
  trim: [0.46, 0.40, 0.29],
  light: [0.92, 0.91, 0.82],
  dark: [0.52, 0.65, 0.51],
  ...basePieceColors,
  yellow: [0.98, 0.76, 0.13],
  zombieWhite: [0.76, 0.87, 0.51],
  zombieBlack: [0.14, 0.30, 0.12],
  shadow: [0.055, 0.088, 0.064],
  raisedLight: [0.86, 0.76, 0.53],
  raisedDark: [0.59, 0.61, 0.38],
  loweredLight: [0.73, 0.82, 0.77],
  loweredDark: [0.37, 0.51, 0.47],
  wall: [0.34, 0.39, 0.29],
  whiteRecess: [0.31, 0.22, 0.13],
  blackRecess: [0.035, 0.050, 0.042],
  gemstone: [0.017, 0.013, 0.011],
  holyLight: [1, 0.78, 0.35],
  whiteStar: [0.70, 0.75, 0.81],
  blackStar: [0.18, 0.20, 0.24],
  target: [0.14, 0.26, 0.19],
  cardTarget: [0.14, 0.40, 0.27],
  cardTargetFill: [1.00, 0.96, 0.83],
  cardAim: [0.55, 0.16, 0.26],
  rose: [0.74, 0.15, 0.27],
  preview: [0.49, 0.61, 0.46],
  focus: [0.086, 0.306, 0.522],
  selection: [0.95, 0.76, 0.32],
  check: [0.78, 0.19, 0.17],
} satisfies Record<string, Rgb>;

const knightIrisPalette: readonly Rgb[] = [
  [0.26, 0.66, 0.94], [0.22, 0.76, 0.70], [0.40, 0.71, 0.29],
  [0.74, 0.79, 0.30], [0.96, 0.67, 0.23], [0.90, 0.42, 0.21],
  [0.83, 0.31, 0.41], [0.86, 0.42, 0.68], [0.64, 0.48, 0.91],
  [0.42, 0.56, 0.93], [0.61, 0.77, 0.86],
];

export function knightIrisColor(matchSeed: string, pieceId: string, createdAt = 0): Rgb {
  const key = matchSeed + ':' + pieceId + ':' + createdAt;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  const unsigned = (hash ^ (hash >>> 16)) >>> 0;
  return knightIrisPalette[unsigned % knightIrisPalette.length];
}

function wearsCrown(piece: DisplayPiece): boolean {
  return piece.isKing === true && piece.kind !== 'king';
}

function pieceYaw(piece: DisplayPiece, orientation: number): number {
  return piece.kind === 'knight' && piece.color !== 'yellow' ? knightYaw(piece.color, orientation, piece.knightHeading)
    : orientation * quarterTurn + (piece.color === 'black' ? Math.PI : 0);
}

const tileColors: Readonly<Record<Terrain, readonly [Rgb, Rgb]>> = {
  normal: [colors.light, colors.dark], raised: [colors.raisedLight, colors.raisedDark],
  lowered: [colors.loweredLight, colors.loweredDark],
};

function ease(progress: number): number {
  return progress ** 3 * (progress * (progress * 6 - 15) + 10);
}

function blendColor(start: Rgb, end: Rgb, progress: number): Rgb {
  const channel = (index: number) => start[index] + (end[index] - start[index]) * progress;
  return [channel(0), channel(1), channel(2)];
}

export function matchViewportTileSize(width: number, height: number): number {
  const rim = 4.23;
  const top = 4 * boardHeight + 1.55 * elevation;
  const bottom = rim * boardHeight + 0.42 * elevation;
  return Math.min(
    width * 0.46 / rim,
    height * (matchBoardCenter - 0.04) / top,
    height * (0.96 - matchBoardCenter) / bottom,
  );
}

export function fitTileSize(
  tiles: readonly Square[], width: number, height: number, yaw: number, pitch: number,
  maximum = width * defaultZoom, center = boardCenter,
): number {
  let size = maximum;
  if (tiles.length <= 64) return size;

  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const tilt = Math.cos(pitch);
  const lift = Math.sin(pitch);
  const halfTile = (Math.abs(c) + Math.abs(s)) * 0.5;
  for (const square of tiles) {
    const [file, rank] = squareCoordinates(square);
    const x = file - 3.5;
    const z = 3.5 - rank;
    const horizontal = Math.abs(x * c - z * s) + halfTile + 0.23;
    const rise = -(x * s + z * c) * tilt;
    const top = rise + halfTile * tilt + 1.55 * lift;
    const bottom = -rise + halfTile * tilt + 0.42 * lift;
    size = Math.min(size, width * 0.46 / horizontal);
    if (top > 0) size = Math.min(size, height * (center - 0.04) / top);
    if (bottom > 0) size = Math.min(size, height * (0.96 - center) / bottom);
  }
  return size;
}

export function tileScreenShift(level: Terrain): number {
  return -terrainHeight(level) * elevation / boardHeight * 100;
}

export function planTileSlide(from: Pick<BoardFrame, 'tiles' | 'terrain'>, to: Pick<BoardFrame, 'tiles' | 'terrain'>) {
  const remaining = new Set(to.tiles);
  const removed = new Set(from.tiles.filter(square => !remaining.has(square)));
  const changed = to.tiles.filter(square => from.terrain[square] !== to.terrain[square]);
  const transitions = [...changed, ...removed].map(square => ({
    square, from: terrainHeight(from.terrain[square]),
    to: removed.has(square) ? removedTileHeight : terrainHeight(to.terrain[square]),
  }));
  return {
    removed,
    heightsAt(progress: number): TileHeights {
      const heights: Partial<Record<Square, number>> = {};
      for (const tile of transitions) heights[tile.square] = tile.from + (tile.to - tile.from) * progress;
      return heights;
    },
  };
}

const vertexSource = `
attribute vec3 position;
attribute vec3 normal;
uniform mediump mat2 viewRotation;
uniform mat3 modelRotation;
uniform vec3 pieceScale;
uniform vec3 offset;
uniform vec2 clipScale;
uniform mediump vec2 tilt;
uniform float centerY;
uniform float depthScale;
uniform mediump float halo;
uniform mediump vec4 starParticle;
varying mediump vec3 surfaceNormal;
varying mediump vec2 shadowPosition;
varying mediump vec2 boardPosition;
varying mediump float surfaceHeight;
void main() {
  shadowPosition = position.xz;
  bool isGlint = starParticle.w > 0.5 && starParticle.w < 1.5;
  vec3 world = halo > 0.5 || isGlint ? offset : modelRotation * (position * pieceScale) + offset;
  vec2 billboard = halo > 0.5 ? position.xz : vec2(0.0);
  if (isGlint) {
    float c = cos(starParticle.z);
    float s = sin(starParticle.z);
    billboard = mat2(c, s, -s, c) * (position.xz * starParticle.xy);
  }
  boardPosition = world.xz;
  vec2 plane = viewRotation * boardPosition;
  surfaceHeight = world.y;
  float projectedY = world.y * tilt.y - plane.y * tilt.x;
  float depth = plane.y * tilt.y + world.y * tilt.x;
  vec2 projected = (vec2(plane.x, projectedY) + billboard) * clipScale;
  gl_Position = vec4(projected.x, projected.y + centerY, -depth * depthScale, 1.0);
  vec3 turnedNormal = modelRotation * (normal / pieceScale);
  vec2 normalPlane = viewRotation * turnedNormal.xz;
  surfaceNormal = vec3(normalPlane.x, turnedNormal.y, normalPlane.y);
}
`;

const fragmentSource = `
precision mediump float;
uniform vec4 color;
uniform vec2 heightClip;
uniform float shadowKind;
uniform float tileMarker;
uniform float strikeBlur;
uniform mediump float halo;
uniform mediump vec4 starParticle;
uniform float emission;
uniform float coatedPawn;
uniform float coatGloss;
uniform float coatRoughness;
uniform float coatMetallic;
uniform float coatTranslucency;
uniform float bubble;
uniform vec4 bubbleLook;
uniform vec4 knightIris;
uniform mediump vec2 tilt;
uniform mediump mat2 viewRotation;
varying mediump vec3 surfaceNormal;
varying mediump vec2 shadowPosition;
varying mediump vec2 boardPosition;
varying mediump float surfaceHeight;
uniform vec4 shadowBounds;
float starProfile(vec2 point) {
  vec2 p = sqrt(abs(point));
  return p.x + p.y;
}
void main() {
  if (heightClip.x > 0.5 && surfaceHeight < heightClip.y) discard;
  if (starParticle.w > 0.5) {
    vec2 uv = shadowPosition;
    vec3 starCore = color.r > 0.5 ? vec3(1.0) : vec3(0.012, 0.016, 0.024);
    if (starParticle.w < 1.5) {
      float shape = starProfile(uv);
      float star = 1.0 - smoothstep(0.89, 1.02, shape);
      float core = 1.0 - smoothstep(0.58, 0.92, shape);
      float glow = pow(max(0.0, 1.0 - length(uv)), 2.0) * 0.52;
      gl_FragColor = vec4(mix(color.rgb, starCore, core), color.a * max(star, glow));
    } else {
      float tailDistance = clamp((uv.y + 0.62) / 1.65, 0.0, 1.0);
      float width = mix(0.88, 0.12, tailDistance);
      float fade = smoothstep(-0.73, -0.56, uv.y) * pow(1.0 - tailDistance, 0.66);
      float plume = (1.0 - smoothstep(0.0, width, abs(uv.x))) * fade * 0.62;
      float ribbon = (1.0 - smoothstep(0.02, width * 0.40, abs(uv.x))) * fade;
      vec2 head = vec2(uv.x, (uv.y + 0.62) * 2.9);
      float star = 1.0 - smoothstep(0.76, 1.04, starProfile(head));
      float glow = (1.0 - smoothstep(0.12, 1.04, length(head))) * 0.72;
      vec3 light = mix(color.rgb, starCore, max(star, ribbon));
      gl_FragColor = vec4(light, color.a * max(star, max(glow, max(plume, ribbon))));
    }
    return;
  }
  if (tileMarker > 0.5) {
    gl_FragColor = color;
    return;
  }
  if (strikeBlur > 0.5) {
    float along = clamp(shadowPosition.x + 0.5, 0.0, 1.0);
    float across = 2.0 * abs(shadowPosition.y);
    float width = mix(0.26, 0.94, along);
    float edge = 1.0 - smoothstep(0.02, width, across);
    float caps = smoothstep(0.0, 0.24, along) * (1.0 - smoothstep(0.80, 1.0, along));
    float highlight = pow(max(0.0, 1.0 - across), 4.0);
    gl_FragColor = vec4(mix(color.rgb, vec3(1.0, 0.94, 0.84), highlight * 0.46), edge * caps * color.a);
    return;
  }
  if (bubble > 0.5) {
    vec3 n = normalize(surfaceNormal);
    vec3 eye = vec3(0.0, tilt.x, tilt.y);
    float facing = clamp(dot(n, eye), 0.0, 1.0);
    float radial = sqrt(1.0 - facing * facing);
    float edge = 1.0 - bubbleLook.x;
    float outline = smoothstep(edge - 0.022, edge + 0.022, radial);

    // The contour follows the camera. The reflected lights are fixed in board space.
    vec3 boardNormal = vec3(dot(viewRotation[0], n.xz), n.y, dot(viewRotation[1], n.xz));
    vec3 boardEye = vec3(viewRotation[0].y * tilt.y, tilt.x, viewRotation[1].y * tilt.y);
    vec3 key = normalize(boardEye + vec3(-0.56, 0.72, 0.41));
    vec3 accent = normalize(boardEye + vec3(0.68, 0.54, -0.50));
    float glare = bubbleLook.w * max(pow(max(0.0, dot(boardNormal, key)), 40.0),
      0.55 * pow(max(0.0, dot(boardNormal, accent)), 84.0));
    float opacity = max(bubbleLook.z, max(outline * bubbleLook.y, glare));
    vec3 tint = mix(color.rgb, vec3(1.0, 0.94, 0.99), glare * 0.92);
    gl_FragColor = vec4(tint, opacity * color.a);
    return;
  }
  if (halo > 0.5) {
    float falloff = 1.0 - smoothstep(0.05, 1.08, length(shadowPosition));
    gl_FragColor = vec4(color.rgb, color.a * falloff * falloff);
    return;
  }
  if (shadowKind > 0.5) {
    float alpha;
    if (shadowKind > 1.5) {
      float extent = shadowKind > 2.5 ? 0.41 : 3.84;
      float fade = shadowKind > 2.5 ? 0.43 : 0.76;
      vec2 edge = max(abs(shadowPosition) - vec2(extent), vec2(0.0));
      alpha = 1.0 - smoothstep(0.06, fade, length(edge));
    } else {
      float radius = length(shadowPosition / vec2(0.58, 0.50));
      vec2 reach = min(boardPosition - shadowBounds.xy, shadowBounds.zw - boardPosition);
      alpha = (1.0 - smoothstep(0.24, 1.0, radius))
        * smoothstep(0.0, 0.03, min(reach.x, reach.y));
    }
    gl_FragColor = vec4(color.rgb, color.a * alpha);
    return;
  }
  vec3 normal = normalize(surfaceNormal);
  vec3 light = normalize(vec3(-0.47, 0.85, -0.29));
  vec3 halfVector = normalize(light + vec3(0.0, 0.84, 0.54));
  float diffuse = max(0.0, dot(normal, light));
  float gloss = pow(max(0.0, dot(normal, halfVector)), 21.0) * 0.20;
  vec3 lit = color.rgb * (0.52 + diffuse * 0.55) + gloss;
  if (knightIris.a > 0.5) {
    vec3 view = vec3(0.0, tilt.x, tilt.y);
    float facing = clamp(dot(normal, view), 0.0, 1.0);
    float iris = 1.0 - smoothstep(0.42, 0.78, facing);
    vec3 pigment = mix(color.rgb, knightIris.rgb * 0.51, iris);

    // Keep the lights in board space so their reflections travel across the curved eye as the camera moves.
    vec3 reflected = reflect(-view, normal);
    vec3 reflectedInBoard = vec3(dot(viewRotation[0], reflected.xz), reflected.y, dot(viewRotation[1], reflected.xz));
    vec3 boardNormal = vec3(dot(viewRotation[0], normal.xz), normal.y, dot(viewRotation[1], normal.xz));
    vec3 keyLight = normalize(vec3(0.53, 0.76, -0.38));
    vec3 fillLight = normalize(vec3(-0.68, 0.60, 0.38));
    float formLight = max(0.0, dot(boardNormal, keyLight));
    float key = max(0.0, dot(reflectedInBoard, keyLight));
    float fill = max(0.0, dot(reflectedInBoard, fillLight));
    float fresnel = 0.045 + 0.955 * pow(1.0 - facing, 5.0);
    float reflection = (18.0 * pow(key, 42.0) + 1.1 * pow(key, 7.0) + 3.8 * pow(fill, 22.0)) * fresnel;
    lit = pigment * (0.45 + 0.55 * formLight) + vec3(1.0, 0.98, 0.95) * reflection;
  }
  float opacity = color.a;
  if (coatedPawn > 0.5) {
    vec3 eye = vec3(0.0, tilt.x, tilt.y);
    float power = mix(80.0, 12.0, coatRoughness);
    float glint = pow(max(0.0, dot(normal, normalize(light + eye))), power) * coatGloss;
    vec3 painted = color.rgb * (0.52 + diffuse * 0.55) + vec3(1.0, 0.95, 0.98) * glint;
    vec3 reflection = reflect(-eye, normal);
    float fill = smoothstep(-0.32, 0.70, reflection.y);
    float strip = 1.0 - smoothstep(0.05, 0.29, abs(dot(reflection, vec3(0.44, 0.77, -0.46)) - 0.45));
    float rim = pow(1.0 - clamp(dot(normal, eye), 0.0, 1.0), 3.0);
    vec3 polish = mix(color.rgb, vec3(1.0, 0.90, 0.97), 0.80);
    vec3 metal = color.rgb * (0.30 + 0.52 * fill + 0.20 * diffuse)
      + polish * (0.35 * strip + glint + 0.22 * rim);
    lit = mix(painted, metal, coatMetallic);
    if (coatTranslucency > 0.0) {
      // Rotate the reflection into board coordinates so the reflected lights stay fixed during an orbit.
      vec3 environment = vec3(
        dot(viewRotation[0], reflection.xz), reflection.y, dot(viewRotation[1], reflection.xz)
      );
      float window = pow(max(0.0, dot(environment, vec3(-0.55, 0.75, 0.36))), mix(30.0, 8.0, coatRoughness));
      float stripLight = 1.0 - smoothstep(0.04, 0.19, abs(dot(environment, vec3(0.78, 0.51, -0.36)) - 0.48));
      lit += vec3(1.0, 0.91, 0.98) * coatTranslucency * (0.70 * window + 0.28 * stripLight + 0.20 * rim);
      opacity *= 1.0 - coatTranslucency * (0.57 - 0.42 * rim);
    }
  }
  vec3 gold = mix(vec3(1.0, 0.68, 0.25), vec3(1.0, 0.99, 0.89), emission);
  vec3 glowing = mix(lit, gold, emission * 0.96) + gold * emission * 0.18 * (1.0 - diffuse);
  gl_FragColor = vec4(glowing, opacity);
}
`;

function makeProgram(gl: WebGLRenderingContext): WebGLProgram {
  function shader(type: number, source: string) {
    const result = gl.createShader(type);
    if (!result) throw new Error('Unable to create a board shader');
    gl.shaderSource(result, source);
    gl.compileShader(result);
    if (!gl.getShaderParameter(result, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(result);
      gl.deleteShader(result);
      throw new Error(message ?? 'Unable to compile the board shader');
    }
    return result;
  }
  const vertex = shader(gl.VERTEX_SHADER, vertexSource);
  const fragment = shader(gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  if (!program) throw new Error('Unable to create the board program');
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const message = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(message ?? 'Unable to link the board program');
  }
  return program;
}

export interface BoardScene {
  show(frame: BoardFrame): void;
  hoverSquare(square: Square | null): void;
  setCardAim(aim: CardAim | null): void;
  focusSquare(square: Square | null): void;
  setTopsyMaterial(material: TopsyMaterial): void;
  movePieces(from: BoardFrame, travel: readonly PieceTravel[], done: () => void): void;
  spillPawns(frame: BoardFrame, spills: readonly PawnSpill[], done: () => void): void;
  revealYellowKings(frame: BoardFrame, squares: ReadonlySet<Square>, done: () => void): void;
  strikeUltimatum(frame: BoardFrame, strike: Readonly<{ from: Square; to: Square; leg?: TravelLeg }>, done: () => void): void;
  spin(from: BoardFrame, clockwiseQuarterTurns: number, done: () => void): void;
  popPieceHead(frame: BoardFrame, victim: DisplayPiece, done: () => void): void;
  shatterKings(frame: BoardFrame, victims: readonly DisplayPiece[], done: () => void): void;
  blastPieces(frame: BoardFrame, victims: readonly DisplayPiece[], center: Square, done: () => void): void;
  slide(from: BoardFrame, to: BoardFrame, done: () => void): void;
  orbit(deltaX: number, deltaY: number): void;
  zoomByWheel(delta: number, smooth: boolean): void;
  fitAddedTiles(from: BoardFrame, tiles: readonly Square[], smooth: boolean, done: () => void): boolean;
  returnCamera(done: () => void): void;
  resetCamera(): void;
  cancelAnimation(): void;
  drag(source: Square, clientX: number, clientY: number, target: Square | null): void;
  settleDrag(clientX: number, clientY: number, target: Square, progress: number, yaw?: number): void;
  endDrag(): void;
}

type BoardSceneOptions = {
  initialZoom?: number;
  fillViewport?: boolean;
  previewPieceScale?: (kind: string) => Vec3;
};

export function createBoardScene(canvas: HTMLCanvasElement, onUnavailable: () => void, options: BoardSceneOptions = {}): BoardScene | null {
  try {
    const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: false });
    return gl ? makeScene(canvas, gl, onUnavailable, options) : null;
  } catch (error) {
    console.warn('3D board unavailable', error);
    return null;
  }
}

function makeScene(
  canvas: HTMLCanvasElement, gl: WebGLRenderingContext, onUnavailable: () => void,
  { initialZoom = defaultZoom, fillViewport = false, previewPieceScale }: BoardSceneOptions,
): BoardScene {
  const centerY = fillViewport ? matchBoardCenter : boardCenter;
  const zoomWidth = (width: number, height: number) => fillViewport ? matchViewportTileSize(width, height) / defaultZoom : width;
  const program = makeProgram(gl);
  const position = gl.getAttribLocation(program, 'position');
  const normal = gl.getAttribLocation(program, 'normal');
  const uniforms = {
    viewRotation: gl.getUniformLocation(program, 'viewRotation'),
    modelRotation: gl.getUniformLocation(program, 'modelRotation'),
    pieceScale: gl.getUniformLocation(program, 'pieceScale'),
    clipScale: gl.getUniformLocation(program, 'clipScale'),
    centerY: gl.getUniformLocation(program, 'centerY'),
    depthScale: gl.getUniformLocation(program, 'depthScale'),
    tilt: gl.getUniformLocation(program, 'tilt'),
    offset: gl.getUniformLocation(program, 'offset'),
    color: gl.getUniformLocation(program, 'color'),
    heightClip: gl.getUniformLocation(program, 'heightClip'),
    shadowKind: gl.getUniformLocation(program, 'shadowKind'),
    tileMarker: gl.getUniformLocation(program, 'tileMarker'),
    strikeBlur: gl.getUniformLocation(program, 'strikeBlur'),
    emission: gl.getUniformLocation(program, 'emission'),
    coatedPawn: gl.getUniformLocation(program, 'coatedPawn'),
    coatGloss: gl.getUniformLocation(program, 'coatGloss'),
    coatRoughness: gl.getUniformLocation(program, 'coatRoughness'),
    coatMetallic: gl.getUniformLocation(program, 'coatMetallic'),
    coatTranslucency: gl.getUniformLocation(program, 'coatTranslucency'),
    bubble: gl.getUniformLocation(program, 'bubble'),
    bubbleLook: gl.getUniformLocation(program, 'bubbleLook'),
    knightIris: gl.getUniformLocation(program, 'knightIris'),
    halo: gl.getUniformLocation(program, 'halo'),
    starParticle: gl.getUniformLocation(program, 'starParticle'),
    shadowBounds: gl.getUniformLocation(program, 'shadowBounds'),
  };
  function upload(values: readonly number[], reuse?: WebGLBuffer): Mesh {
    const buffer = reuse ?? gl.createBuffer();
    if (!buffer) throw new Error('Unable to create board geometry');
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(values), reuse ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    return { buffer, vertices: values.length / 6 };
  }
  const geometry = boardMeshes();
  const shadow = upload(geometry.shadow);
  const floorShadow = upload(geometry.floorShadow);
  const perimeterShadow = upload(geometry.perimeterShadow);
  let tileFloorShadow: Mesh | undefined;
  let sinkingTile: Mesh | undefined;
  let highlightTop: Mesh | undefined;
  let targetMeshes: { dot: Mesh; ring: Mesh; fill: Mesh } | undefined;
  const expansionBorders = new Map<number, Mesh>();
  let tileBorder: Mesh | undefined;
  let queenStamp: Mesh | undefined;
  let aimArrow: Mesh | undefined;
  let strikeBlur: Mesh | undefined;
  let haloMesh: Mesh | undefined;
  let bubbleMesh: Mesh | undefined;
  let crownMesh: Mesh | undefined;
  const fractures = new Map<string, { geometry: ReturnType<typeof pieceFragments>; meshes: Mesh[] }>();
  const headSplits = new Map<string, HeadSplit>();
  const pieceGeometry = pieceMeshes();
  const eyeGeometry = knightEyeMesh();
  const knightEyes = eyeGeometry.length ? upload(eyeGeometry) : undefined;
  const pieces = new Map(Object.entries(pieceGeometry).map(([kind, vertices]) => {
    let height = 0;
    let radiusSquared = 0;
    for (let index = 0; index < vertices.length; index += 6) {
      height = Math.max(height, vertices[index + 1]);
      radiusSquared = Math.max(radiusSquared, vertices[index] ** 2 + vertices[index + 2] ** 2);
    }
    return [kind, { mesh: upload(vertices), height, radius: Math.sqrt(radiusSquared) * 0.9 }];
  }));


  canvas.parentElement?.style.setProperty('--board-center', centerY * 100 + '%');
  canvas.parentElement?.style.setProperty('--board-height-scale', String(boardHeight));

  type SurfaceBatch = { mesh: Mesh; light: Rgb; dark: Rgb };
  const terrainBuffers: WebGLBuffer[] = [];
  let cachedTerrain: { tiles: readonly Square[]; layout: TerrainChanges; batches: SurfaceBatch[] } | null = null;
  let tileSize = 0;
  let cameraZoom = initialZoom;
  let zoomTarget = initialZoom;
  let coatedColors: Record<Color, Rgb>;
  let coatTranslucency = 0;
  let bubbleSettings: PawnBubbleSettings | undefined;
  let bubbleTints: Record<Color, Rgb>;
  let ambientFrame = 0;
  const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
  let wheelFrame = 0;
  let wheelInput = 0;
  let cameraYaw = 0;
  let cameraPitch = restingPitch;
  let current: BoardFrame | null = null;
  let hoveredSquare: Square | null = null;
  let cardAim: CardAim | null = null;
  let focusedSquare: Square | null = null;
  let drag: DragModel | null = null;
  let animationFrame = 0;
  let available = true;
  let lastBuffer: WebGLBuffer | null = null;

  gl.useProgram(program);
  gl.uniform3f(uniforms.pieceScale, 1, 1, 1);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.enableVertexAttribArray(position);
  gl.enableVertexAttribArray(normal);
  gl.clearColor(0, 0, 0, 0);
  gl.uniform1f(uniforms.centerY, 1 - 2 * centerY);
  setTopsyMaterial(gameTopsyMaterial);

  function setTopsyMaterial(material: TopsyMaterial) {
    coatedColors = {
      white: coatedColor('white', material.white),
      black: coatedColor('black', material.black),
    };
    gl.uniform1f(uniforms.coatGloss, material.gloss);
    gl.uniform1f(uniforms.coatRoughness, material.roughness);
    gl.uniform1f(uniforms.coatMetallic, material.metallic);
    coatTranslucency = material.translucency ?? 0;
    gl.uniform1f(uniforms.coatTranslucency, coatTranslucency);
    bubbleSettings = material.bubbles;
    bubbleTints = { white: pigmentColor(material.white.tint), black: pigmentColor(material.black.tint) };
    if (bubbleSettings) {
      const { outlineWidth, outlineOpacity, fillOpacity, glare } = bubbleSettings;
      gl.uniform4f(uniforms.bubbleLook, outlineWidth, outlineOpacity, fillOpacity, glare);
    }
    redraw();
    syncAmbientAnimation();
  }

  function matrix(location: WebGLUniformLocation | null, angle: number) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    gl.uniformMatrix2fv(location, false, [c, s, -s, c]);
  }

  function rotateModel(angle: number) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    gl.uniformMatrix3fv(uniforms.modelRotation, false, [c, 0, s, 0, 1, 0, -s, 0, c]);
  }

  function submit(mesh: Mesh, color: Rgb, x = 0, y = 0, z = 0, opacity = 1) {
    if (lastBuffer !== mesh.buffer) {
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
      gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 24, 0);
      gl.vertexAttribPointer(normal, 3, gl.FLOAT, false, 24, 12);
      lastBuffer = mesh.buffer;
    }
    gl.uniform3f(uniforms.offset, x, y, z);
    gl.uniform4f(uniforms.color, color[0], color[1], color[2], opacity);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.vertices);
  }

  function pieceColor(piece: DisplayPiece): Rgb {
    if (piece.color === 'yellow') return colors.yellow;
    const finish = piece.topsyTurvy ? coatedColors[piece.color] : colors[piece.color];
    if (!piece.isZombie) return finish;
    const tint = piece.color === 'white' ? colors.zombieWhite : colors.zombieBlack;
    return piece.topsyTurvy ? blendColor(finish, tint, 0.65) : tint;
  }

  function submitHeadSurfaces(piece: DisplayPiece, x: number, y: number, z: number, opacity: number) {
    if (piece.kind === 'bishop') {
      const recess = piece.color === 'white' ? colors.whiteRecess : colors.blackRecess;
      submit(pieces.get('bishopRecess')!.mesh, recess, x, y, z, opacity);
    } else if (piece.kind === 'knight' && knightEyes) {
      if (piece.irisColor) gl.uniform4f(uniforms.knightIris, ...piece.irisColor, 1);
      submit(knightEyes, colors.gemstone, x, y, z, opacity);
      if (piece.irisColor) gl.uniform4f(uniforms.knightIris, 0, 0, 0, 0);
    }
  }

  function submitPiece(piece: DisplayPiece, x: number, y: number, z: number, opacity = 1) {
    if (previewPieceScale) gl.uniform3f(uniforms.pieceScale, ...previewPieceScale(piece.kind));
    if (piece.topsyTurvy) gl.uniform1f(uniforms.coatedPawn, 1);
    submit((pieces.get(piece.kind) ?? pieces.get('pawn')!).mesh, pieceColor(piece), x, y, z, opacity);
    if (piece.topsyTurvy) gl.uniform1f(uniforms.coatedPawn, 0);
    submitHeadSurfaces(piece, x, y, z, opacity);
    if (previewPieceScale) gl.uniform3f(uniforms.pieceScale, 1, 1, 1);
  }

  function submitTranslucentPiece(piece: DisplayPiece, x: number, y: number, z: number, opacity = 1) {
    // Blend only the visible surface so overlapping mesh sections do not stack opacity.
    gl.colorMask(false, false, false, false);
    submitPiece(piece, x, y, z);
    gl.colorMask(true, true, true, true);
    gl.depthMask(false);
    gl.depthFunc(gl.EQUAL);
    submitPiece(piece, x, y, z, opacity);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
  }

  function submitBeheading({ victim, split, pose, elapsed }: Beheading, { x, y, z }: PiecePosition) {
    const { body, head, center } = split;
    const { seconds, bodyOpacity, headOpacity } = headPopTiming(elapsed);
    if (!seconds) {
      rotateModel(pose.yaw);
      if (victim.topsyTurvy && coatTranslucency > 0) submitTranslucentPiece(victim, x, y, z);
      else submitPiece(victim, x, y, z);
      return;
    }

    const finish = pieceColor(victim);
    const paintOpacity = victim.topsyTurvy ? 1 - coatTranslucency : 1;
    const rotation = fragmentRotation(pose);
    const headX = pose.x - rotation[3] * center;
    const headY = pose.y - rotation[4] * center;
    const headZ = pose.z - rotation[5] * center;

    if (victim.topsyTurvy) gl.uniform1f(uniforms.coatedPawn, 1);
    if (bodyOpacity > 0) {
      rotateModel(pose.yaw);
      const opacity = bodyOpacity * paintOpacity;
      gl.depthMask(opacity === 1);
      submit(body, finish, x, y - (1 - bodyOpacity) * 0.18, z, opacity);
    }
    if (headOpacity > 0) {
      gl.uniformMatrix3fv(uniforms.modelRotation, false, rotation);
      const opacity = headOpacity * paintOpacity;
      gl.depthMask(opacity === 1);
      submit(head, finish, headX, headY, headZ, opacity);
      submitHeadSurfaces(victim, headX, headY, headZ, opacity);
    }
    gl.depthMask(true);
    if (victim.topsyTurvy) gl.uniform1f(uniforms.coatedPawn, 0);
  }

  function submitCrown(piece: DisplayPiece, { x, y, z }: PiecePosition, bob: number, opacity = 1) {
    if (!wearsCrown(piece) || opacity <= 0) return;
    crownMesh ??= upload(floatingCrownMesh());
    const { height } = pieces.get(piece.kind) ?? pieces.get('pawn')!;
    submit(crownMesh, pieceColor(piece), x, y + height + 0.05 + bob, z, opacity);
  }

  function submitStars(piecesOnBoard: readonly DisplayPiece[], positionAt: (square: Square) => PiecePosition, angle: number, seconds: number) {
    if (!piecesOnBoard.some(piece => piece.stars)) return;
    haloMesh ??= upload(geometry.holyHalo);
    const pitchSin = Math.sin(cameraPitch);
    const viewX = Math.sin(angle) * pitchSin;
    const viewY = Math.cos(cameraPitch);
    const viewZ = Math.cos(angle) * pitchSin;
    const reduced = motionPreference.matches;
    gl.depthMask(false);
    for (const piece of piecesOnBoard) {
      const stars = piece.stars;
      if (!stars) continue;
      const { x, y, z } = positionAt(piece.square);
      const { height } = pieces.get(piece.kind) ?? pieces.get('pawn')!;
      const tint = piece.color === 'black' ? colors.whiteStar : colors.blackStar;
      if (stars.rook) {
        for (const light of rookSparkles(seconds, stars.seed, height, reduced)) {
          gl.uniform4f(uniforms.starParticle, light.size, light.size * 1.12, light.angle, 1);
          submit(haloMesh, tint, x + light.x, y + light.y, z + light.z, light.opacity);
        }
      }
      if (stars.target) {
        for (const star of fallingStars(seconds, stars.seed, height, reduced)) {
          const sideX = star.dy * viewZ - star.dz * viewY;
          const sideY = star.dz * viewX - star.dx * viewZ;
          const sideZ = star.dx * viewY - star.dy * viewX;
          const width = Math.hypot(sideX, sideY, sideZ);
          if (width < 0.01) continue;
          const spread = star.size / width;
          const headOffset = 0.62 * star.tail;
          // The trail runs along the world-space trajectory, so it stays close even when the camera orbits.
          gl.uniformMatrix3fv(uniforms.modelRotation, false, [
            sideX * spread, sideY * spread, sideZ * spread, 0, 1, 0,
            -star.dx * star.tail, -star.dy * star.tail, -star.dz * star.tail,
          ]);
          gl.uniform4f(uniforms.starParticle, 0, 0, 0, 2);
          submit(haloMesh, tint, x + star.x - star.dx * headOffset,
            y + star.y - star.dy * headOffset, z + star.z - star.dz * headOffset, star.opacity);
        }
      }
    }
    gl.uniform4f(uniforms.starParticle, 0, 0, 0, 0);
    rotateModel(0);
    gl.depthMask(true);
  }

  function submitBubbles(emitters: readonly BubbleEmitter[], angle: number) {
    const settings = bubbleSettings;
    if (!settings || settings.rate <= 0 || !emitters.length) return;

    const time = motionPreference.matches ? 0.86 : performance.now() / 1000;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const pitchCos = Math.cos(cameraPitch);
    const pitchSin = Math.sin(cameraPitch);
    const pawnHeight = pieces.get('pawn')!.height;
    const particles: { x: number; y: number; z: number; depth: number; radius: number; opacity: number; tint: Rgb }[] = [];
    for (const emitter of emitters) {
      if (emitter.piece.color === 'yellow') continue;
      const [file, rank] = squareCoordinates(emitter.piece.square);
      const seed = Math.imul(file + 1, 0x18b82f) ^ Math.imul(rank + 1, 0x351d77);
      for (const sample of pawnBubbleSamples(settings, time, seed)) {
        const x = emitter.x + sample.x;
        const y = emitter.y + pawnHeight + sample.y;
        const z = emitter.z + sample.z;
        const depth = (x * s + z * c) * pitchSin + y * pitchCos;
        particles.push({ x, y, z, depth, radius: sample.radius, opacity: sample.opacity, tint: bubbleTints[emitter.piece.color] });
      }
    }
    if (!particles.length) return;

    bubbleMesh ??= upload(bubbleSphere());
    gl.depthMask(false);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.uniform1f(uniforms.bubble, 1);
    particles.sort((a, b) => a.depth - b.depth);
    for (const { x, y, z, radius, opacity, tint } of particles) {
      gl.uniformMatrix3fv(uniforms.modelRotation, false, [radius, 0, 0, 0, radius, 0, 0, 0, radius]);
      submit(bubbleMesh, tint, x, y, z, opacity);
    }
    gl.uniform1f(uniforms.bubble, 0);
    gl.disable(gl.CULL_FACE);
    gl.depthMask(true);
  }

  function submitTileHighlights(frame: BoardFrame, heightAt: (square: Square) => number) {
    const highlights = frame.highlights;
    const hover = hoveredSquare;
    const hovered = highlights && hover && frame.tiles.includes(hover)
      && !frame.expansionRows?.some(row => row.tiles.includes(hover)) ? hover : null;
    if (!highlights?.size && !hovered && !frame.paintedRoses?.size) return;

    highlightTop ??= upload(tileTopMesh());
    const squares = new Set([...(frame.paintedRoses ?? []), ...(highlights?.keys() ?? [])]);
    if (hovered) squares.add(hovered);
    gl.depthMask(false);
    for (const square of squares) {
      const [file, rank] = squareCoordinates(square);
      const level = frame.terrain[square] ?? 'normal';
      const light = (file + 7 - rank + frame.orientation) % 2 === 0;
      const highlight = highlights?.get(square);
      const painted = frame.paintedRoses?.has(square);
      let color = tileColors[level][light ? 0 : 1];
      if (painted) color = blendColor(color, colors.rose, 0.82);
      if (highlight?.inCheck) color = blendColor(color, colors.check, 0.44);
      if (highlight?.selected) color = blendColor(color, colors.selection, painted ? 0.25 : 0.63);
      else if (square === hovered) color = blendColor(color, colors.selection, 0.26);
      else if (highlight?.last && !painted) color = blendColor(color, colors.selection, 0.34);
      submit(highlightTop, color, file - 3.5, heightAt(square) + 0.003, 3.5 - rank);
    }
    gl.depthMask(true);
  }

  function submitStrikeTrail({ tail, head, finish, opacity }: StrikeTrail, angle: number) {
    const dx = head.x - tail.x;
    const dy = head.y - tail.y;
    const dz = head.z - tail.z;
    const viewX = Math.sin(angle) * Math.sin(cameraPitch);
    const viewY = Math.cos(cameraPitch);
    const viewZ = Math.cos(angle) * Math.sin(cameraPitch);
    const sideX = dy * viewZ - dz * viewY;
    const sideY = dz * viewX - dx * viewZ;
    const sideZ = dx * viewY - dy * viewX;
    const width = Math.hypot(sideX, sideY, sideZ);
    if (opacity <= 0 || width < 0.001) return;

    strikeBlur ??= upload(tileTopMesh());
    const scale = 1.04 / width;
    gl.depthMask(false);
    gl.uniform1f(uniforms.strikeBlur, 1);
    gl.uniformMatrix3fv(uniforms.modelRotation, false, [
      dx, dy, dz, 0, 1, 0, sideX * scale, sideY * scale, sideZ * scale,
    ]);
    submit(strikeBlur, finish, (tail.x + head.x) / 2, (tail.y + head.y) / 2 + 0.39, (tail.z + head.z) / 2, opacity * 0.80);
    gl.uniform1f(uniforms.strikeBlur, 0);
    gl.depthMask(true);
  }

  function submitTileMarkers(frame: BoardFrame, heightAt: (square: Square) => number) {
    const targets = frame.targets ?? [];
    const expansionRows = frame.expansionRows ?? [];
    const focusSquare = focusedSquare;
    const hoverSquare = hoveredSquare;
    const focusedRow = focusSquare ? expansionRows.find(row => row.tiles.includes(focusSquare)) : undefined;
    const hoveredRow = hoverSquare ? expansionRows.find(row => row.tiles.includes(hoverSquare)) : undefined;
    const focus = frame.highlights && focusedSquare && !focusedRow && frame.tiles.includes(focusedSquare) ? focusedSquare : null;
    const drop = drag?.target;
    const aim = frame.highlights ? cardAim : null;
    if (!targets.length && !expansionRows.length && !focus && !drop && !frame.ultimatum?.size && !aim) return;

    gl.depthMask(false);
    gl.uniform1f(uniforms.tileMarker, 1);
    if (frame.ultimatum?.size || aim?.ultimatumRay.length) {
      queenStamp ??= upload(queenStampMesh());
      if (frame.view === 'black') rotateModel(Math.PI);
      for (const square of new Set([...(frame.ultimatum ?? []), ...(aim?.ultimatumRay ?? [])])) {
        if (!frame.tiles.includes(square)) continue;
        const [file, rank] = squareCoordinates(square);
        const opacity = frame.ultimatum?.has(square) ? 0.94 : 0.50;
        submit(queenStamp, colors.cardAim, file - 3.5, heightAt(square) + 0.006, 3.5 - rank, opacity);
      }
      rotateModel(0);
    }
    for (const row of expansionRows) {
      const active = row === (hoveredRow ?? focusedRow);
      const ink = active ? (hoveredRow ? colors.cardTarget : colors.focus) : colors.preview;
      const missing = new Set(row.missing);
      highlightTop ??= upload(tileTopMesh());
      rotateModel(row.horizontal ? 0 : -quarterTurn);
      for (const [index, square] of row.tiles.entries()) {
        const [file, rank] = squareCoordinates(square);
        const x = file - 3.5;
        const z = 3.5 - rank;
        const y = heightAt(square) + 0.009;
        const unbuilt = missing.has(square);
        if (active || unbuilt) {
          const opacity = active ? (unbuilt ? 0.78 : 0.34) : 0.32;
          submit(highlightTop, colors.preview, x, y, z, opacity);
        }
        const start = index === 0;
        const end = index === row.tiles.length - 1;
        const key = Number(start) + 2 * Number(end);
        let border = expansionBorders.get(key);
        if (!border) {
          border = upload(expansionBorderMesh(start, end));
          expansionBorders.set(key, border);
        }
        submit(border, ink, x, y, z, active ? 0.95 : 0.58);
      }
    }
    if (expansionRows.length) rotateModel(0);
    for (const target of targets) {
      const { square } = target;
      const [file, rank] = squareCoordinates(square);
      const x = file - 3.5;
      const y = heightAt(square) + 0.006;
      const z = 3.5 - rank;
      if (!targetMeshes) {
        const { dot, ring, fill } = tileTargetMeshes();
        targetMeshes = { dot: upload(dot), ring: upload(ring), fill: upload(fill) };
      }
      const { occupied } = target;
      const card = target.kind === 'card';
      if (occupied && card) submit(targetMeshes.fill, colors.cardTargetFill, x, y, z, 0.21);
      const ink = occupied && card ? colors.cardTarget : colors.target;
      submit(occupied ? targetMeshes.ring : targetMeshes.dot, ink, x, y, z, occupied ? 0.76 : 0.51);
    }
    for (const square of [focus === drop ? null : focus, drop]) {
      if (!square) continue;
      tileBorder ??= upload(tileBorderMesh());
      const [file, rank] = squareCoordinates(square);
      submit(tileBorder, square === drop ? colors.target : colors.focus, file - 3.5, heightAt(square) + 0.009, 3.5 - rank);
    }
    if (aim) {
      const distance = Math.hypot(aim.dx, aim.dz);
      if (distance >= 0.04) {
        aimArrow ??= upload(aimArrowMesh());
        const [file, rank] = squareCoordinates(aim.source);
        const length = Math.min(distance, 0.88);
        const dx = aim.dx / distance;
        const dz = aim.dz / distance;
        gl.uniformMatrix3fv(uniforms.modelRotation, false, [dx * length, 0, dz * length, 0, 1, 0, -dz, 0, dx]);
        submit(aimArrow, colors.cardAim, file - 3.5, heightAt(aim.source) + 0.012, 3.5 - rank);
        rotateModel(0);
      }
    }
    gl.uniform1f(uniforms.tileMarker, 0);
    gl.depthMask(true);
  }

  function surface(boardTiles: readonly Square[], layout: TerrainChanges, motion?: ElevationFrame): SurfaceBatch[] {
    if (!motion && cachedTerrain?.layout === layout && cachedTerrain.tiles === boardTiles) return cachedTerrain.batches;
    const shape = terrainMeshes(boardTiles, layout, motion?.heights);
    const batches: SurfaceBatch[] = [];
    function add(vertices: number[], light: Rgb, dark = light) {
      if (!vertices.length) return;
      const index = batches.length;
      const mesh = upload(vertices, terrainBuffers[index]);
      terrainBuffers[index] = mesh.buffer;
      batches.push({ mesh, light, dark });
    }
    add(shape.rim, colors.rim);
    add(shape.trim, colors.trim);
    add(shape.walls, colors.wall);
    for (const level of ['normal', 'raised', 'lowered'] as const) {
      const [light, dark] = tileColors[level];
      add(shape.tops[level].light, light, dark);
      add(shape.tops[level].dark, dark, light);
    }
    if (motion) {
      for (const { square, light, vertices } of shape.moving) {
        const from = tileColors[motion.start[square] ?? 'normal'];
        const to = tileColors[layout[square] ?? 'normal'];
        const parity = light ? 0 : 1;
        add(vertices, blendColor(from[parity], to[parity], motion.progress),
          blendColor(from[1 - parity], to[1 - parity], motion.progress));
      }
    }
    cachedTerrain = motion ? null : { tiles: boardTiles, layout, batches };
    return batches;
  }

  function draw(frame: BoardFrame, { spin = 0, motion, shatter, holyLight, travel, entrance, strikeTrails, knocked, beheading }: DrawOptions = {}) {
    if (!available || gl.isContextLost()) return;
    const { width, height, left, top } = canvas.getBoundingClientRect();
    if (width === 0 || height === 0) return;
    const density = Math.min(devicePixelRatio || 1, 1.8);
    const pixelWidth = Math.round(width * density);
    const pixelHeight = Math.round(height * density);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    gl.viewport(0, 0, pixelWidth, pixelHeight);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform1f(uniforms.emission, 0);
    gl.uniform1f(uniforms.coatedPawn, 0);
    gl.uniform1f(uniforms.bubble, 0);
    gl.uniform1f(uniforms.halo, 0);

    const flipped = frame.view === 'black';
    const angle = spin + cameraYaw + (flipped ? Math.PI : 0);
    const size = zoomWidth(width, height) * cameraZoom;
    if (size !== tileSize) {
      tileSize = size;
      canvas.parentElement?.style.setProperty('--tile-width', size + 'px');
    }
    const pitchCos = Math.cos(cameraPitch);
    const pitchSin = Math.sin(cameraPitch);
    gl.uniform2f(uniforms.tilt, pitchCos, pitchSin);
    matrix(uniforms.viewRotation, angle);
    rotateModel(0);
    gl.uniform2f(uniforms.clipScale, size * 2 / width, size * 2 / height);
    const coreTiles = frame.tiles.reduce((count, square) => count + (squareIndex(square) >= 0 ? 1 : 0), 0);
    const completeCore = coreTiles === 64;
    const expanded = frame.tiles.length > coreTiles;
    const settings = bubbleSettings;
    const bubbleHeight = settings?.rate && frame.pieces.some(piece => piece.topsyTurvy)
      ? 1.1 + settings.riseSpeed * settings.lifetime * 1.12 + 3 * settings.radius + 1.5 * settings.drift
      : 0;
    const depthRadius = expanded || bubbleHeight ? Math.max(...frame.tiles.map(square => {
      const [file, rank] = squareCoordinates(square);
      return Math.hypot(file - 3.5, rank - 3.5) + Math.max(2, bubbleHeight);
    })) : 0;
    gl.uniform1f(uniforms.depthScale, depthRadius ? Math.min(0.15, 0.95 / depthRadius) : 0.15);
    gl.depthMask(false);
    gl.uniform1f(uniforms.shadowKind, 2);
    submit(completeCore ? floorShadow : perimeterShadow, colors.shadow, 0, -0.40, 0, 0.38);
    if (expanded) {
      tileFloorShadow ??= upload(geometry.tileFloorShadow);
      gl.uniform1f(uniforms.shadowKind, 3);
      for (const square of frame.tiles) {
        if (squareIndex(square) >= 0) continue;
        const [file, rank] = squareCoordinates(square);
        submit(tileFloorShadow, colors.shadow, file - 3.5, -0.40, 3.5 - rank, 0.26);
      }
    }
    gl.depthMask(true);
    gl.uniform1f(uniforms.shadowKind, 0);
    const reversed = frame.orientation % 2 === 1;
    for (const batch of surface(frame.tiles, frame.terrain, motion)) submit(batch.mesh, reversed ? batch.dark : batch.light);

    const heightAt = (square: Square) => motion?.heights[square] ?? terrainHeight(frame.terrain[square]);
    const sinkingOpacity = motion ? 1 - motion.progress ** 2 : 1;
    if (motion?.removed.size && sinkingOpacity > 0) {
      if (!sinkingTile) {
        const vertices: number[] = [];
        box(vertices, [-0.5, -0.08, -0.5], [0.5, 0, 0.5]);
        sinkingTile = upload(vertices);
      }
      gl.depthMask(sinkingOpacity === 1);
      for (const square of motion.removed) {
        const [file, rank] = squareCoordinates(square);
        const parity = (file + 7 - rank + frame.orientation) % 2;
        const tint = tileColors[motion.start[square] ?? 'normal'][parity];
        submit(sinkingTile, tint, file - 3.5, heightAt(square), 3.5 - rank, sinkingOpacity);
      }
      gl.depthMask(true);
    }
    const entranceProgress = (square: Square) => entrance?.squares.has(square) ? entrance.progress : 1;
    const pieceOpacity = (square: Square) => motion?.removed.has(square) ? sinkingOpacity : entranceProgress(square);
    const entranceDepth = entrance ? pieces.get('king')!.height + 0.06 : 0;
    function positionAt(square: Square): PiecePosition {
      const moving = travel?.get(square);
      if (moving) return moving;
      const [file, rank] = squareCoordinates(square);
      const y = heightAt(square) - entranceDepth * (1 - entranceProgress(square));
      return { x: file - 3.5, y, z: 3.5 - rank };
    }
    submitTileHighlights(frame, heightAt);
    // Draw square indicators before shadows and pieces so they read as marks on the board.
    submitTileMarkers(frame, heightAt);
    const litKings: readonly DisplayPiece[] = holyLight?.intact ? holyLight.victims : [];
    const onBoard = [...frame.pieces, ...litKings].filter(piece => piece.square !== drag?.piece.square);
    // Invert the board yaw so the light direction stays fixed as the pieces turn.
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const shadowX = 0.11 * c + 0.13 * s;
    const shadowZ = -0.11 * s + 0.13 * c;
    rotateModel(-angle);
    gl.depthMask(false);
    gl.uniform1f(uniforms.shadowKind, 1);
    const layout = expanded || !completeCore ? new Set(frame.tiles) : null;
    gl.uniform4f(uniforms.shadowBounds, -4, -4, 4, 4);
    const shadowCasters = beheading ? [...onBoard, beheading.victim] : onBoard;
    for (const piece of shadowCasters) {
      const { x, z } = positionAt(piece.square);
      const ground = travel?.has(piece.square) ? squareAt(Math.floor(x + 4), 7 - Math.floor(z + 4)) : piece.square;
      if (layout) {
        if (!layout.has(ground)) continue;
        const [file, rank] = squareCoordinates(ground);
        const baseX = file - 3.5;
        const baseZ = 3.5 - rank;
        gl.uniform4f(uniforms.shadowBounds,
          baseX - (layout.has(squareAt(file - 1, rank)) ? 1 : 0.5),
          baseZ - (layout.has(squareAt(file, rank + 1)) ? 1 : 0.5),
          baseX + (layout.has(squareAt(file + 1, rank)) ? 1 : 0.5),
          baseZ + (layout.has(squareAt(file, rank - 1)) ? 1 : 0.5));
      }
      const fade = piece === beheading?.victim ? headPopTiming(beheading.elapsed).bodyOpacity : 1;
      const opacity = 0.53 * fade * entranceProgress(piece.square) * (piece.topsyTurvy ? 1 - coatTranslucency * 0.6 : 1);
      if (opacity <= 0) continue;
      submit(shadow, colors.shadow, x + shadowX, heightAt(ground) + 0.012, z + shadowZ, opacity);
    }
    gl.depthMask(true);
    gl.uniform1f(uniforms.shadowKind, 0);

    const translucent: { piece: DisplayPiece; x: number; y: number; z: number; depth: number; opacity: number }[] = [];
    for (const piece of onBoard) {
      const opacity = pieceOpacity(piece.square);
      if (opacity <= 0) continue;
      const { x, y, z, yaw } = positionAt(piece.square);
      if (opacity < 1 || (piece.topsyTurvy && coatTranslucency > 0)) {
        const depth = (x * s + z * c) * pitchSin + y * pitchCos;
        translucent.push({ piece, x, y, z, depth, opacity });
        continue;
      }
      rotateModel(yaw ?? pieceYaw(piece, frame.orientation));
      const glowing = litKings.includes(piece);
      if (glowing) gl.uniform1f(uniforms.emission, holyLight?.intensity ?? 0);
      submitPiece(piece, x, y, z);
      if (glowing) gl.uniform1f(uniforms.emission, 0);
    }
    if (holyLight && holyLight.intensity > 0 && haloMesh) {
      gl.depthMask(false);
      gl.uniform1f(uniforms.halo, 1);
      const opacity = (holyLight.intact ? 0.46 : 0.64) * holyLight.intensity;
      const squares = holyLight.victims.map(({ square }) => square);
      if (holyLight.blastCenter && !squares.includes(holyLight.blastCenter)) squares.push(holyLight.blastCenter);
      for (const square of squares) {
        const [file, rank] = squareCoordinates(square);
        const color: Rgb = holyLight.blastCenter ? [0.86, 0.59, 1] : colors.holyLight;
        submit(haloMesh, color, file - 3.5, heightAt(square) + 0.49, 3.5 - rank, opacity);
      }
      gl.uniform1f(uniforms.halo, 0);
      gl.depthMask(true);
    }
    if (shatter && shatter.opacity > 0) {
      gl.depthMask(shatter.opacity === 1);
      gl.uniform1f(uniforms.emission, (holyLight?.intensity ?? 0) * 0.72);
      for (const { finish, meshes, simulation } of shatter.bursts) {
        for (const [index, body] of simulation.bodies.entries()) {
          gl.uniformMatrix3fv(uniforms.modelRotation, false, fragmentRotation(body));
          submit(meshes[index], finish, body.x, body.y, body.z, shatter.opacity);
        }
      }
      gl.uniform1f(uniforms.emission, 0);
      gl.depthMask(true);
    }
    translucent.sort((a, b) => a.depth - b.depth);
    for (const { piece, x, y, z, opacity } of translucent) {
      rotateModel(pieceYaw(piece, frame.orientation));
      if (litKings.includes(piece)) gl.uniform1f(uniforms.emission, holyLight?.intensity ?? 0);
      if (opacity < 1) gl.uniform2f(uniforms.heightClip, 1, heightAt(piece.square));
      submitTranslucentPiece(piece, x, y, z, opacity);
      if (opacity < 1) gl.uniform2f(uniforms.heightClip, 0, 0);
      gl.uniform1f(uniforms.emission, 0);
    }
    const crownBob = motionPreference.matches ? 0 : 0.022 * Math.sin(performance.now() / 900);
    const seconds = performance.now() / 1000;
    rotateModel(0);
    for (const piece of onBoard) {
      submitCrown(piece, positionAt(piece.square), crownBob, motion?.removed.has(piece.square) ? sinkingOpacity : 1);
    }
    const standing = motion?.removed.size ? onBoard.filter(piece => !motion.removed.has(piece.square)) : onBoard;
    submitStars(standing, positionAt, angle, seconds);
    if (strikeTrails) for (const trail of strikeTrails) submitStrikeTrail(trail, angle);
    if (bubbleSettings?.rate) {
      const emitters = standing.filter(piece => piece.topsyTurvy).map(piece => ({ piece, ...positionAt(piece.square) }));
      submitBubbles(emitters, angle);
    }
    if (knocked && knocked.opacity > 0) {
      const { piece, body, center, opacity } = knocked;
      const rotation = fragmentRotation(body);
      gl.uniformMatrix3fv(uniforms.modelRotation, false, rotation);
      gl.depthMask(opacity === 1);
      submitPiece(piece, body.x - rotation[3] * center, body.y - rotation[4] * center, body.z - rotation[5] * center, opacity);
      gl.depthMask(true);
    }
    if (beheading) submitBeheading(beheading, positionAt(beheading.victim.square));
    if (drag) {
      const side = flipped ? -1 : 1;
      const model = drag.piece;
      let x = (drag.x - left - width / 2) / size * side;
      let y = 0.15;
      let z = ((drag.y - top - height * centerY) / size + 0.45 * elevation) / boardHeight * side;
      let yaw = pieceYaw(model, frame.orientation);
      if (drag.landing) {
        const rest = positionAt(drag.landing.square);
        const { progress } = drag.landing;
        x += (rest.x - x) * progress;
        y += (rest.y - y) * progress;
        z += (rest.z - z) * progress;
        if (drag.landing.yaw !== undefined) yaw = turnToward(yaw, drag.landing.yaw, progress);
      }
      rotateModel(yaw);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      if (model.topsyTurvy && coatTranslucency > 0) submitTranslucentPiece(model, x, y, z);
      else submitPiece(model, x, y, z);
      rotateModel(0);
      submitCrown(model, { x, y, z }, crownBob);
      submitStars([model], () => ({ x, y, z }), angle, seconds);
      if (model.topsyTurvy) submitBubbles([{ piece: model, x, y, z }], angle);
    }
  }

  function redraw() {
    if (current && !animationFrame) draw(current);
  }

  function syncAmbientAnimation() {
    const animated = current?.pieces.some(piece => piece.stars || wearsCrown(piece) || (bubbleSettings?.rate && piece.topsyTurvy));
    if (!available || motionPreference.matches || !animated) {
      if (ambientFrame) cancelAnimationFrame(ambientFrame);
      ambientFrame = 0;
      return;
    }
    if (!ambientFrame) {
      ambientFrame = requestAnimationFrame(() => {
        ambientFrame = 0;
        redraw();
        syncAmbientAnimation();
      });
    }
  }

  function motionChanged() {
    syncAmbientAnimation();
    redraw();
  }

  function cancelWheelZoom() {
    if (wheelFrame) cancelAnimationFrame(wheelFrame);
    wheelFrame = 0;
  }

  function cancelAnimation() {
    if (animationFrame) cancelAnimationFrame(animationFrame);
    animationFrame = 0;
  }

  function animate(duration: number, step: (progress: number) => void, done: () => void, curve = ease) {
    cancelAnimation();
    const start = performance.now();
    function tick(now: number) {
      const progress = Math.max(0, Math.min((now - start) / duration, 1));
      if (progress < 1) {
        step(curve(progress));
        animationFrame = requestAnimationFrame(tick);
      } else {
        animationFrame = 0;
        step(1);
        done();
      }
    }
    animationFrame = requestAnimationFrame(tick);
    step(0);
  }

  function pieceBursts(frame: BoardFrame, victims: readonly DisplayPiece[], blastCenter?: readonly [number, number]) {
    const colliders = frame.pieces.map(({ kind, square }) => {
      const [file, rank] = squareCoordinates(square);
      const { radius, height } = pieces.get(kind) ?? pieces.get('pawn')!;
      return { x: file - 3.5, y: terrainHeight(frame.terrain[square]), z: 3.5 - rank, radius, height };
    });
    const tiles = new Set(frame.tiles);
    const tileHeightAt = (x: number, z: number) => {
      const square = squareAt(Math.floor(x + 4), 7 - Math.floor(z + 4));
      return tiles.has(square) ? terrainHeight(frame.terrain[square]) : undefined;
    };
    return victims.map(piece => {
      const { square, kind } = piece;
      const model = Object.hasOwn(pieceGeometry, kind) ? kind : 'pawn';
      let fragment = fractures.get(model);
      if (!fragment) {
        const surface = model === 'bishop' ? pieceGeometry.bishopRecess : model === 'knight' ? eyeGeometry : [];
        const solid = surface.length ? [...pieceGeometry[model], ...surface] : pieceGeometry[model];
        const geometry = pieceFragments(solid);
        fragment = { geometry, meshes: geometry.map(({ vertices }) => upload(vertices)) };
        fractures.set(model, fragment);
      }
      const [file, rank] = squareCoordinates(square);
      const yaw = pieceYaw(piece, frame.orientation);
      return {
        finish: pieceColor(piece),
        meshes: fragment.meshes,
        simulation: simulateKingShatter(
          fragment.geometry, [file - 3.5, terrainHeight(frame.terrain[square]), 3.5 - rank], yaw, tileHeightAt, { colliders, blastCenter },
        ),
      };
    });
  }

  const resize = new ResizeObserver(redraw);
  resize.observe(canvas);
  motionPreference.addEventListener?.('change', motionChanged);
  canvas.addEventListener('webglcontextlost', () => {
    available = false;
    cancelAnimation();
    cancelWheelZoom();
    syncAmbientAnimation();
    motionPreference.removeEventListener?.('change', motionChanged);
    resize.disconnect();
    onUnavailable();
  });

  return {
    show(frame) {
      current = frame;
      redraw();
      syncAmbientAnimation();
    },
    hoverSquare(square) {
      if (hoveredSquare === square) return;
      hoveredSquare = square;
      redraw();
    },
    setCardAim(aim) {
      if (!aim && !cardAim) return;
      cardAim = aim;
      redraw();
    },
    focusSquare(square) {
      if (focusedSquare === square) return;
      focusedSquare = square;
      redraw();
    },
    setTopsyMaterial,
    movePieces(from, travel, done) {
      drag = null;
      const occupying = new Map(from.pieces.map(piece => [piece.square, piece]));
      const heightAt = (square: Square) => terrainHeight(from.terrain[square]);
      const paths = travel.map(({ path, leap, knight, legs: explicitLegs }) => {
        const legs = explicitLegs ?? unwrappedLegs(path, heightAt);
        const source = path[0];
        const startY = heightAt(source);
        const endY = heightAt(path[path.length - 1]);
        const piece = occupying.get(source);
        if (!knight || !piece) return { source, leap, legs, startY, endY };

        // The intermediate squares can contain pieces, raised tiles or void. The knight crosses them in one leap.
        const [file, rank] = squareCoordinates(source);
        const corner = knight.path[1];
        const [cornerFile, cornerRank] = squareCoordinates(corner);
        const checkSquares = knight.blockers ?? [squareAt((file + cornerFile) / 2, (rank + cornerRank) / 2), corner];
        const base = Math.min(startY, endY);
        const clearance = Math.max(0.42, ...checkSquares.map(square => {
          const blocker = occupying.get(square);
          const height = blocker ? (pieces.get(blocker.kind) ?? pieces.get('pawn')!).height : 0;
          return heightAt(square) + height - base + 0.08;
        }));
        return { source, leap, legs, startY, endY, turning: { route: knight, startYaw: pieceYaw(piece, from.orientation), clearance } };
      });
      const steps = Math.max(...paths.map(path => path.legs.length));
      const duration = paths.some(path => path.turning) ? knightMoveDuration : 310 + (steps - 1) * 170;
      animate(duration, progress => {
        const positions = new Map<Square, PiecePosition>();
        for (const { source, leap, legs, startY, endY, turning } of paths) {
          const motion = turning && knightMotion(progress, turning.startYaw, turning.route);
          const cursor = motion?.cursor ?? progress * legs.length;
          const index = Math.min(Math.floor(cursor), legs.length - 1);
          const t = motion ? cursor - index : ease(cursor - index);
          const point = sampleLeg(legs[index], t);
          const height = motion && turning
            ? startY + (endY - startY) * progress + turning.clearance * motion.lift
            : point.y + (leap ? 0.42 * 4 * t * (1 - t) : 0);
          positions.set(source, {
            x: point.file - 3.5,
            y: height,
            z: 3.5 - point.rank,
            yaw: motion?.yaw,
          });
        }
        draw(from, { travel: positions });
      }, done, progress => progress);
    },
    revealYellowKings(frame, squares, done) {
      drag = null;
      animate(yellowEntranceDuration, progress => draw(frame, { entrance: { squares, progress } }), done);
    },
    spillPawns(frame, spills, done) {
      drag = null;
      const destinations = new Set(spills.map(spill => spill.to));
      const paths = spills.map(({ from, to, delay }) => {
        const [file, rank] = squareCoordinates(from);
        const [endFile, endRank] = squareCoordinates(to);
        return {
          to, delay, file, rank, endFile, endRank,
          startHeight: terrainHeight(frame.terrain[from]), endHeight: terrainHeight(frame.terrain[to]),
        };
      });
      const duration = pawnSpillDuration + Math.max(...paths.map(path => path.delay));
      animate(duration, progress => {
        const elapsed = progress * duration;
        const travel = new Map<Square, PiecePosition>();
        for (const { to, delay, file, rank, endFile, endRank, startHeight, endHeight } of paths) {
          if (elapsed < delay) continue;
          const { distance, lift } = pawnSpillPose((elapsed - delay) / pawnSpillDuration);
          travel.set(to, {
            x: file + (endFile - file) * distance - 3.5,
            z: 3.5 - (rank + (endRank - rank) * distance),
            y: startHeight + (endHeight - startHeight) * distance + lift,
          });
        }
        const pieces = frame.pieces.filter(piece => !destinations.has(piece.square) || travel.has(piece.square));
        draw({ ...frame, pieces }, { travel });
      }, done, progress => progress);
    },
    strikeUltimatum(frame, { from, to, leg }, done) {
      drag = null;
      const queen = frame.pieces.find(piece => piece.square === from);
      const victim = frame.pieces.find(piece => piece.square === to);
      if (!queen || !victim) {
        done();
        return;
      }
      const heightAt = (square: Square) => terrainHeight(frame.terrain[square]);
      const strikeLeg = leg ?? unwrappedLegs([from, to], heightAt)[0];
      const [toFile, toRank] = squareCoordinates(to);
      const startHeight = heightAt(from);
      const targetHeight = heightAt(to);
      const distance = strikeLeg.length;
      function pointPosition(point: TravelPoint, progress: number, lift = 0): PiecePosition {
        const ground = heightAt(squareAt(Math.round(point.file), Math.round(point.rank)));
        const y = Math.max(ground, startHeight + (targetHeight - startHeight) * progress) + lift;
        return { x: point.file - 3.5, y, z: 3.5 - point.rank };
      }
      function position(progress: number, lift = 0): PiecePosition {
        return pointPosition(sampleLeg(strikeLeg, progress), progress, lift);
      }
      const afterImpact = { ...frame, pieces: frame.pieces.filter(piece => piece.square !== to) };
      const standing = afterImpact.pieces.filter(piece => piece.square !== from).map(piece => {
        const [file, rank] = squareCoordinates(piece.square);
        const { height, radius } = pieces.get(piece.kind) ?? pieces.get('pawn')!;
        return { square: piece.square, x: file - 3.5, y: heightAt(piece.square), z: 3.5 - rank, height, radius };
      });
      const tiles = new Set(frame.tiles);
      const { height, radius } = pieces.get(victim.kind) ?? pieces.get('pawn')!;
      const center = height / 2;
      const yaw = pieceYaw(victim, frame.orientation);
      const lastSeg = strikeLeg.segments[strikeLeg.segments.length - 1];
      const knockAngle = Math.atan2(lastSeg.from.rank - lastSeg.to.rank, lastSeg.to.file - lastSeg.from.file);
      const knockback = simulateCaptureKnockback(
        [toFile - 3.5, targetHeight + center, 3.5 - toRank],
        yaw, knockAngle, Math.max(radius, center * 0.86),
        (x, z) => {
          const square = squareAt(Math.floor(x + 4), 7 - Math.floor(z + 4));
          return tiles.has(square) ? heightAt(square) : undefined;
        },
        standing,
      );
      const finish = blendColor(pieceColor(queen), [0.98, 0.91, 0.78], 0.37);
      animate(ultimatumDuration, progress => {
        const motion = ultimatumMotion(progress * ultimatumDuration, distance);
        const head = position(motion.progress, motion.lift);
        const travel = new Map([[from, head]]);
        if (motion.impacted) {
          knockback.advanceTo(motion.impactSeconds);
          for (const [index, piece] of standing.entries()) {
            const [dx, dz] = knockback.nudge(index, motion.impactSeconds);
            if (dx || dz) travel.set(piece.square, { x: piece.x + dx, y: piece.y, z: piece.z + dz });
          }
        }
        const strikeTrails = sampleLegIntervals(strikeLeg, motion.trailStart, motion.progress).map(({ tail, head: tip }, index, all) => ({
          tail: pointPosition(tail, motion.trailStart),
          head: pointPosition(tip, motion.progress, index === all.length - 1 ? motion.lift : 0),
          finish,
          opacity: motion.trailOpacity,
        }));
        draw(motion.impacted ? afterImpact : frame, {
          travel,
          strikeTrails,
          knocked: motion.impacted ? { piece: victim, body: knockback.body, center, opacity: motion.victimOpacity } : undefined,
        });
      }, done, progress => progress);
    },
    spin(from, turns, done) {
      drag = null;
      animate(spinDuration, progress => draw(from, { spin: turns * quarterTurn * progress }), done);
    },
    popPieceHead(frame, victim, done) {
      drag = null;
      const model = Object.hasOwn(pieceGeometry, victim.kind) ? victim.kind : 'pawn';
      let split = headSplits.get(model);
      if (!split) {
        const { body, head, height } = splitPieceHead(model, pieceGeometry[model]);
        const modelHeight = pieces.get(model)!.height;
        const center = (height + modelHeight) / 2;
        let radius = 0;
        for (let index = 0; index < head.length; index += 6) {
          radius = Math.max(radius, Math.hypot(head[index], head[index + 1] - center, head[index + 2]));
        }
        split = { body: upload(body), head: upload(head), center, radius: radius * 0.86 };
        headSplits.set(model, split);
      }
      const meshes = split;
      const [file, rank] = squareCoordinates(victim.square);
      const tiles = new Set(frame.tiles);
      const colliders = frame.pieces.map(piece => {
        const [file, rank] = squareCoordinates(piece.square);
        const { height, radius } = pieces.get(piece.kind) ?? pieces.get('pawn')!;
        return { x: file - 3.5, y: terrainHeight(frame.terrain[piece.square]), z: 3.5 - rank, height, radius };
      });
      const simulation = simulateHeadRoll(
        [file - 3.5, terrainHeight(frame.terrain[victim.square]) + meshes.center, 3.5 - rank],
        pieceYaw(victim, frame.orientation), meshes.radius,
        (x, z) => {
          const square = squareAt(Math.floor(x + 4), 7 - Math.floor(z + 4));
          return tiles.has(square) ? terrainHeight(frame.terrain[square]) : undefined;
        },
        colliders,
      );
      animate(headPopDuration, progress => {
        const elapsed = progress * headPopDuration;
        simulation.advanceTo(headPopTiming(elapsed).seconds);
        draw(frame, { beheading: { victim, split: meshes, pose: simulation.body, elapsed } });
      }, done, progress => progress);
    },
    shatterKings(frame, victims, done) {
      drag = null;
      haloMesh ??= upload(geometry.holyHalo);
      const bursts = pieceBursts(frame, victims);

      const duration = holyLightDuration + fragmentHoldDuration + fragmentFadeDuration;
      animate(duration, progress => {
        const elapsed = progress * duration;
        if (elapsed < holyLightDuration) {
          const intensity = (elapsed / holyLightDuration) ** 1.25;
          draw(frame, { holyLight: { victims, intensity, intact: true } });
          return;
        }

        const time = elapsed - holyLightDuration;
        for (const { simulation } of bursts) simulation.advanceTo(time / 1000);
        const fade = Math.max(0, (time - fragmentHoldDuration) / fragmentFadeDuration);
        const opacity = 1 - ease(fade);
        const intensity = Math.max(0, 1 - time / 260) ** 2;
        draw(frame, {
          holyLight: { victims, intensity, intact: false },
          shatter: { bursts, opacity },
        });
      }, done, progress => progress);
    },
    blastPieces(frame, victims, center, done) {
      drag = null;
      haloMesh ??= upload(geometry.holyHalo);
      const [file, rank] = squareCoordinates(center);
      const bursts = pieceBursts(frame, victims, [file - 3.5, 3.5 - rank]);
      animate(paradoxBlastDuration, progress => {
        const seconds = progress * paradoxBlastDuration / 1000;
        for (const { simulation } of bursts) simulation.advanceTo(seconds);
        draw(frame, {
          holyLight: { victims, intensity: (1 - Math.min(1, progress * 5)) ** 2, intact: false, blastCenter: center },
          shatter: { bursts, opacity: 1 - ease(Math.max(0, (progress - 0.6) / 0.4)) },
        });
      }, done, progress => progress);
    },
    slide(from, to, done) {
      drag = null;
      const { removed, heightsAt } = planTileSlide(from, to);
      const pieces = removed.size ? [...to.pieces, ...from.pieces.filter(piece => removed.has(piece.square))] : to.pieces;
      const frame = { ...to, pieces };
      animate(slideDuration, progress => {
        draw(frame, { motion: { start: from.terrain, heights: heightsAt(progress), removed, progress } });
      }, done);
    },
    orbit(deltaX, deltaY) {
      const yaw = cameraYaw - deltaX * 0.009;
      cameraYaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
      cameraPitch = Math.max(0.38, Math.min(1.02, cameraPitch - deltaY * 0.007));
      redraw();
    },
    zoomByWheel(delta, smooth) {
      const min = Math.min(zoomTarget, minZoom);
      const target = Math.max(min, Math.min(maxZoom, zoomTarget * Math.exp(-delta / 1600)));
      if (target === zoomTarget) return;

      wheelInput++;
      zoomTarget = target;
      cancelWheelZoom();
      if (!smooth) {
        cameraZoom = target;
        redraw();
        return;
      }

      const previous = cameraZoom;
      const start = performance.now();
      function tick(now: number) {
        const progress = Math.min(1, Math.max(0, (now - start) / wheelZoomDuration));
        const eased = 1 - (1 - progress) ** 3;
        cameraZoom = progress === 1 ? target : previous + (target - previous) * eased;
        wheelFrame = progress < 1 ? requestAnimationFrame(tick) : 0;
        redraw();
      }
      wheelFrame = requestAnimationFrame(tick);
    },
    fitAddedTiles(from, tiles, smooth, done) {
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return false;
      const scale = zoomWidth(width, height);
      const size = scale * zoomTarget;
      const fitted = fitTileSize(tiles, width, height, from.view === 'black' ? Math.PI : 0, restingPitch, size, centerY);
      if (fitted >= size) return false;

      cancelWheelZoom();
      const start = cameraZoom;
      const target = Math.min(start, fitted / scale);
      zoomTarget = start;
      if (!smooth || target === start) {
        cameraZoom = zoomTarget = target;
        return false;
      }

      const input = wheelInput;
      animate(boardFitDuration, progress => {
        if (input === wheelInput) {
          cameraZoom = zoomTarget = progress === 1 ? target : start + (target - start) * progress;
        }
        draw(from);
      }, done);
      return true;
    },
    returnCamera(done) {
      const startYaw = cameraYaw;
      const startPitch = cameraPitch;
      if (!startYaw && startPitch === restingPitch) {
        done();
        return;
      }
      animate(cameraReturnDuration, progress => {
        cameraYaw = startYaw * (1 - progress);
        cameraPitch = restingPitch + (startPitch - restingPitch) * (1 - progress);
        if (current) draw(current);
      }, done);
    },
    resetCamera() {
      cameraYaw = 0;
      cameraPitch = restingPitch;
      redraw();
    },
    cancelAnimation,
    drag(source, clientX, clientY, target) {
      const piece = current?.pieces.find(item => item.square === source);
      if (!piece) return;
      drag = { piece, x: clientX, y: clientY, target };
      redraw();
    },
    settleDrag(clientX, clientY, target, progress, yaw) {
      if (!drag) return;
      drag = { piece: drag.piece, x: clientX, y: clientY, target: null, landing: { square: target, progress, yaw } };
      redraw();
    },
    endDrag() {
      drag = null;
      redraw();
    },
  };
}
