import { adjacent, castleLayout, diagonals, orthogonals } from '../board.ts';
import type { Direction } from '../board.ts';
import type { PieceContext, PiecePlan, Square } from '../types.ts';
import { Piece } from './piece.ts';

abstract class GeometricPiece extends Piece {
  protected abstract readonly directions: readonly Direction[];
  protected readonly slides: boolean = false;

  *moves(context: PieceContext, from: Square): IterableIterator<PiecePlan> {
    for (const to of this.destinations(context, from)) {
      const target = context.board.at(to);
      if (target?.color !== this.color) yield this.move(from, to);
    }
  }

  attacks(context: PieceContext, from: Square, target: Square): boolean {
    for (const to of this.destinations(context, from)) {
      if (to === target) return true;
    }
    return false;
  }

  private *destinations({ board }: PieceContext, from: Square): IterableIterator<Square> {
    for (const [fileStep, rankStep] of this.directions) {
      let to = board.offset(from, fileStep, rankStep);
      while (to) {
        if (board.canLand(from, to)) yield to;
        if (!this.slides || board.at(to) || board.blocksTravel(from, to) || board.terrainAt(from) === 'lowered') break;
        to = board.offset(to, fileStep, rankStep);
      }
    }
  }
}

const knightDirections = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]] as const;

export class Knight extends GeometricPiece {
  readonly kind = 'knight';
  protected readonly directions = knightDirections;
}

export class Bishop extends GeometricPiece {
  readonly kind = 'bishop';
  protected readonly directions = diagonals;
  protected override readonly slides = true;
}

export class Rook extends GeometricPiece {
  readonly kind = 'rook';
  protected readonly directions = orthogonals;
  protected override readonly slides = true;
}

export class Queen extends GeometricPiece {
  readonly kind = 'queen';
  protected readonly directions = adjacent;
  protected override readonly slides = true;
}

export class King extends GeometricPiece {
  readonly kind = 'king';
  protected readonly directions = adjacent;

  override *moves(context: PieceContext, from: Square): IterableIterator<PiecePlan> {
    yield* super.moves(context, from);
    if (context.board.orientation !== 0) return;
    for (const side of context.castling[this.color]) {
      const { king, rook, through, destination, extraEmpty } = castleLayout(this.color, side);
      if (from !== king || context.board.at(through) || context.board.at(destination)
        || (extraEmpty && context.board.at(extraEmpty))) continue;

      const castlePath = extraEmpty ? [king, rook, through, destination, extraEmpty] : [king, rook, through, destination];
      if (castlePath.some(square => context.board.terrainAt(square) !== 'normal')) continue;
      const partner = context.board.at(rook);
      if (partner?.kind !== 'rook' || partner.color !== this.color) continue;
      if (!context.hasSafeKing(context.board, this.color)) continue;
      const crossing = context.board.withChanges({ [from]: null, [through]: this });
      if (!context.hasSafeKing(crossing, this.color)) continue;

      const plan = this.move(from, destination);
      const changes = { ...plan.changes, [rook]: null, [through]: partner };
      const castled = context.board.withChanges(changes);
      if (context.hasSafeKing(castled, this.color)) yield { ...plan, changes };
    }
  }
}
