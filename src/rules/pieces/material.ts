import type { PieceKind } from '../types.ts';

export const pieceMaterialValues = Object.freeze({
  queen: 9, rook: 5, crownedJumper: 4, king: 3, bishop: 3, knight: 3, jumper: 2, pawn: 1,
} satisfies Record<PieceKind, number>);

export function pieceMaterialValue(kind: string): number {
  return Object.hasOwn(pieceMaterialValues, kind) ? pieceMaterialValues[kind as PieceKind] : 0;
}
