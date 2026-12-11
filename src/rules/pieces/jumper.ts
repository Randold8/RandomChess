import { diagonals, forward } from '../board.ts';
import type { Board, Direction } from '../board.ts';
import type { BoardChanges, Color, PieceContext, PiecePlan, Square } from '../types.ts';
import { Piece } from './piece.ts';

type JumpChain = Readonly<{
  path: readonly Square[];
  legs: readonly JumpLeg[];
}>;
type JumpLeg = Readonly<{ jumped: Square; landing: Square; direction: Direction }>;

export class Jumper extends Piece<Color> {
  readonly kind: 'jumper' | 'crownedJumper' = 'jumper';
  protected readonly crowned: boolean = false;
  override readonly capturesDifferently = true;
  override readonly capturesByLanding = false;

  *moves({ board }: PieceContext, from: Square): IterableIterator<PiecePlan> {
    const seenMoves = new Set<Square>();
    for (const [fileStep, rankStep] of this.directions()) {
      let to = board.offset(from, fileStep, rankStep);
      while (to && !board.at(to)) {
        if (board.canLand(from, to) && !seenMoves.has(to)) {
          seenMoves.add(to);
          yield this.move(from, to, this.afterLanding(board, to));
        }
        if (!this.crowned || board.blocksTravel(from, to) || board.terrainAt(from) === 'lowered') break;
        to = board.offset(to, fileStep, rankStep);
      }
    }
    for (const chain of this.jumpChains(board, from)) {
      const to = chain.path[chain.path.length - 1];
      const captures: BoardChanges = Object.fromEntries(chain.legs.map(({ jumped }) => [jumped, null]));
      yield {
        action: { type: 'jump', from, path: chain.path },
        changes: { ...captures, [from]: null, [to]: this.afterLanding(board, to) },
      };
    }
  }

  attacks({ board }: PieceContext, from: Square, target: Square): boolean {
    for (const chain of this.jumpChains(board, from)) {
      if (chain.legs.some(leg => leg.jumped === target)) return true;
    }
    return false;
  }

  jumpCaptures(board: Board, origin: Square, path: readonly Square[]): readonly Square[] | undefined {
    return this.findJumpChain(board, origin, path)?.legs.slice(0, path.length).map(leg => leg.jumped);
  }

  jumpRoute(board: Board, origin: Square, path: readonly Square[]): readonly (readonly Square[])[] | undefined {
    const chain = this.findJumpChain(board, origin, path);
    if (!chain) return;
    let from = origin;
    return chain.legs.slice(0, path.length).map(({ landing, direction }) => {
      const squares = [from];
      for (let next = board.offset(from, ...direction); next; next = board.offset(next, ...direction)) {
        squares.push(next);
        if (next === landing) break;
      }
      from = landing;
      return squares;
    });
  }

  private findJumpChain(board: Board, origin: Square, path: readonly Square[]): JumpChain | undefined {
    let continuation: JumpChain | undefined;
    for (const chain of this.jumpChains(board, origin)) {
      if (!path.every((square, index) => square === chain.path[index])) continue;
      if (path.length === chain.path.length) return chain;
      continuation ??= chain;
    }
    return continuation;
  }

  private *jumpChains(board: Board, from: Square): IterableIterator<JumpChain> {
    const seen = new Set<string>();
    for (const chain of this.chains(board, from)) {
      if (!board.canStop(this.color, chain.path.at(-1)!)) continue;
      // Commands identify a jump by its landings. Use the same capture route for moves, attacks and previews.
      const key = JSON.stringify(chain.path);
      if (seen.has(key)) continue;
      seen.add(key);
      yield chain;
    }
  }

  private directions(): readonly Direction[] {
    const direction = forward(this.color);
    return this.crowned ? diagonals : [[1, direction], [-1, direction]];
  }

  private willCrown(board: Board, to: Square): boolean {
    return !this.crowned && board.isPromotionTile(to, this.color);
  }

  private afterLanding(board: Board, to: Square): Jumper {
    return this.willCrown(board, to) ? new CrownedJumper(this) : this;
  }

  private *captureLegs(board: Board, origin: Square, from: Square, captures: readonly Square[]): IterableIterator<JumpLeg> {
    if (board.terrainAt(from) === 'lowered') return;
    // During a chain, the origin and captured squares are vacant. Previous landings were already empty.
    const occupant = (square: Square) => square === origin || captures.includes(square) ? null : board.at(square);
    for (const direction of this.directions()) {
      const [fileStep, rankStep] = direction;
      let jumped = board.offset(from, fileStep, rankStep);
      while (this.crowned && jumped && !occupant(jumped) && !board.blocksTravel(from, jumped)) {
        jumped = board.offset(jumped, fileStep, rankStep);
      }
      if (!jumped || board.blocksTravel(from, jumped)) continue;
      const target = occupant(jumped);
      if (!target || target.isJailed || target.color === this.color || target.color === 'yellow') continue;

      let landing = board.offset(jumped, fileStep, rankStep);
      while (landing && !occupant(landing)) {
        if (board.canLand(from, landing)) yield { jumped, landing, direction };
        if (!this.crowned || board.blocksTravel(from, landing)) break;
        landing = board.offset(landing, fileStep, rankStep);
      }
    }
  }

  private *chains(
    board: Board,
    from: Square,
    origin = from,
    legs: readonly JumpLeg[] = [],
  ): IterableIterator<JumpChain> {
    let canContinue = false;
    for (const leg of this.captureLegs(board, origin, from, legs.map(previous => previous.jumped))) {
      canContinue = true;
      const { landing } = leg;
      const nextLegs = [...legs, leg];
      if (this.isZombie || this.willCrown(board, landing) || board.terrainAt(landing) === 'lowered') {
        yield { path: nextLegs.map(next => next.landing), legs: nextLegs };
      } else {
        yield* this.chains(board, landing, origin, nextLegs);
      }
    }
    if (!canContinue && legs.length > 0) yield { path: legs.map(leg => leg.landing), legs };
  }
}

export class CrownedJumper extends Jumper {
  override readonly kind = 'crownedJumper';
  protected override readonly crowned = true;
}
