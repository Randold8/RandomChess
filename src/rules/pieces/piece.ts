import { copyRuleData } from '../board.ts';
import { jailedEffect } from '../types.ts';
import type { Color, PieceColor, PieceContext, PieceEffect, PiecePlan, Square } from '../types.ts';
import { pieceMaterialValue } from './material.ts';

export type PieceState<C extends PieceColor = Color> = Readonly<{
  id: string; color: C; effects?: readonly PieceEffect[]; isKing?: boolean; isZombie?: boolean; materialValueOverride?: number;
}>;
export type PieceView = Readonly<{ color: PieceColor; kind: string; isKing?: boolean; isZombie?: boolean }>;

export abstract class Piece<C extends PieceColor = PieceColor> {
  abstract readonly kind: string;
  readonly id: string;
  readonly color: C;
  readonly isKing: boolean;
  readonly isZombie: boolean;
  readonly materialValueOverride?: number;
  readonly effects: readonly PieceEffect[];
  readonly capturesDifferently: boolean = false;
  readonly capturesByLanding: boolean = true;

  constructor(state: PieceState<C>) {
    if (state.materialValueOverride !== undefined && !Number.isFinite(state.materialValueOverride)) {
      throw new Error('Piece material value must be finite');
    }
    this.id = state.id;
    this.color = state.color;
    this.isKing = state.isKing ?? false;
    this.isZombie = state.isZombie ?? false;
    this.materialValueOverride = state.materialValueOverride;
    this.effects = Object.freeze((state.effects ?? []).map(effect => Object.freeze({
      kind: effect.kind,
      ...(effect.data !== undefined ? { data: copyRuleData(effect.data) } : {}),
    })));
  }

  abstract moves(context: PieceContext, from: Square): Iterable<PiecePlan>;
  abstract attacks(context: PieceContext, from: Square, target: Square): boolean;

  get isJailed(): boolean {
    return this.effects.some(effect => effect.kind === jailedEffect);
  }

  get materialValue(): number {
    return this.materialValueOverride ?? pieceMaterialValue(this.kind);
  }

  withMaterialValue(materialValueOverride?: number): Piece {
    return materialValueOverride === this.materialValueOverride ? this : this.copy({ ...this, materialValueOverride });
  }

  withEffects(effects: readonly PieceEffect[]): Piece {
    return this.copy({ ...this, effects });
  }

  withKingStatus(): Piece {
    return this.isKing ? this : this.copy({ ...this, isKing: true });
  }

  withColor(color: Color): Piece {
    return this.color === 'yellow' || this.color === color ? this : this.copy({ ...this, color });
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
