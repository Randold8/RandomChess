import type { Board, Square } from '../src/engine.ts';
import { trenchcoatPawns } from '../src/rules/trenchcoat.ts';

export type PawnSpill = Readonly<{ from: Square; to: Square; delay: number }>;
export const pawnSpillDuration = 360;
const spillStagger = 36;
const landing = 0.78;

export function trenchcoatSpills(before: Board, after: Board): PawnSpill[] {
  if (before === after) return [];
  const spills: PawnSpill[] = [];
  for (const [from, piece] of before.entries()) {
    if (after.squareOf(piece.id) !== undefined) continue;
    const pawns = trenchcoatPawns(piece);
    if (!pawns) continue;
    let delay = 0;
    for (const pawn of pawns) {
      const to = after.squareOf(pawn.id);
      if (to === undefined || after.at(to)?.kind !== 'pawn') continue;
      spills.push({ from, to, delay });
      delay += spillStagger;
    }
  }
  return spills;
}

export function pawnSpillPose(progress: number): { distance: number; lift: number } {
  if (progress >= 1) return { distance: 1, lift: 0 };
  if (progress < landing) {
    const t = Math.max(0, progress / landing);
    return { distance: 1 - (1 - t) ** 2, lift: (0.18 + 1.65 * t) * (1 - t) };
  }
  const t = (progress - landing) / (1 - landing);
  return { distance: 1, lift: 0.055 * 4 * t * (1 - t) };
}
