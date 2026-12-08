import { createGame } from '../src/engine.ts';
import publishedModels from '../src/models/chess-models.ts';
import { connectCameraDrag } from './board-drag.ts';
import { knightEyeMesh, pieceMeshes } from './board-meshes.ts';
import type { Vec3 } from './board-meshes.ts';
import { createBoardScene, knightIrisColor } from './board-scene.ts';
import type { BoardFrame } from './board-scene.ts';

const keys = ['overall', 'width', 'height', 'depth'] as const;
type ScaleSettings = Record<typeof keys[number], number>;
const unit: ScaleSettings = { overall: 1, width: 1, height: 1, depth: 1 };
const standard = new Set(['pawn', 'rook', 'knight', 'bishop', 'queen', 'king']);

const model = document.querySelector<HTMLSelectElement>('#model')!;
const stage = document.querySelector<HTMLElement>('#model-stage')!;
const canvas = document.querySelector<HTMLCanvasElement>('#model-canvas')!;
const measurements = document.querySelector('#model-measurements')!;
const status = document.querySelector('#model-status')!;
const scope = document.querySelector('#scale-scope')!;
const reset = document.querySelector<HTMLButtonElement>('#reset-scale')!;
const json = document.querySelector<HTMLTextAreaElement>('#scale-json')!;
const copyStatus = document.querySelector('#copy-scale-status')!;
const fields = keys.map(key => ({
  key,
  input: document.querySelector<HTMLInputElement>('#scale-' + key)!,
  output: document.querySelector<HTMLOutputElement>('#scale-' + key + '-value')!,
}));
const { board } = createGame();
const { bishopRecess, ...meshes } = pieceMeshes();
const irisSeed = Math.random().toString(36);
const previewKnightIrises = {
  white: knightIrisColor(irisSeed, board.at('b1')!.id),
  black: knightIrisColor(irisSeed, board.at('b8')!.id),
};
const opening: BoardFrame = {
  pieces: Array.from(board.entries(), ([square, piece]) => ({
    kind: piece.kind, color: piece.color, isKing: piece.isKing, square,
    irisColor: piece.kind === 'knight' ? knightIrisColor(irisSeed, piece.id) : undefined,
  })),
  tiles: board.tiles, terrain: board.terrain, orientation: 0, view: 'white',
};
let allPieces = unit;
const overrides = new Map<string, ScaleSettings>();
const dimensions = new Map<string, Vec3>();

function validSettings(value: unknown): value is ScaleSettings {
  if (!value || typeof value !== 'object') return false;
  const settings = value as ScaleSettings;
  return fields.every(({ key, input }) =>
    Number.isFinite(settings[key]) && settings[key] >= Number(input.min) && settings[key] <= Number(input.max));
}

function sharedSettings(kind: string): ScaleSettings {
  return standard.has(kind) ? allPieces : unit;
}

function settingsFor(kind: string): ScaleSettings {
  return overrides.get(kind) ?? sharedSettings(kind);
}

function previewPieceScale(kind: string): Vec3 {
  const { overall, width, height, depth } = settingsFor(kind);
  return [overall * width, overall * height, overall * depth];
}

function modelDimensions(kind: string): Vec3 {
  const cached = dimensions.get(kind);
  if (cached) return cached;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const detail = kind === 'bishop' ? bishopRecess : kind === 'knight' ? knightEyeMesh() : [];
  for (const geometry of [meshes[kind], detail]) {
    for (let index = 0; index < geometry.length; index += 6) {
      for (let axis = 0; axis < 3; axis++) {
        min[axis] = Math.min(min[axis], geometry[index + axis]);
        max[axis] = Math.max(max[axis], geometry[index + axis]);
      }
    }
  }
  const size: Vec3 = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  dimensions.set(kind, size);
  return size;
}

// Preview multipliers are relative to the dimensions from the current export.
const baseline = [...standard].flatMap(kind => modelDimensions(kind)).map(size => size.toFixed(6)).join(',');
const storageKey = 'random-chess:model-scale-preview:' + baseline;
try {
  const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
  if (saved && validSettings(saved.allPieces)) {
    allPieces = saved.allPieces;
    for (const [kind, settings] of Object.entries(saved.pieces ?? {})) {
      if (Object.hasOwn(meshes, kind) && validSettings(settings)) overrides.set(kind, settings);
    }
  }
} catch {
  // The preview remains usable when browser storage is unavailable.
}

function showUnavailable() {
  stage.hidden = true;
  status.textContent = 'This preview requires WebGL. Use the Blender render command to inspect the model offline.';
}
const scene = createBoardScene(canvas, showUnavailable, { fillViewport: true, previewPieceScale });
if (!scene) showUnavailable();
connectCameraDrag(stage, {
  enabled: () => Boolean(scene),
  begin() {
    if (!scene) return false;
    scene.cancelAnimation();
    return true;
  },
  move: (dx, dy) => scene?.orbit(dx, dy),
  end() {},
});
stage.addEventListener('wheel', event => {
  if (!scene || event.ctrlKey || !event.deltaY) return;
  event.preventDefault();
  const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.clientHeight : 1;
  scene.zoomByWheel(event.deltaY * units, !matchMedia('(prefers-reduced-motion: reduce)').matches);
}, { passive: false });

for (const name of Object.keys(meshes)) {
  const option = document.createElement('option');
  option.value = name;
  option.textContent = name === 'crownedJumper' ? 'Crowned jumper' : name[0].toUpperCase() + name.slice(1);
  model.append(option);
}
const requested = new URLSearchParams(location.search).get('model');
if (requested && Object.hasOwn(meshes, requested)) model.value = requested;

function show() {
  const kind = model.value;
  const showOpening = kind === 'opening';
  const settings = showOpening ? allPieces : settingsFor(kind);
  for (const { key, input, output } of fields) {
    input.value = String(settings[key]);
    output.value = settings[key].toFixed(2) + '×';
  }
  scope.textContent = showOpening
    ? 'Set the shared proportions for the six standard pieces. Select a piece to give it its own proportions.'
    : 'Adjust the selected piece in both colors.';
  reset.textContent = showOpening ? 'Reset all' : 'Reset piece';
  if (showOpening) {
    measurements.textContent = '';
  } else {
    const scale = previewPieceScale(kind);
    const [width, height, depth] = modelDimensions(kind).map((value, axis) => (value * scale[axis]).toFixed(2));
    const source = Object.hasOwn(publishedModels, kind) ? 'Blender export' : 'Built-in model';
    measurements.textContent = source + ' · ' + width + ' wide · ' + height + ' tall · ' + depth + ' deep, in tiles';
  }
  scene?.show(showOpening ? opening : {
    ...opening,
    pieces: [
      { kind, color: 'white', square: 'c4', irisColor: kind === 'knight' ? previewKnightIrises.white : undefined },
      { kind, color: 'black', square: 'f4', irisColor: kind === 'knight' ? previewKnightIrises.black : undefined },
    ],
  });
  json.value = JSON.stringify({
    relativeTo: 'current in-game model dimensions',
    allPieces,
    pieces: Object.fromEntries(overrides),
  }, null, 2);
  copyStatus.textContent = '';
}

function savePreview() {
  show();
  try {
    localStorage.setItem(storageKey, json.value);
  } catch {
    // The exported settings are still available in the text area.
  }
}

for (const { input } of fields) {
  input.addEventListener('input', () => {
    const settings = Object.fromEntries(fields.map(({ key, input }) => [key, input.valueAsNumber])) as ScaleSettings;
    const kind = model.value;
    if (kind === 'opening') allPieces = settings;
    else if (keys.every(key => settings[key] === sharedSettings(kind)[key])) overrides.delete(kind);
    else overrides.set(kind, settings);
    savePreview();
  });
}
model.addEventListener('change', show);
reset.addEventListener('click', () => {
  if (model.value === 'opening') {
    allPieces = unit;
    overrides.clear();
  } else overrides.delete(model.value);
  savePreview();
});
document.querySelector('#copy-scale')!.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(json.value);
    copyStatus.textContent = 'Copied.';
  } catch {
    json.focus();
    json.select();
    copyStatus.textContent = 'Settings selected. Press Ctrl+C to copy.';
  }
});
document.querySelector('#reload-models')!.addEventListener('click', () => {
  const url = new URL(location.href);
  url.searchParams.set('model', model.value);
  location.assign(url);
});
show();
