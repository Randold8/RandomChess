import { squareAt, squareCoordinates, squareIndex } from '../src/engine.ts';
import type { Color, PieceView, Square, Terrain, TerrainChanges } from '../src/engine.ts';
import { boardMeshes, bubbleSphere, kingFragments, pieceMeshes, terrainHeight, terrainMeshes, tileBorderMesh, tilePlusMesh, tileTargetMeshes, tileTopMesh } from './board-meshes.ts';
import type { TileHeights } from './board-meshes.ts';
import { fragmentRotation, simulateKingShatter } from './king-shatter.ts';
import { pawnBubbleSamples } from './pawn-bubbles.ts';
import type { PawnBubbleSettings } from './pawn-bubbles.ts';
import { basePieceColors, coatedColor, gameTopsyMaterial, pigmentColor } from './topsy-material.ts';
import type { Rgb, TopsyMaterial } from './topsy-material.ts';

export type DisplayPiece = PieceView & Readonly<{ square: Square; topsyTurvy?: boolean }>;
export type PieceTravel = Readonly<{ path: readonly Square[]; leap: boolean }>;
export type TileTarget = Readonly<{ square: Square } & (
  { kind: 'preview' } | { kind: 'move' | 'card'; occupied: boolean }
)>;
export type TileHighlight = Readonly<{ selected: boolean; last: boolean; inCheck: boolean }>;
export type BoardFrame = Readonly<{
  pieces: readonly DisplayPiece[];
  targets?: readonly TileTarget[];
  highlights?: ReadonlyMap<Square, TileHighlight>;
  tiles: readonly Square[];
  terrain: TerrainChanges;
  orientation: number;
  view: Color;
}>;
type BubbleEmitter = { piece: DisplayPiece; x: number; y: number; z: number };
type DragModel = { piece: DisplayPiece; x: number; y: number; target: Square | null };
type Mesh = { buffer: WebGLBuffer; vertices: number };
type ElevationFrame = { start: TerrainChanges; heights: TileHeights; progress: number };
type ShatterFrame = {
  bursts: readonly { color: Color; simulation: ReturnType<typeof simulateKingShatter> }[];
  meshes: readonly Mesh[];
  opacity: number;
};
type HolyLight = { victims: readonly DisplayPiece[]; intensity: number; intact: boolean };
type PiecePosition = { x: number; y: number; z: number };
type DrawOptions = {
  spin?: number; motion?: ElevationFrame; shatter?: ShatterFrame; holyLight?: HolyLight;
  travel?: ReadonlyMap<Square, PiecePosition>;
};

const defaultZoom = 0.08;
const minZoom = 0.008;
const maxZoom = 0.18;
const wheelZoomDuration = 220;
const boardFitDuration = 300;
const boardHeight = 0.84;
const boardCenter = 0.49;
const elevation = Math.sqrt(1 - boardHeight * boardHeight);
const quarterTurn = Math.PI / 2;
const spinDuration = 1250;
const slideDuration = 520;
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
  shadow: [0.055, 0.088, 0.064],
  raisedLight: [0.86, 0.76, 0.53],
  raisedDark: [0.59, 0.61, 0.38],
  loweredLight: [0.73, 0.82, 0.77],
  loweredDark: [0.37, 0.51, 0.47],
  wall: [0.34, 0.39, 0.29],
  whiteRecess: [0.31, 0.22, 0.13],
  blackRecess: [0.035, 0.050, 0.042],
  holyLight: [1, 0.78, 0.35],
  target: [0.14, 0.26, 0.19],
  cardTarget: [0.14, 0.40, 0.27],
  cardTargetFill: [1.00, 0.96, 0.83],
  preview: [0.49, 0.61, 0.46],
  focus: [0.086, 0.306, 0.522],
  selection: [0.95, 0.76, 0.32],
  check: [0.78, 0.19, 0.17],
} satisfies Record<string, Rgb>;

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

export function fitTileSize(
  tiles: readonly Square[], width: number, height: number, yaw: number, pitch: number,
  maximum = width * defaultZoom,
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
    if (top > 0) size = Math.min(size, height * (boardCenter - 0.04) / top);
    if (bottom > 0) size = Math.min(size, height * (0.96 - boardCenter) / bottom);
  }
  return size;
}

export function tileScreenShift(level: Terrain): number {
  return -terrainHeight(level) * elevation / boardHeight * 100;
}

const vertexSource = `
attribute vec3 position;
attribute vec3 normal;
uniform mediump mat2 viewRotation;
uniform mat3 modelRotation;
uniform vec3 offset;
uniform vec2 clipScale;
uniform mediump vec2 tilt;
uniform float centerY;
uniform float depthScale;
uniform mediump float halo;
varying mediump vec3 surfaceNormal;
varying mediump vec2 shadowPosition;
varying mediump vec2 boardPosition;
void main() {
  shadowPosition = position.xz;
  vec3 world = halo > 0.5 ? offset : modelRotation * position + offset;
  vec2 billboard = halo > 0.5 ? position.xz : vec2(0.0);
  boardPosition = world.xz;
  vec2 plane = viewRotation * boardPosition;
  float height = world.y;
  float projectedY = height * tilt.y - plane.y * tilt.x;
  float depth = plane.y * tilt.y + height * tilt.x;
  vec2 projected = (vec2(plane.x, projectedY) + billboard) * clipScale;
  gl_Position = vec4(projected.x, projected.y + centerY, -depth * depthScale, 1.0);
  vec3 turnedNormal = modelRotation * normal;
  vec2 normalPlane = viewRotation * turnedNormal.xz;
  surfaceNormal = vec3(normalPlane.x, turnedNormal.y, normalPlane.y);
}
`;

const fragmentSource = `
precision mediump float;
uniform vec4 color;
uniform float shadowKind;
uniform float tileMarker;
uniform mediump float halo;
uniform float emission;
uniform float coatedPawn;
uniform float coatGloss;
uniform float coatRoughness;
uniform float coatMetallic;
uniform float coatTranslucency;
uniform float bubble;
uniform vec4 bubbleLook;
uniform mediump vec2 tilt;
uniform mediump mat2 viewRotation;
varying mediump vec3 surfaceNormal;
varying mediump vec2 shadowPosition;
varying mediump vec2 boardPosition;
uniform vec4 shadowBounds;
void main() {
  if (tileMarker > 0.5) {
    gl_FragColor = color;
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
  focusSquare(square: Square | null): void;
  setTopsyMaterial(material: TopsyMaterial): void;
  movePieces(from: BoardFrame, travel: readonly PieceTravel[], done: () => void): void;
  spin(from: BoardFrame, clockwiseQuarterTurns: number, done: () => void): void;
  shatterKings(frame: BoardFrame, victims: readonly DisplayPiece[], done: () => void): void;
  slide(to: BoardFrame, start: TerrainChanges, done: () => void): void;
  orbit(deltaX: number, deltaY: number): void;
  zoomByWheel(delta: number, smooth: boolean): void;
  fitAddedTiles(from: BoardFrame, tiles: readonly Square[], smooth: boolean, done: () => void): boolean;
  returnCamera(done: () => void): void;
  resetCamera(): void;
  cancelAnimation(): void;
  drag(source: Square, clientX: number, clientY: number, target: Square | null): void;
  endDrag(): void;
}

export function createBoardScene(canvas: HTMLCanvasElement, onUnavailable: () => void, initialZoom = defaultZoom): BoardScene | null {
  try {
    const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: false });
    return gl ? makeScene(canvas, gl, onUnavailable, initialZoom) : null;
  } catch (error) {
    console.warn('3D board unavailable', error);
    return null;
  }
}

function makeScene(canvas: HTMLCanvasElement, gl: WebGLRenderingContext, onUnavailable: () => void, initialZoom: number): BoardScene {
  const program = makeProgram(gl);
  const position = gl.getAttribLocation(program, 'position');
  const normal = gl.getAttribLocation(program, 'normal');
  const uniforms = {
    viewRotation: gl.getUniformLocation(program, 'viewRotation'),
    modelRotation: gl.getUniformLocation(program, 'modelRotation'),
    clipScale: gl.getUniformLocation(program, 'clipScale'),
    centerY: gl.getUniformLocation(program, 'centerY'),
    depthScale: gl.getUniformLocation(program, 'depthScale'),
    tilt: gl.getUniformLocation(program, 'tilt'),
    offset: gl.getUniformLocation(program, 'offset'),
    color: gl.getUniformLocation(program, 'color'),
    shadowKind: gl.getUniformLocation(program, 'shadowKind'),
    tileMarker: gl.getUniformLocation(program, 'tileMarker'),
    emission: gl.getUniformLocation(program, 'emission'),
    coatedPawn: gl.getUniformLocation(program, 'coatedPawn'),
    coatGloss: gl.getUniformLocation(program, 'coatGloss'),
    coatRoughness: gl.getUniformLocation(program, 'coatRoughness'),
    coatMetallic: gl.getUniformLocation(program, 'coatMetallic'),
    coatTranslucency: gl.getUniformLocation(program, 'coatTranslucency'),
    bubble: gl.getUniformLocation(program, 'bubble'),
    bubbleLook: gl.getUniformLocation(program, 'bubbleLook'),
    halo: gl.getUniformLocation(program, 'halo'),
    shadowBounds: gl.getUniformLocation(program, 'shadowBounds'),
  };
  function upload(values: number[], reuse?: WebGLBuffer): Mesh {
    const buffer = reuse ?? gl.createBuffer();
    if (!buffer) throw new Error('Unable to create board geometry');
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(values), reuse ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    return { buffer, vertices: values.length / 6 };
  }
  const geometry = boardMeshes();
  const tiles = { rim: upload(geometry.rim), trim: upload(geometry.trim), light: upload(geometry.light), dark: upload(geometry.dark) };
  const shadow = upload(geometry.shadow);
  const floorShadow = upload(geometry.floorShadow);
  let tileFloorShadow: Mesh | undefined;
  let highlightTop: Mesh | undefined;
  let targetMeshes: { dot: Mesh; ring: Mesh; fill: Mesh } | undefined;
  let previewMeshes: { border: Mesh; plus: Mesh } | undefined;
  let tileBorder: Mesh | undefined;
  let haloMesh: Mesh | undefined;
  let bubbleMesh: Mesh | undefined;
  let fragments: { geometry: ReturnType<typeof kingFragments>; meshes: Mesh[] } | undefined;
  const pieces = new Map(Object.entries(pieceMeshes()).map(([kind, vertices]) => {
    let height = 0;
    let radiusSquared = 0;
    for (let index = 0; index < vertices.length; index += 6) {
      height = Math.max(height, vertices[index + 1]);
      radiusSquared = Math.max(radiusSquared, vertices[index] ** 2 + vertices[index + 2] ** 2);
    }
    return [kind, { mesh: upload(vertices), height, radius: Math.sqrt(radiusSquared) * 0.9 }];
  }));


  canvas.parentElement?.style.setProperty('--board-center', boardCenter * 100 + '%');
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
  let bubbleFrame = 0;
  const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
  let wheelFrame = 0;
  let wheelInput = 0;
  let cameraYaw = 0;
  let cameraPitch = restingPitch;
  let current: BoardFrame | null = null;
  let hoveredSquare: Square | null = null;
  let focusedSquare: Square | null = null;
  let drag: DragModel | null = null;
  let animationFrame = 0;
  let available = true;
  let lastBuffer: WebGLBuffer | null = null;

  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.enableVertexAttribArray(position);
  gl.enableVertexAttribArray(normal);
  gl.clearColor(0, 0, 0, 0);
  gl.uniform1f(uniforms.centerY, 1 - 2 * boardCenter);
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
    syncBubbleAnimation();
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

  function submitPiece(piece: DisplayPiece, x: number, y: number, z: number) {
    const finish = piece.topsyTurvy ? coatedColors[piece.color] : colors[piece.color];
    if (piece.topsyTurvy) gl.uniform1f(uniforms.coatedPawn, 1);
    submit((pieces.get(piece.kind) ?? pieces.get('pawn')!).mesh, finish, x, y, z);
    if (piece.topsyTurvy) gl.uniform1f(uniforms.coatedPawn, 0);
    if (piece.kind === 'bishop') {
      const recess = piece.color === 'white' ? colors.whiteRecess : colors.blackRecess;
      submit(pieces.get('bishopRecess')!.mesh, recess, x, y, z);
    }
  }

  function submitTranslucentPawn(piece: DisplayPiece, x: number, y: number, z: number) {
    // Blend just the visible surface so the pawn's overlapping mesh sections do not stack opacity.
    gl.colorMask(false, false, false, false);
    submitPiece(piece, x, y, z);
    gl.colorMask(true, true, true, true);
    gl.depthMask(false);
    gl.depthFunc(gl.EQUAL);
    submitPiece(piece, x, y, z);
    gl.depthFunc(gl.LESS);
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
    if (!highlights) return;
    const hovered = hoveredSquare && frame.tiles.includes(hoveredSquare) ? hoveredSquare : null;
    if (!highlights.size && !hovered) return;

    highlightTop ??= upload(tileTopMesh());
    const squares = new Set(highlights.keys());
    if (hovered) squares.add(hovered);
    gl.depthMask(false);
    for (const square of squares) {
      const [file, rank] = squareCoordinates(square);
      const level = frame.terrain[square] ?? 'normal';
      const light = (file + 7 - rank + frame.orientation) % 2 === 0;
      const highlight = highlights.get(square);
      let color = tileColors[level][light ? 0 : 1];
      if (highlight?.inCheck) color = blendColor(color, colors.check, 0.44);
      if (highlight?.selected) color = blendColor(color, colors.selection, 0.63);
      else if (square === hovered) color = blendColor(color, colors.selection, 0.26);
      else if (highlight?.last) color = blendColor(color, colors.selection, 0.34);
      submit(highlightTop, color, file - 3.5, heightAt(square) + 0.003, 3.5 - rank);
    }
    gl.depthMask(true);
  }

  function submitTileMarkers(frame: BoardFrame, heightAt: (square: Square) => number) {
    const targets = frame.targets ?? [];
    const focus = frame.highlights && focusedSquare &&
      (frame.tiles.includes(focusedSquare) || targets.some(target => target.square === focusedSquare)) ? focusedSquare : null;
    const drop = drag?.target;
    if (!targets.length && !focus && !drop) return;

    gl.depthMask(false);
    gl.uniform1f(uniforms.tileMarker, 1);
    for (const target of targets) {
      const { square } = target;
      const [file, rank] = squareCoordinates(square);
      const x = file - 3.5;
      const y = heightAt(square) + 0.006;
      const z = 3.5 - rank;
      if (target.kind === 'preview') {
        highlightTop ??= upload(tileTopMesh());
        previewMeshes ??= { border: upload(tileBorderMesh(true)), plus: upload(tilePlusMesh()) };
        submit(highlightTop, colors.preview, x, y, z, square === hoveredSquare ? 0.76 : 0.43);
        submit(previewMeshes.border, colors.target, x, y, z, 0.66);
        submit(previewMeshes.plus, colors.target, x, y, z, 0.85);
        continue;
      }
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

  function draw(frame: BoardFrame, { spin = 0, motion, shatter, holyLight, travel }: DrawOptions = {}) {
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
    const size = width * cameraZoom;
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
    const expanded = frame.tiles.length > 64;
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
    submit(floorShadow, colors.shadow, 0, -0.40, 0, 0.38);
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
    if (expanded || motion || Object.keys(frame.terrain).length) {
      for (const batch of surface(frame.tiles, frame.terrain, motion)) submit(batch.mesh, reversed ? batch.dark : batch.light);
    } else {
      submit(tiles.rim, colors.rim);
      submit(tiles.trim, colors.trim);
      submit(tiles.light, reversed ? colors.dark : colors.light);
      submit(tiles.dark, reversed ? colors.light : colors.dark);
    }

    const heightAt = (square: Square) => motion?.heights[square] ?? terrainHeight(frame.terrain[square]);
    function positionAt(square: Square): PiecePosition {
      const moving = travel?.get(square);
      if (moving) return moving;
      const [file, rank] = squareCoordinates(square);
      return { x: file - 3.5, y: heightAt(square), z: 3.5 - rank };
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
    const layout = expanded ? new Set(frame.tiles) : null;
    gl.uniform4f(uniforms.shadowBounds, -4, -4, 4, 4);
    for (const piece of onBoard) {
      const { x, z } = positionAt(piece.square);
      const ground = travel?.has(piece.square) ? squareAt(Math.floor(x + 4), 7 - Math.floor(z + 4)) : piece.square;
      if (layout) {
        const [file, rank] = squareCoordinates(ground);
        const baseX = file - 3.5;
        const baseZ = 3.5 - rank;
        gl.uniform4f(uniforms.shadowBounds,
          baseX - (layout.has(squareAt(file - 1, rank)) ? 1 : 0.5),
          baseZ - (layout.has(squareAt(file, rank + 1)) ? 1 : 0.5),
          baseX + (layout.has(squareAt(file + 1, rank)) ? 1 : 0.5),
          baseZ + (layout.has(squareAt(file, rank - 1)) ? 1 : 0.5));
      }
      const opacity = 0.53 * (piece.topsyTurvy ? 1 - coatTranslucency * 0.6 : 1);
      submit(shadow, colors.shadow, x + shadowX, heightAt(ground) + 0.012, z + shadowZ, opacity);
    }
    gl.depthMask(true);
    gl.uniform1f(uniforms.shadowKind, 0);

    const translucent: { piece: DisplayPiece; x: number; y: number; z: number; depth: number }[] = [];
    for (const piece of onBoard) {
      const { x, y, z } = positionAt(piece.square);
      if (piece.topsyTurvy && coatTranslucency > 0) {
        const depth = (x * s + z * c) * pitchSin + y * pitchCos;
        translucent.push({ piece, x, y, z, depth });
        continue;
      }
      rotateModel(frame.orientation * quarterTurn + (piece.color === 'black' ? Math.PI : 0));
      const glowing = litKings.includes(piece);
      if (glowing) gl.uniform1f(uniforms.emission, holyLight?.intensity ?? 0);
      submitPiece(piece, x, y, z);
      if (glowing) gl.uniform1f(uniforms.emission, 0);
    }
    if (holyLight && holyLight.intensity > 0 && haloMesh) {
      gl.depthMask(false);
      gl.uniform1f(uniforms.halo, 1);
      const opacity = (holyLight.intact ? 0.46 : 0.64) * holyLight.intensity;
      for (const { square } of holyLight.victims) {
        const [file, rank] = squareCoordinates(square);
        submit(haloMesh, colors.holyLight, file - 3.5, heightAt(square) + 0.49, 3.5 - rank, opacity);
      }
      gl.uniform1f(uniforms.halo, 0);
      gl.depthMask(true);
    }
    if (shatter && shatter.opacity > 0) {
      gl.depthMask(shatter.opacity === 1);
      gl.uniform1f(uniforms.emission, (holyLight?.intensity ?? 0) * 0.72);
      for (const { color, simulation } of shatter.bursts) {
        for (const [index, body] of simulation.bodies.entries()) {
          gl.uniformMatrix3fv(uniforms.modelRotation, false, fragmentRotation(body));
          submit(shatter.meshes[index], colors[color], body.x, body.y, body.z, shatter.opacity);
        }
      }
      gl.uniform1f(uniforms.emission, 0);
      gl.depthMask(true);
    }
    translucent.sort((a, b) => a.depth - b.depth);
    for (const { piece, x, y, z } of translucent) {
      rotateModel(frame.orientation * quarterTurn + (piece.color === 'black' ? Math.PI : 0));
      submitTranslucentPawn(piece, x, y, z);
    }
    if (bubbleSettings?.rate) {
      const emitters = onBoard.filter(piece => piece.topsyTurvy).map(piece => ({ piece, ...positionAt(piece.square) }));
      submitBubbles(emitters, angle);
    }
    if (drag) {
      const side = flipped ? -1 : 1;
      const model = drag.piece;
      const x = (drag.x - left - width / 2) / size * side;
      const z = ((drag.y - top - height * boardCenter) / size + 0.45 * elevation) / boardHeight * side;
      rotateModel(frame.orientation * quarterTurn + (model.color === 'black' ? Math.PI : 0));
      gl.clear(gl.DEPTH_BUFFER_BIT);
      if (model.topsyTurvy && coatTranslucency > 0) submitTranslucentPawn(model, x, 0.15, z);
      else submitPiece(model, x, 0.15, z);
      if (model.topsyTurvy) submitBubbles([{ piece: model, x, y: 0.15, z }], angle);
    }
  }

  function redraw() {
    if (current && !animationFrame) draw(current);
  }

  function syncBubbleAnimation() {
    if (!available || motionPreference.matches || !bubbleSettings?.rate || !current?.pieces.some(piece => piece.topsyTurvy)) {
      if (bubbleFrame) cancelAnimationFrame(bubbleFrame);
      bubbleFrame = 0;
      return;
    }
    if (!bubbleFrame) {
      bubbleFrame = requestAnimationFrame(() => {
        bubbleFrame = 0;
        redraw();
        syncBubbleAnimation();
      });
    }
  }

  function motionChanged() {
    syncBubbleAnimation();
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

  const resize = new ResizeObserver(redraw);
  resize.observe(canvas);
  motionPreference.addEventListener?.('change', motionChanged);
  canvas.addEventListener('webglcontextlost', () => {
    available = false;
    cancelAnimation();
    cancelWheelZoom();
    syncBubbleAnimation();
    motionPreference.removeEventListener?.('change', motionChanged);
    resize.disconnect();
    onUnavailable();
  });

  return {
    show(frame) {
      current = frame;
      redraw();
      syncBubbleAnimation();
    },
    hoverSquare(square) {
      if (hoveredSquare === square) return;
      hoveredSquare = square;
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
      const paths = travel.map(({ path, leap }) => ({
        source: path[0],
        leap,
        points: path.map(square => {
          const [file, rank] = squareCoordinates(square);
          return { x: file - 3.5, y: terrainHeight(from.terrain[square]), z: 3.5 - rank };
        }),
      }));
      const steps = Math.max(...paths.map(path => path.points.length - 1));
      animate(310 + (steps - 1) * 170, progress => {
        const positions = new Map<Square, PiecePosition>();
        for (const { source, leap, points } of paths) {
          const cursor = progress * (points.length - 1);
          const index = Math.min(Math.floor(cursor), points.length - 2);
          const t = ease(cursor - index);
          const a = points[index];
          const b = points[index + 1];
          positions.set(source, {
            x: a.x + (b.x - a.x) * t,
            y: a.y + (b.y - a.y) * t + (leap ? 0.42 * 4 * t * (1 - t) : 0),
            z: a.z + (b.z - a.z) * t,
          });
        }
        draw(from, { travel: positions });
      }, done, progress => progress);
    },
    spin(from, turns, done) {
      drag = null;
      animate(spinDuration, progress => draw(from, { spin: turns * quarterTurn * progress }), done);
    },
    shatterKings(frame, victims, done) {
      drag = null;
      if (!fragments) {
        const geometry = kingFragments();
        fragments = { geometry, meshes: geometry.map(({ vertices }) => upload(vertices)) };
      }
      const { geometry: shardGeometry, meshes } = fragments;
      haloMesh ??= upload(geometry.holyHalo);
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
      const bursts = victims.map(({ square, color }) => {
        const [file, rank] = squareCoordinates(square);
        const yaw = frame.orientation * quarterTurn + (color === 'black' ? Math.PI : 0);
        return {
          color,
          simulation: simulateKingShatter(
            shardGeometry, [file - 3.5, terrainHeight(frame.terrain[square]), 3.5 - rank], yaw, tileHeightAt, { colliders },
          ),
        };
      });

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
          shatter: { bursts, meshes, opacity },
        });
      }, done, progress => progress);
    },
    slide(to, start, done) {
      drag = null;
      const squares = new Set([...Object.keys(start), ...Object.keys(to.terrain)] as Square[]);
      const changed = [...squares].filter(square => start[square] !== to.terrain[square]);
      animate(slideDuration, progress => {
        const heights: Partial<Record<Square, number>> = {};
        for (const square of changed) {
          const from = terrainHeight(start[square]);
          heights[square] = from + (terrainHeight(to.terrain[square]) - from) * progress;
        }
        draw(to, { motion: { start, heights, progress } });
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
      const size = width * zoomTarget;
      const fitted = fitTileSize(tiles, width, height, from.view === 'black' ? Math.PI : 0, restingPitch, size);
      if (fitted >= size) return false;

      cancelWheelZoom();
      const start = cameraZoom;
      const target = Math.min(start, fitted / width);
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
    endDrag() {
      drag = null;
      redraw();
    },
  };
}
