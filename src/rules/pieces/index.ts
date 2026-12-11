import { Bishop, King, Knight, Queen, Rook } from './standard.ts';
import { Pawn } from './pawn.ts';
import { CrownedJumper, Jumper } from './jumper.ts';
import type { PieceState } from './piece.ts';
import type { PieceKind } from '../types.ts';

export { Piece } from './piece.ts';
export type { PieceState, PieceView } from './piece.ts';
export { pieceMaterialValues } from './material.ts';
export { Bishop, King, Knight, Queen, Rook, YellowKing } from './standard.ts';
export { Pawn, Jumper, CrownedJumper };

const pieceClasses = {
  bishop: Bishop, king: King, knight: Knight, queen: Queen, rook: Rook,
  pawn: Pawn, jumper: Jumper, crownedJumper: CrownedJumper,
} as const;

export function createPiece(kind: PieceKind, state: PieceState) {
  const PieceClass = pieceClasses[kind];
  return new PieceClass(state);
}
