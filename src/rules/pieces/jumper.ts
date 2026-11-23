import { diagonals, forward } from '../board.ts';
import type { Board, Direction } from '../board.ts';
import type { BoardChanges, PieceContext, PiecePlan, Square } from '../types.ts';
import { Piece } from './piece.ts';

type JumpChain = Readonly<{
  path: readonly Square[];
  captures: readonly Square[];
}>;

export class Jumper extends Piece {
  readonly kind: 'jumper' | 'crownedJumper' = 'jumper';
  protected readonly crowned: boolean = false;
  override readonly capturesDifferently = true;

  *moves({ board }: PieceContext, from: Square): IterableIterator<PiecePlan> {
    for (const [fileStep, rankStep] of this.directions()) {
      const to = board.offset(from, fileStep, rankStep);
      if (to && !board.at(to)) yield this.move(from, to, this.afterLanding(board, to));
    }
    for (const chain of this.chains(board, from)) {
      const to = chain.path[chain.path.length - 1];
      const captures: BoardChanges = Object.fromEntries(chain.captures.map(square => [square, null]));
      yield {
        action: { type: 'jump', from, path: chain.path },
        changes: { ...captures, [from]: null, [to]: this.afterLanding(board, to) },
      };
    }
  }

  attacks({ board }: PieceContext, from: Square, target: Square): boolean {
    for (const chain of this.chains(board, from)) {
      if (chain.captures.includes(target)) return true;
    }
    return false;
  }

  private directions(): readonly Direction[] {
    const direction = forward(this.color);
    return this.crowned ? diagonals : [[1, direction], [-1, direction]];
  }

  private willCrown(board: Board, to: Square): boolean {
    return !this.crowned && board.reachesFarRank(to, this.color);
  }

  private afterLanding(board: Board, to: Square): Jumper {
    return this.willCrown(board, to) ? new CrownedJumper(this) : this;
  }

  private *chains(
    board: Board,
    from: Square,
    path: readonly Square[] = [],
    captures: readonly Square[] = [],
  ): IterableIterator<JumpChain> {
    if (board.terrainAt(from) === 'lowered') return;
    let canContinue = false;
    for (const [fileStep, rankStep] of this.directions()) {
      const landing = board.offset(from, fileStep * 2, rankStep * 2);
      if (!landing || board.at(landing) || !board.canLand(from, landing)) continue;
      const jumped = board.offset(from, fileStep, rankStep);
      if (!jumped || board.blocksTravel(from, jumped)) continue;
      const target = board.at(jumped);
      if (!target || target.color === this.color) continue;

      canContinue = true;
      const nextPath = [...path, landing];
      const nextCaptures = [...captures, jumped];
      if (this.willCrown(board, landing) || board.terrainAt(landing) === 'lowered') {
        yield { path: nextPath, captures: nextCaptures };
      } else {
        const nextBoard = board.withChanges({ [from]: null, [jumped]: null, [landing]: this });
        yield* this.chains(nextBoard, landing, nextPath, nextCaptures);
      }
    }
    if (!canContinue && path.length > 0) yield { path, captures };
  }
}

export class CrownedJumper extends Jumper {
  override readonly kind = 'crownedJumper';
  protected override readonly crowned = true;
}
