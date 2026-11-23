import type { Color } from '../src/engine.ts';
import type { PawnBubbleSettings } from './pawn-bubbles.ts';

export type Rgb = readonly [number, number, number];
export type PawnCoat = Readonly<{ tint: string; coverage: number }>;
export type TopsyMaterial = Readonly<{
  white: PawnCoat;
  black: PawnCoat;
  gloss: number;
  roughness: number;
  metallic: number;
  translucency?: number;
  bubbles?: PawnBubbleSettings;
}>;

export const basePieceColors = {
  white: [0.98, 0.89, 0.71],
  black: [0.24, 0.31, 0.29],
} satisfies Record<Color, Rgb>;

export const gameTopsyMaterial = {
  white: { tint: '#f09abc', coverage: 0.42 },
  black: { tint: '#c75282', coverage: 0.24 },
  gloss: 0.37,
  roughness: 0.49,
  metallic: 0,
  translucency: 0.22,
  bubbles: {
    rate: 1,
    radius: 0.105,
    sizeVariation: 0.22,
    riseSpeed: 0.27,
    lifetime: 2.05,
    drift: 0.18,
    outlineWidth: 0.07,
    outlineOpacity: 0.59,
    fillOpacity: 0.2,
    glare: 0.71,
  },
} as const satisfies TopsyMaterial;

function mixRgb(a: Rgb, b: Rgb, amount: number): Rgb {
  return [
    a[0] + (b[0] - a[0]) * amount,
    a[1] + (b[1] - a[1]) * amount,
    a[2] + (b[2] - a[2]) * amount,
  ];
}

export function pigmentColor(hex: string): Rgb {
  const tint = Number.parseInt(hex.slice(1), 16);
  return [(tint >> 16) / 255, ((tint >> 8) & 255) / 255, (tint & 255) / 255];
}

export function coatedColor(color: Color, coat: PawnCoat): Rgb {
  return mixRgb(basePieceColors[color], pigmentColor(coat.tint), coat.coverage);
}

export function setPawnCoatStyle(glyph: HTMLElement, color: Color, material: TopsyMaterial) {
  const base = coatedColor(color, material[color]);
  const shade = mixRgb(base, [0.12, 0.05, 0.10], 0.25 + material.metallic * 0.22);
  const sheen = mixRgb(base, [1, 0.95, 0.98], material.gloss * (1 - material.roughness * 0.5));
  const translucency = material.translucency ?? 0;
  const cssColor = (rgb: Rgb, opacity: number) =>
    'rgb(' + rgb.map(channel => Math.round(channel * 255)).join(' ') + ' / ' + opacity.toFixed(3) + ')';
  glyph.style.setProperty('--pawn-coat', cssColor(base, 1 - translucency * 0.55));
  glyph.style.setProperty('--pawn-coat-shadow', cssColor(shade, 1 - translucency * 0.42));
  glyph.style.setProperty('--pawn-coat-sheen', cssColor(sheen, 1 - translucency * 0.16));
}
