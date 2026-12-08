import { forward } from '../board.ts';
import type { Color, PieceContext, PiecePlan, Promotion, Square } from '../types.ts';
import { CrownedJumper } from './jumper.ts';
import { Piece } from './piece.ts';
import type { PieceState } from './piece.ts';
import { Bishop, King, Knight, Queen, Rook } from './standard.ts';

// Multiplayer packets use this order as the promotion IDs.
const promotionPieces = { queen: Queen, rook: Rook, bishop: Bishop, knight: Knight, king: King, crownedJumper: CrownedJumper } as const;
export const promotionKinds = Object.freeze(Object.keys(promotionPieces) as Promotion[]);

export function promotePawn(pawn: PieceState, promotion: Promotion): Piece {
  const PromotedPiece = promotionPieces[promotion];
  return new PromotedPiece(pawn);
}

export type PawnPattern = Readonly<{
  stepFiles: readonly number[];
  captureFiles: readonly number[];
  enPassant: boolean;
}>;

const standardPattern: PawnPattern = { stepFiles: [0], captureFiles: [-1, 1], enPassant: true };

export class Pawn extends Piece<Color> {
  readonly kind = 'pawn';
  override readonly capturesDifferently = true;

  moves(context: PieceContext, from: Square): Iterable<PiecePlan> {
    return this.movesWithPattern(context, from, standardPattern);
  }

  *movesWithPattern({ board, enPassant }: PieceContext, from: Square, pattern: PawnPattern): IterableIterator<PiecePlan> {
    const direction = forward(this.color);
    const canDoubleStep = !board.hasTakenTurn(this.id);
    const destinations: Square[] = [];

    for (const fileDelta of pattern.stepFiles) {
      const next = board.offset(from, fileDelta, direction);
      if (!next || board.at(next)) continue;
      destinations.push(next);
      if (!canDoubleStep || board.blocksTravel(from, next)) continue;
      const doubleStep = board.offset(next, fileDelta, direction);
      if (!doubleStep || board.at(doubleStep)) continue;
      if (board.isPromotionTile(doubleStep, this.color)) {
        yield* this.promotions(from, doubleStep);
      } else {
        const plan = this.move(from, doubleStep);
        yield fileDelta === 0 && pattern.enPassant ? { ...plan, enPassant: next } : plan;
      }
    }

    for (const fileDelta of pattern.captureFiles) {
      const to = board.offset(from, fileDelta, direction);
      if (!to) continue;
      const target = board.at(to);
      if (target && target.color !== this.color && target.color !== 'yellow') destinations.push(to);

      if (!pattern.enPassant || target || enPassant !== to) continue;
      const captured = board.offset(to, 0, -direction);
      if (!captured) continue;
      const pawn = board.at(captured);
      if (pawn?.kind !== 'pawn' || pawn.color === this.color) continue;
      const plans = board.isPromotionTile(to, this.color) ? this.promotions(from, to) : [this.move(from, to)];
      for (const plan of plans) {
        yield { ...plan, changes: { ...plan.changes, [captured]: null }, enPassantCapture: true };
      }
    }

    for (const to of destinations) {
      if (board.isPromotionTile(to, this.color)) yield* this.promotions(from, to);
      else yield this.move(from, to);
    }
  }

  attacks(context: PieceContext, from: Square, target: Square): boolean {
    return this.attacksWithPattern(context, from, target, standardPattern);
  }

  attacksWithPattern({ board }: PieceContext, from: Square, target: Square, pattern: PawnPattern): boolean {
    const direction = forward(this.color);
    return pattern.captureFiles.some(fileDelta => board.offset(from, fileDelta, direction) === target);
  }

  private *promotions(from: Square, to: Square): IterableIterator<PiecePlan> {
    for (const promotion of promotionKinds) {
      const plan = this.move(from, to, promotePawn(this, promotion));
      yield { ...plan, action: { type: 'move', from, to, promotion } };
    }
  }
}
