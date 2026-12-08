import { copyRuleData } from '../board.ts';
import type { Color, PieceColor, PieceContext, PieceEffect, PiecePlan, Square } from '../types.ts';

export type PieceState<C extends PieceColor = Color> = Readonly<{ id: string; color: C; effects?: readonly PieceEffect[]; isKing?: boolean; isZombie?: boolean }>;
export type PieceView = Readonly<{ color: PieceColor; kind: string; isKing?: boolean; isZombie?: boolean }>;

export abstract class Piece<C extends PieceColor = PieceColor> {
  abstract readonly kind: string;
  readonly id: string;
  readonly color: C;
  readonly isKing: boolean;
  readonly isZombie: boolean;
  readonly effects: readonly PieceEffect[];
  readonly capturesDifferently: boolean = false;
  readonly capturesByLanding: boolean = true;

  constructor(state: PieceState<C>) {
    this.id = state.id;
    this.color = state.color;
    this.isKing = state.isKing ?? false;
    this.isZombie = state.isZombie ?? false;
    this.effects = Object.freeze((state.effects ?? []).map(effect => Object.freeze({
      kind: effect.kind,
      ...(effect.data !== undefined ? { data: copyRuleData(effect.data) } : {}),
    })));
  }

  abstract moves(context: PieceContext, from: Square): Iterable<PiecePlan>;
  abstract attacks(context: PieceContext, from: Square, target: Square): boolean;

  withEffects(effects: readonly PieceEffect[]): Piece {
    return this.copy({ id: this.id, color: this.color, effects, isKing: this.isKing, isZombie: this.isZombie });
  }

  withKingStatus(): Piece {
    return this.isKing ? this : this.copy({ id: this.id, color: this.color, effects: this.effects, isKing: true, isZombie: this.isZombie });
  }

  withColor(color: Color): Piece {
    return this.color === 'yellow' || this.color === color ? this
      : this.copy({ id: this.id, color, effects: this.effects, isKing: this.isKing, isZombie: this.isZombie });
  }

  // A subclass with extra constructor state can preserve it here.
  protected copy(state: PieceState<PieceColor>): Piece {
    const PieceClass = this.constructor as new (state: PieceState<PieceColor>) => Piece;
    return new PieceClass(state);
  }

  protected move(from: Square, to: Square, placed: Piece = this): PiecePlan {
    return { action: { type: 'move', from, to }, changes: { [from]: null, [to]: placed } };
  }
}
