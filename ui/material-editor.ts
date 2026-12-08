import { Board } from '../src/engine.ts';
import { connectCameraDrag } from './board-drag.ts';
import { createBoardScene } from './board-scene.ts';
import { gameTopsyMaterial, setPawnCoatStyle } from './topsy-material.ts';
import type { TopsyMaterial } from './topsy-material.ts';
import type { PawnBubbleSettings } from './pawn-bubbles.ts';

function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error('Missing element: ' + id);
  return element as T;
}

const stage = byId('material-stage');
const canvas = byId<HTMLCanvasElement>('material-canvas');
const fallback = byId('material-fallback');
const previewHelp = byId('preview-help');
const json = byId<HTMLTextAreaElement>('material-json');
const feedback = byId('copy-status');

const whiteTint = byId<HTMLInputElement>('white-tint');
const blackTint = byId<HTMLInputElement>('black-tint');
const sliders = {
  white: byId<HTMLInputElement>('white-coverage'),
  black: byId<HTMLInputElement>('black-coverage'),
  gloss: byId<HTMLInputElement>('coat-gloss'),
  roughness: byId<HTMLInputElement>('coat-roughness'),
  metallic: byId<HTMLInputElement>('coat-metallic'),
  translucency: byId<HTMLInputElement>('coat-translucency'),
};
const bubbleControls = {
  rate: { label: 'Rate', min: 0, max: 10, step: 0.1, unit: '/s' },
  radius: { label: 'Radius', min: 0.02, max: 0.26, step: 0.001, unit: ' tiles' },
  sizeVariation: { label: 'Size variation', min: 0, max: 0.75, step: 0.01, unit: '%' },
  riseSpeed: { label: 'Rise speed', min: 0.05, max: 1.6, step: 0.01, unit: ' tiles/s' },
  lifetime: { label: 'Lifetime', min: 0.35, max: 3.5, step: 0.05, unit: ' s' },
  drift: { label: 'Drift', min: 0, max: 0.55, step: 0.01, unit: ' tiles' },
  outlineWidth: { label: 'Outline width', min: 0.02, max: 0.45, step: 0.01, unit: '%' },
  outlineOpacity: { label: 'Outline opacity', min: 0, max: 1, step: 0.01, unit: '%' },
  fillOpacity: { label: 'Fill opacity', min: 0, max: 1, step: 0.01, unit: '%' },
  glare: { label: 'Glare', min: 0, max: 1, step: 0.01, unit: '%' },
} satisfies Record<keyof PawnBubbleSettings, { label: string; min: number; max: number; step: number; unit: string }>;

const fields = byId('bubble-fields');
const bubbleInputs = Object.entries(bubbleControls).map(([key, control]) => {
  const row = document.createElement('div');
  row.className = 'range-field';
  const label = document.createElement('label');
  const input = document.createElement('input');
  const output = document.createElement('output');
  input.id = 'bubble-' + key;
  input.type = 'range';
  input.min = String(control.min);
  input.max = String(control.max);
  input.step = String(control.step);
  label.htmlFor = input.id;
  label.textContent = control.label;
  output.setAttribute('for', input.id);
  row.append(label, output, input);
  fields.append(row);
  return { key: key as keyof PawnBubbleSettings, input, output, unit: control.unit };
});

const whiteGlyph = byId('white-glyph');
const blackGlyph = byId('black-glyph');

function showFallback() {
  stage.classList.remove('has-3d');
  stage.classList.remove('looking-around');
  canvas.hidden = true;
  fallback.hidden = false;
  previewHelp.textContent = 'Color preview. WebGL is needed to see the bubbles and 3D lighting.';
}

let scene = createBoardScene(canvas, () => {
  scene = null;
  showFallback();
}, { initialZoom: 0.138 });

function prefersReducedMotion() {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function updatePreview() {
  const value = (key: keyof typeof sliders) => sliders[key].valueAsNumber / 100;
  const bubbles = Object.fromEntries(bubbleInputs.map(({ key, input, output, unit }) => {
    const number = input.valueAsNumber;
    output.textContent = (unit === '%' ? Math.round(number * 100) : number) + unit;
    return [key, number];
  })) as PawnBubbleSettings;
  const material: TopsyMaterial = {
    white: { tint: whiteTint.value, coverage: value('white') },
    black: { tint: blackTint.value, coverage: value('black') },
    gloss: value('gloss'),
    roughness: value('roughness'),
    metallic: value('metallic'),
    translucency: value('translucency'),
    bubbles,
  };
  for (const slider of Object.values(sliders)) byId(slider.id + '-value').textContent = slider.value + '%';
  scene?.setTopsyMaterial(material);
  setPawnCoatStyle(whiteGlyph, 'white', material);
  setPawnCoatStyle(blackGlyph, 'black', material);
  json.value = JSON.stringify(material, null, 2);
  feedback.textContent = '';
}

function resetPreview() {
  const initial = gameTopsyMaterial;
  whiteTint.value = initial.white.tint;
  blackTint.value = initial.black.tint;
  sliders.white.value = String(initial.white.coverage * 100);
  sliders.black.value = String(initial.black.coverage * 100);
  sliders.gloss.value = String(initial.gloss * 100);
  sliders.roughness.value = String(initial.roughness * 100);
  sliders.metallic.value = String(initial.metallic * 100);
  sliders.translucency.value = String(initial.translucency * 100);
  for (const { key, input } of bubbleInputs) input.value = String(initial.bubbles[key]);
  updatePreview();
}

if (scene) {
  stage.classList.add('has-3d');
  canvas.hidden = false;
} else showFallback();

resetPreview();
scene?.show({
  tiles: Board.empty().tiles,
  terrain: {},
  orientation: 0,
  view: 'white',
  pieces: [
    { kind: 'pawn', color: 'white', square: 'c6' },
    { kind: 'pawn', color: 'black', square: 'f6' },
    { kind: 'pawn', color: 'white', square: 'c3', topsyTurvy: true },
    { kind: 'pawn', color: 'black', square: 'f3', topsyTurvy: true },
  ],
});

byId('material-controls').addEventListener('input', updatePreview);
byId('reset-material').addEventListener('click', resetPreview);
byId('copy-material').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(json.value);
    feedback.textContent = 'Copied. Paste the JSON into the chat to share your finish.';
  } catch {
    json.focus();
    json.select();
    feedback.textContent = 'JSON selected. Press Ctrl+C to copy it.';
  }
});

connectCameraDrag(stage, {
  enabled: () => scene !== null,
  begin() {
    if (!scene) return false;
    scene.cancelAnimation();
    stage.classList.add('looking-around');
    return true;
  },
  move: (x, y) => scene?.orbit(x, y),
  end() {
    stage.classList.remove('looking-around');
    if (prefersReducedMotion()) scene?.resetCamera();
    else scene?.returnCamera(() => {});
  },
});
stage.addEventListener('wheel', event => {
  if (!scene || event.ctrlKey || event.deltaY === 0) return;
  event.preventDefault();
  const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.clientHeight : 1;
  scene.zoomByWheel(event.deltaY * units, !prefersReducedMotion());
}, { passive: false });
