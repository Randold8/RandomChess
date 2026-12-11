import { opponent } from './board.ts';
import type { Board } from './board.ts';
import type { GameState } from './match.ts';
import type { Piece } from './pieces/piece.ts';
import type {
  BoardChanges, CardAction, CastlingRights, Color, GraveyardSpend, LandingRestriction, PieceColor, PieceContext, PieceEffect, PiecePlan, ScheduledEffect, Square, TerrainChanges,
} from './types.ts';

export type CardPlan = Readonly<Pick<CardAction, 'target' | 'choices' | 'summon'> & {
  changes: BoardChanges;
  terrain?: TerrainChanges;
  landingRestriction?: LandingRestriction;
  addTiles?: readonly Square[];
  removeTiles?: readonly Square[];
  extendPromotionLine?: true;
  chessdleTarget?: string;
  darkBargainKing?: string;
  graveyardSpend?: GraveyardSpend;
  mergedPawnIds?: readonly string[];
  controlledMove?: PiecePlan;
  captureParticipants?: readonly Square[];
  grantPlayerEffect?: string;
  schedule?: readonly ScheduledEffect[];
}>;

export interface CardDefinition {
  readonly unorderedChoices?: boolean;
  plans(state: GameState, requested?: CardAction): Iterable<CardPlan>;
}

export interface PieceEffectRule {
  readonly preventsCapture?: true;
  moves?(
    effect: PieceEffect, context: PieceContext, piece: Piece, from: Square, moves: Iterable<PiecePlan>,
  ): Iterable<PiecePlan>;
  attacks?(
    effect: PieceEffect, context: PieceContext, piece: Piece, from: Square, target: Square, next: () => boolean,
  ): boolean;
}

export interface PlayerEffectRule {
  readonly wrapsBoard?: true;
  afterEnPassant?(board: Board, owner: Color, random: () => number): BoardChanges;
  afterCastle?(board: Board, rookSquare: Square): BoardChanges;
}

type ScheduledEffectResult = BoardChanges | Readonly<{ clockwiseQuarterTurns: number }>
  | Readonly<{ move: { from: Square; to: Square }; changes: BoardChanges }>
  | Readonly<{ blast: Square; changes: BoardChanges }>
  | Readonly<{ releasedPrisoner: string; changes: BoardChanges }>
  | Readonly<{ retry: true }>
  | Readonly<{ returnPiece: true; changes: BoardChanges }>;
export type ScheduledEffectRule = (
  effect: ScheduledEffect, board: Board, movesFrom: (square: Square) => Iterable<PiecePlan>,
) => ScheduledEffectResult;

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

  boardFor(board: Board, color: PieceColor, playerEffects?: Readonly<Record<Color, readonly string[]>>): Board {
    const wraps = color !== 'yellow' && Boolean(playerEffects?.[color].some(name => this.#playerEffects.get(name)?.wrapsBoard));
    return board.withWrap(wraps);
  }

  context(
    board: Board,
    castling: CastlingRights,
    enPassant: Square | null,
    playerEffects?: Readonly<Record<Color, readonly string[]>>,
  ): PieceContext {
    return {
      board,
      castling,
      enPassant,
      ...(playerEffects && { playerEffects }),
      isInCheck: (position, color) => this.inCheck(this.context(position, castling, enPassant, playerEffects), color),
      hasSafeKing: (position, color) => this.hasSafeKing(this.context(position, castling, enPassant, playerEffects), color),
      isSquareAttacked: (position, square, by) => this.isSquareAttacked(this.context(position, castling, enPassant, playerEffects), square, by),
    };
  }

  moves(context: PieceContext, piece: Piece, from: Square): Iterable<PiecePlan> {
    if (piece.isJailed) return [];
    const board = this.boardFor(context.board, piece.color, context.playerEffects);
    const pieceContext = board === context.board ? context : { ...context, board };
    let moves = piece.moves(pieceContext, from);
    let preventsCapture = false;
    for (const effect of piece.effects) {
      const rule = this.pieceEffect(effect);
      if (rule.moves) moves = rule.moves(effect, pieceContext, piece, from, moves);
      if (rule.preventsCapture) preventsCapture = true;
    }
    return preventsCapture || board.hasTerrain || board.hasJailedPieces || board.tiles.length !== 64 || board.landingRestrictions.length
      || board.kingSquares('yellow').length
      ? this.allowedMoves(board, piece, from, moves, preventsCapture) : moves;
  }

  private *allowedMoves(board: Board, piece: Piece, from: Square, moves: Iterable<PiecePlan>, preventsCapture: boolean) {
    const cannotCapture = preventsCapture || (board.terrainAt(from) === 'lowered' && piece.capturesDifferently);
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
      if (!board.allowsLandings(plan.changes)) continue;
      if (cannotCapture && board.capturesOpponent(plan.changes, piece.color)) continue;
      yield plan;
    }
  }

  inCheck(context: PieceContext, color: Color): boolean {
    return this.checkedKingSquares(context, color).length > 0;
  }

  checkedKingSquares(context: PieceContext, color: Color): Square[] {
    return context.board.kingSquares(color).filter(king => this.kingThreatened(context, king, color));
  }

  hasSafeKing(context: PieceContext, color: Color): boolean {
    return context.board.kingSquares(color).some(king => !this.kingThreatened(context, king, color));
  }

  private kingThreatened(context: PieceContext, king: Square, color: Color): boolean {
    return this.isSquareAttacked(context, king, opponent(color))
      || context.board.kingSquares('yellow').some(from => {
        const attacker = context.board.at(from);
        return attacker !== null && this.attacks(context, attacker, from, king);
      });
  }

  isSquareAttacked(context: PieceContext, target: Square, by: PieceColor): boolean {
    for (const [from, piece] of context.board.entries()) {
      if (piece.color === by && this.attacks(context, piece, from, target)) return true;
    }
    return false;
  }

  attacks(context: PieceContext, piece: Piece, from: Square, target: Square): boolean {
    const board = this.boardFor(context.board, piece.color, context.playerEffects);
    const victim = board.at(target);
    if (piece.isJailed || victim?.isJailed || victim?.color === 'yellow') return false;
    if (piece.capturesByLanding && !board.canStop(piece.color, target)) return false;
    const lowered = board.terrainAt(from) === 'lowered';
    if (lowered && piece.capturesDifferently) return false;
    const direct = !lowered || board.areAdjacent(from, target);
    const pieceContext = board === context.board ? context : { ...context, board };
    if (piece.effects.length === 0) return direct && piece.attacks(pieceContext, from, target);
    let attacks = () => direct && piece.attacks(pieceContext, from, target);
    for (const effect of piece.effects) {
      const rule = this.pieceEffect(effect);
      if (rule.preventsCapture) return false;
      const modifyAttacks = rule.attacks?.bind(rule);
      if (modifyAttacks) {
        const next = attacks;
        attacks = () => modifyAttacks(effect, pieceContext, piece, from, target, next);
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
