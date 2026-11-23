import { copyRuleData } from '../board.ts';
import type { Color, PieceContext, PieceEffect, PiecePlan, Square } from '../types.ts';

export type PieceState = Readonly<{ id: string; color: Color; effects?: readonly PieceEffect[] }>;
export type PieceView = Readonly<{ color: Color; kind: string }>;

export abstract class Piece {
  abstract readonly kind: string;
  readonly id: string;
  readonly color: Color;
  readonly effects: readonly PieceEffect[];
  readonly capturesDifferently: boolean = false;

  constructor(state: PieceState) {
    this.id = state.id;
    this.color = state.color;
    this.effects = Object.freeze((state.effects ?? []).map(effect => Object.freeze({
      kind: effect.kind,
      ...(effect.data !== undefined ? { data: copyRuleData(effect.data) } : {}),
    })));
  }

  abstract moves(context: PieceContext, from: Square): Iterable<PiecePlan>;
  abstract attacks(context: PieceContext, from: Square, target: Square): boolean;

  withEffects(effects: readonly PieceEffect[]): Piece {
    return this.copy({ id: this.id, color: this.color, effects });
  }

  // A subclass with extra constructor state can preserve it here.
  protected copy(state: PieceState): Piece {
    const PieceClass = this.constructor as new (state: PieceState) => Piece;
    return new PieceClass(state);
  }

  protected move(from: Square, to: Square, placed: Piece = this): PiecePlan {
    return { action: { type: 'move', from, to }, changes: { [from]: null, [to]: placed } };
  }
}
