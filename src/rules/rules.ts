import { areAdjacent, opponent } from './board.ts';
import type { Board } from './board.ts';
import type { GameState } from './match.ts';
import type { Piece } from './pieces/piece.ts';
import type {
  BoardChanges, CardAction, CastlingRights, Color, PieceContext, PieceEffect, PiecePlan, ScheduledEffect, Square, TerrainChanges,
} from './types.ts';

export type CardPlan = Readonly<Pick<CardAction, 'target' | 'choices'> & {
  changes: BoardChanges;
  terrain?: TerrainChanges;
  addTiles?: readonly Square[];
  grantPlayerEffect?: string;
  schedule?: readonly ScheduledEffect[];
}>;

export interface CardDefinition {
  readonly unorderedChoices?: boolean;
  plans(state: GameState): Iterable<CardPlan>;
}

export interface PieceEffectRule {
  moves?(
    effect: PieceEffect, context: PieceContext, piece: Piece, from: Square, moves: Iterable<PiecePlan>,
  ): Iterable<PiecePlan>;
  attacks?(
    effect: PieceEffect, context: PieceContext, piece: Piece, from: Square, target: Square, next: () => boolean,
  ): boolean;
}

export interface PlayerEffectRule {
  afterEnPassant(board: Board, owner: Color, random: () => number): BoardChanges;
}

type ScheduledEffectResult = BoardChanges | Readonly<{ clockwiseQuarterTurns: number }>;
export type ScheduledEffectRule = (effect: ScheduledEffect, board: Board) => ScheduledEffectResult;

type RulesDefinitions = {
  cards?: Readonly<Record<string, CardDefinition>>;
  pieceEffects?: Readonly<Record<string, PieceEffectRule>>;
  playerEffects?: Readonly<Record<string, PlayerEffectRule>>;
  scheduledEffects?: Readonly<Record<string, ScheduledEffectRule>>;
};

export class Rules {
  readonly #cards: Map<string, CardDefinition>;
  readonly #pieceEffects: Map<string, PieceEffectRule>;
  readonly #playerEffects: Map<string, PlayerEffectRule>;
  readonly #scheduledEffects: Map<string, ScheduledEffectRule>;

  constructor(definitions: RulesDefinitions = {}) {
    this.#cards = new Map(Object.entries(definitions.cards ?? {}));
    this.#pieceEffects = new Map(Object.entries(definitions.pieceEffects ?? {}));
    this.#playerEffects = new Map(Object.entries(definitions.playerEffects ?? {}));
    this.#scheduledEffects = new Map(Object.entries(definitions.scheduledEffects ?? {}));
  }

  with(definitions: RulesDefinitions): Rules {
    return new Rules({
      cards: { ...Object.fromEntries(this.#cards), ...definitions.cards },
      pieceEffects: { ...Object.fromEntries(this.#pieceEffects), ...definitions.pieceEffects },
      playerEffects: { ...Object.fromEntries(this.#playerEffects), ...definitions.playerEffects },
      scheduledEffects: { ...Object.fromEntries(this.#scheduledEffects), ...definitions.scheduledEffects },
    });
  }

  card(name: string): CardDefinition {
    const rule = this.#cards.get(name);
    if (!rule) throw new Error('Unknown card: ' + name);
    return rule;
  }

  playerEffect(name: string): PlayerEffectRule {
    const rule = this.#playerEffects.get(name);
    if (!rule) throw new Error('Unknown player effect: ' + name);
    return rule;
  }

  scheduledEffect(name: string): ScheduledEffectRule {
    const rule = this.#scheduledEffects.get(name);
    if (!rule) throw new Error('Unknown scheduled effect: ' + name);
    return rule;
  }

  context(board: Board, castling: CastlingRights, enPassant: Square | null): PieceContext {
    return {
      board,
      castling,
      enPassant,
      isInCheck: (position, color) => this.inCheck(this.context(position, castling, enPassant), color),
      hasSafeKing: (position, color) => this.hasSafeKing(this.context(position, castling, enPassant), color),
      isSquareAttacked: (position, square, by) => this.isSquareAttacked(this.context(position, castling, enPassant), square, by),
    };
  }

  moves(context: PieceContext, piece: Piece, from: Square): Iterable<PiecePlan> {
    let moves = piece.moves(context, from);
    for (const effect of piece.effects) {
      const rule = this.pieceEffect(effect);
      if (rule.moves) moves = rule.moves(effect, context, piece, from, moves);
    }
    return context.board.hasTerrain || context.board.tiles.length !== 64 ? this.terrainMoves(context.board, piece, from, moves) : moves;
  }

  private *terrainMoves(board: Board, piece: Piece, from: Square, moves: Iterable<PiecePlan>) {
    const cannotCapture = board.terrainAt(from) === 'lowered' && piece.capturesDifferently;
    for (const plan of moves) {
      const { action } = plan;
      if (action.type === 'jump') {
        let previous = from;
        const canFollow = action.path.every((square, index) => {
          if (!board.canLand(previous, square) || (index > 0 && board.terrainAt(previous) === 'lowered')) return false;
          previous = square;
          return true;
        });
        if (cannotCapture || !canFollow) continue;
      } else if (!board.canLand(from, action.to)) {
        continue;
      }
      if (cannotCapture && Object.entries(plan.changes).some(([square, replacement]) => {
        const occupant = board.at(square as Square);
        return occupant && occupant.color !== piece.color && replacement?.id !== occupant.id;
      })) continue;
      yield plan;
    }
  }

  inCheck(context: PieceContext, color: Color): boolean {
    return this.checkedKingSquares(context, color).length > 0;
  }

  checkedKingSquares(context: PieceContext, color: Color): Square[] {
    return context.board.kingSquares(color).filter(king => this.isSquareAttacked(context, king, opponent(color)));
  }

  hasSafeKing(context: PieceContext, color: Color): boolean {
    return context.board.kingSquares(color).some(king => !this.isSquareAttacked(context, king, opponent(color)));
  }

  isSquareAttacked(context: PieceContext, target: Square, by: Color): boolean {
    for (const [from, piece] of context.board.entries()) {
      if (piece.color === by && this.attacks(context, piece, from, target)) return true;
    }
    return false;
  }

  private attacks(context: PieceContext, piece: Piece, from: Square, target: Square): boolean {
    if (context.board.terrainAt(from) === 'lowered' && (piece.capturesDifferently || !areAdjacent(from, target))) return false;
    if (piece.effects.length === 0) return piece.attacks(context, from, target);
    let attacks = () => piece.attacks(context, from, target);
    for (const effect of piece.effects) {
      const rule = this.pieceEffect(effect);
      const modifyAttacks = rule.attacks?.bind(rule);
      if (modifyAttacks) {
        const next = attacks;
        attacks = () => modifyAttacks(effect, context, piece, from, target, next);
      }
    }
    return attacks();
  }

  private pieceEffect(effect: PieceEffect): PieceEffectRule {
    const rule = this.#pieceEffects.get(effect.kind);
    if (!rule) throw new Error('Unknown piece effect: ' + effect.kind);
    return rule;
  }
}
