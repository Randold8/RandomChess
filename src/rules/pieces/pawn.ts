import { forward, squareCoordinates } from '../board.ts';
import type { PieceContext, PiecePlan, Promotion, Square } from '../types.ts';
import { Piece } from './piece.ts';
import { Bishop, Knight, Queen, Rook } from './standard.ts';

const promotionPieces = { queen: Queen, rook: Rook, bishop: Bishop, knight: Knight } as const;

export type PawnPattern = Readonly<{
  stepFiles: readonly number[];
  captureFiles: readonly number[];
  enPassant: boolean;
}>;

const standardPattern: PawnPattern = { stepFiles: [0], captureFiles: [-1, 1], enPassant: true };

export class Pawn extends Piece {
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
      if (board.reachesFarRank(doubleStep, this.color)) {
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
      if (target && target.color !== this.color) destinations.push(to);

      if (!pattern.enPassant || target || enPassant !== to) continue;
      const captured = board.offset(to, 0, -direction);
      if (!captured) continue;
      const pawn = board.at(captured);
      if (pawn?.kind !== 'pawn' || pawn.color === this.color) continue;
      const plan = this.move(from, to);
      yield { ...plan, changes: { ...plan.changes, [captured]: null }, enPassantCapture: true };
    }

    for (const to of destinations) {
      if (board.reachesFarRank(to, this.color)) yield* this.promotions(from, to);
      else yield this.move(from, to);
    }
  }

  attacks(_context: PieceContext, from: Square, target: Square): boolean {
    return this.attacksWithPattern(from, target, standardPattern);
  }

  attacksWithPattern(from: Square, target: Square, pattern: PawnPattern): boolean {
    const [file, rank] = squareCoordinates(from);
    const [targetFile, targetRank] = squareCoordinates(target);
    return targetRank - rank === forward(this.color) && pattern.captureFiles.includes(targetFile - file);
  }

  private *promotions(from: Square, to: Square): IterableIterator<PiecePlan> {
    for (const promotion of Object.keys(promotionPieces) as Promotion[]) {
      const PromotedPiece = promotionPieces[promotion];
      const plan = this.move(from, to, new PromotedPiece(this));
      yield { ...plan, action: { type: 'move', from, to, promotion } };
    }
  }
}
