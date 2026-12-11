import { adjacent, castleLayout, diagonals, orthogonals } from '../board.ts';
import type { Board, Direction } from '../board.ts';
import type { Color, PieceColor, PieceContext, PiecePlan, Square } from '../types.ts';
import { Piece } from './piece.ts';
import type { PieceState } from './piece.ts';

abstract class GeometricPiece<C extends PieceColor = Color> extends Piece<C> {
  protected abstract readonly directions: readonly Direction[];
  protected readonly slides: boolean = false;

  *moves(context: PieceContext, from: Square): IterableIterator<PiecePlan> {
    for (const to of this.destinations(context, from)) {
      const target = context.board.at(to);
      if (!target || (target.color !== this.color && target.color !== 'yellow')) yield this.move(from, to);
    }
  }

  attacks(context: PieceContext, from: Square, target: Square): boolean {
    for (const to of this.destinations(context, from)) {
      if (to === target) return true;
    }
    return false;
  }

  protected directionsFrom(_board: Board, _from: Square): readonly Direction[] {
    return this.directions;
  }

  private *destinations({ board }: PieceContext, from: Square): IterableIterator<Square> {
    const seen = board.wraps ? new Set<Square>([from]) : null;
    for (const [fileStep, rankStep] of this.directionsFrom(board, from)) {
      const rayVisited = board.wraps && rankStep === 0 ? new Set<Square>([from]) : null;
      let to = board.offset(from, fileStep, rankStep);
      while (to && !rayVisited?.has(to)) {
        rayVisited?.add(to);
        if (board.canLand(from, to) && (!seen || !seen.has(to))) {
          seen?.add(to);
          yield to;
        }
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

  protected override directionsFrom(board: Board, from: Square): readonly Direction[] {
    return board.terrainAt(from) === 'lowered' ? orthogonals : this.directions;
  }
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
  override readonly isKing = true;
  protected readonly directions = adjacent;

  override *moves(context: PieceContext, from: Square): IterableIterator<PiecePlan> {
    yield* super.moves(context, from);
    if (context.board.orientation !== 0) return;
    for (const side of context.castling[this.color]) {
      const { king, rook, through, destination, extraEmpty } = castleLayout(this.color, side);
      if (from !== king || context.board.at(through) || context.board.at(destination)
        || (extraEmpty && context.board.at(extraEmpty))) continue;

      const castlePath = extraEmpty ? [king, rook, through, destination, extraEmpty] : [king, rook, through, destination];
      if (castlePath.some(square => !context.board.hasTile(square) || context.board.terrainAt(square) !== 'normal')) continue;
      const partner = context.board.at(rook);
      if (partner?.kind !== 'rook' || partner.color !== this.color) continue;
      if (!context.hasSafeKing(context.board, this.color)) continue;
      const crossing = context.board.withChanges({ [from]: null, [through]: this });
      if (!context.hasSafeKing(crossing, this.color)) continue;

      const plan = this.move(from, destination);
      const changes = { ...plan.changes, [rook]: null, [through]: partner };
      const castled = context.board.withChanges(changes);
      if (context.hasSafeKing(castled, this.color)) yield { ...plan, changes, castleRookTo: through };
    }
  }
}

export class YellowKing extends GeometricPiece<'yellow'> {
  readonly kind = 'king';
  override readonly isKing = true;
  protected readonly directions = adjacent;
  readonly caster: Color;

  constructor(id: string, caster: Color, state: PieceState<'yellow'> = { id, color: 'yellow' }) {
    super(state);
    this.caster = caster;
  }

  protected override copy(state: PieceState<PieceColor>): YellowKing {
    return new YellowKing(this.id, this.caster, { ...state, color: 'yellow' });
  }
}
