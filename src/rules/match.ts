import { Board, castleLayout, copyRuleData, opponent, rotateSquare, squares } from './board.ts';
import { standardRules } from './cards.ts';
import { createPiece, Piece } from './pieces/index.ts';
import type { PieceState } from './pieces/index.ts';
import type { CardPlan, Rules } from './rules.ts';
import type {
  Action, BoardChanges, CardAction, CastleSide, CastlingRights, Color, EffectRemoval, GameStatus, Hands, PieceKind, PiecePlan,
  ScheduledEffect, Square, TerrainChanges,
} from './types.ts';

export interface GameState {
  readonly board: Board;
  readonly turn: Color;
  readonly ply: number;
  readonly hands: Hands;
  readonly playerEffects: Readonly<Record<Color, readonly string[]>>;
  readonly effectRemovals: readonly EffectRemoval[];
  readonly castling: CastlingRights;
  readonly enPassant: Square | null;
  readonly scheduledEffects: readonly ScheduledEffect[];
  readonly rules: Rules;
}

export type PieceSetup = Readonly<Omit<PieceState, 'id'> & { kind: PieceKind; id?: string }>;
type InitialPieces = Readonly<Partial<Record<Square, Piece | PieceSetup>>>;
type PositionOptions = {
  turn?: Color;
  hands?: Partial<Hands>;
  castling?: Partial<CastlingRights>;
  rules?: Rules;
  terrain?: TerrainChanges;
  extraTiles?: readonly Square[];
};

const castleSides = ['kingSide', 'queenSide'] as const;
const backRank = ['rook', 'knight', 'bishop', 'queen', 'king', 'bishop', 'knight', 'rook'] as const;

export function createPosition(pieces: InitialPieces, options: PositionOptions = {}): GameState {
  const changes: Partial<Record<Square, Piece>> = {};
  for (const [key, setup] of Object.entries(pieces)) {
    if (!setup) continue;
    const square = key as Square;
    changes[square] = setup instanceof Piece
      ? setup
      : createPiece(setup.kind, { ...setup, id: setup.id ?? 'piece-' + square });
  }
  const initialBoard = Board.empty().withTiles(options.extraTiles ?? []).withChanges(changes);
  const board = options.terrain ? initialBoard.withTerrain(options.terrain) : initialBoard;
  const rules = options.rules ?? standardRules;
  const hands = {
    white: Object.freeze([...(options.hands?.white ?? [])]),
    black: Object.freeze([...(options.hands?.black ?? [])]),
  };
  for (const card of [...hands.white, ...hands.black]) rules.card(card);
  return Object.freeze({
    board,
    turn: options.turn ?? 'white',
    ply: 0,
    enPassant: null,
    hands: Object.freeze(hands),
    playerEffects: Object.freeze({ white: Object.freeze([]), black: Object.freeze([]) }),
    effectRemovals: Object.freeze([]),
    castling: castlingRights(board, board, {
      white: options.castling?.white ?? [],
      black: options.castling?.black ?? [],
    }),
    rules,
    scheduledEffects: Object.freeze([]),
  });
}

export function createGame(hands: Partial<Hands> = {}, rules: Rules = standardRules, terrain?: TerrainChanges): GameState {
  const pieces: Partial<Record<Square, PieceSetup>> = {};
  for (let file = 0; file < 8; file++) {
    pieces[squares[file]] = { color: 'white', kind: backRank[file] };
    pieces[squares[file + 8]] = { color: 'white', kind: 'pawn' };
    pieces[squares[file + 48]] = { color: 'black', kind: 'pawn' };
    pieces[squares[file + 56]] = { color: 'black', kind: backRank[file] };
  }
  return createPosition(pieces, { hands, rules, terrain, castling: { white: castleSides, black: castleSides } });
}

export function pieceAt(state: GameState, square: Square): Piece | null {
  return state.board.at(square);
}

export function isInCheck(state: GameState, color: Color = state.turn): boolean {
  return checkedKingSquares(state, color).length > 0;
}

export function checkedKingSquares(state: GameState, color: Color = state.turn): Square[] {
  return state.rules.checkedKingSquares(state.rules.context(state.board, state.castling, state.enPassant), color);
}

function castlingRights(previous: Board, board: Board, rights: CastlingRights): CastlingRights {
  const forColor = (color: Color): readonly CastleSide[] => Object.freeze(rights[color].filter(side => {
    const layout = castleLayout(color, side);
    const king = rotateSquare(layout.king, previous.orientation);
    const rook = rotateSquare(layout.rook, previous.orientation);
    const nextKing = board.at(king);
    const nextRook = board.at(rook);
    return nextKing?.kind === 'king' && nextKing.color === color && nextKing.id === previous.at(king)?.id
      && nextRook?.kind === 'rook' && nextRook.color === color && nextRook.id === previous.at(rook)?.id;
  }));
  return Object.freeze({ white: forColor('white'), black: forColor('black') });
}

type Plan = PiecePlan | (Pick<CardPlan, 'changes' | 'terrain' | 'addTiles' | 'grantPlayerEffect' | 'schedule'> & { action: CardAction });

function* candidatePlans(state: GameState, requested?: Action): IterableIterator<Plan> {
  const { board, turn, rules, castling, enPassant } = state;
  if (requested?.type !== 'playCard') {
    const context = rules.context(board, castling, enPassant);
    if (requested) {
      const piece = board.at(requested.from);
      if (piece?.color === turn) yield* rules.moves(context, piece, requested.from);
    } else {
      for (const [from, piece] of board.entries()) {
        if (piece.color === turn) yield* rules.moves(context, piece, from);
      }
    }
  }
  if (!requested || requested.type === 'playCard') {
    for (const card of new Set(state.hands[turn])) {
      if (requested && requested.card !== card) continue;
      for (const { target, choices, ...plan } of rules.card(card).plans(state)) {
        const action: CardAction = {
          type: 'playCard', card, ...(target ? { target } : {}), ...(choices ? { choices } : {}),
        };
        yield { ...plan, action };
      }
    }
  }
}

function sameList<T>(expected: readonly T[], actual: readonly T[]): boolean {
  return Array.isArray(actual) && expected.length === actual.length
    && expected.every((value, index) => value === actual[index]);
}

function sameCardChoices(expected: CardAction, actual: CardAction, rules: Rules): boolean {
  const expectedChoices = expected.choices ?? [];
  const actualChoices = actual.choices ?? [];
  if (!rules.card(expected.card).unorderedChoices) return sameList(expectedChoices, actualChoices);
  return Array.isArray(actualChoices) && actualChoices.length === expectedChoices.length
    && expectedChoices.every(choice => actualChoices.includes(choice));
}

function sameAction(expected: Action, actual: Action, rules: Rules): boolean {
  switch (expected.type) {
    case 'move':
      return actual.type === 'move' && expected.from === actual.from
        && expected.to === actual.to && expected.promotion === actual.promotion;
    case 'jump':
      return actual.type === 'jump' && expected.from === actual.from && sameList(expected.path, actual.path);
    case 'playCard':
      return actual.type === 'playCard' && expected.card === actual.card && expected.target === actual.target
        && sameCardChoices(expected, actual, rules);
  }
}

type ResolvedPlan = Pick<GameState, 'board' | 'castling' | 'enPassant' | 'scheduledEffects'> & {
  action: Action;
  enPassantCapture: boolean;
  grantPlayerEffect?: string;
};

function applyChanges(board: Board, changes: BoardChanges, turnPieceId?: string): Board {
  return turnPieceId !== undefined || Object.keys(changes).length
    ? board.withChanges(changes, turnPieceId)
    : board;
}

function schedule(state: GameState, entry: ScheduledEffect): ScheduledEffect {
  if (!Number.isSafeInteger(entry.afterPly) || entry.afterPly <= state.ply) {
    throw new Error('Scheduled effects require a future completed ply');
  }
  state.rules.scheduledEffect(entry.kind);
  return Object.freeze({
    kind: entry.kind,
    afterPly: entry.afterPly,
    ...(entry.data !== undefined ? { data: copyRuleData(entry.data) } : {}),
  });
}

function resolve(state: GameState, plan: Plan): ResolvedPlan | undefined {
  const layout = 'addTiles' in plan && plan.addTiles ? state.board.withTiles(plan.addTiles) : state.board;
  const turnPieceId = plan.action.type === 'playCard' ? undefined : state.board.at(plan.action.from)?.id;
  let board = applyChanges(layout, plan.changes, turnPieceId);
  if ('terrain' in plan && plan.terrain) board = board.withTerrain(plan.terrain);
  let castling = castlingRights(state.board, board, state.castling);
  let enPassant = 'enPassant' in plan ? plan.enPassant ?? null : null;
  let rotation = 0;
  let scheduledEffects = state.scheduledEffects;

  const added = 'schedule' in plan ? plan.schedule : undefined;
  if (added?.length) scheduledEffects = [...scheduledEffects, ...added.map(effect => schedule(state, effect))];
  if (scheduledEffects.length) {
    const remaining: ScheduledEffect[] = [];
    for (const effect of scheduledEffects) {
      if (effect.afterPly > state.ply + 1) {
        remaining.push(effect);
        continue;
      }
      const result = state.rules.scheduledEffect(effect.kind)(effect, board);
      if ('clockwiseQuarterTurns' in result) {
        rotation += result.clockwiseQuarterTurns;
        continue;
      }
      const nextBoard = applyChanges(board, result);
      castling = castlingRights(board, nextBoard, castling);
      board = nextBoard;
    }
    scheduledEffects = Object.freeze(remaining);
  }

  if (rotation) {
    board = board.rotated(rotation);
    enPassant = null;
  }
  if (plan.action.type !== 'playCard') {
    if (!board.kingSquares(state.turn).length) return;
    // A defeated opponent has no turn in which to capture an exposed king.
    if (board.kingSquares(opponent(state.turn)).length
      && !state.rules.hasSafeKing(state.rules.context(board, castling, enPassant), state.turn)) return;
  }
  return {
    board, castling, enPassant, scheduledEffects, action: plan.action,
    enPassantCapture: 'enPassantCapture' in plan && plan.enPassantCapture === true,
    ...('grantPlayerEffect' in plan ? { grantPlayerEffect: plan.grantPlayerEffect } : {}),
  };
}

function* legalPlans(state: GameState, requested?: Action): IterableIterator<ResolvedPlan> {
  if (!state.board.kingSquares('white').length || !state.board.kingSquares('black').length) return;
  for (const plan of candidatePlans(state, requested)) {
    if (requested && !sameAction(plan.action, requested, state.rules)) continue;
    const resolved = resolve(state, plan);
    if (resolved) yield resolved;
  }
}

export function legalActions(state: GameState): Action[] {
  return Array.from(legalPlans(state), plan => plan.action);
}

export function applyAction(state: GameState, action: Action, random: () => number = Math.random): GameState {
  if (action) {
    for (const { action: accepted, enPassantCapture, grantPlayerEffect, ...next } of legalPlans(state, action)) {
      let hands = state.hands;
      let playerEffects = state.playerEffects;
      if (accepted.type === 'playCard') {
        const hand = [...state.hands[state.turn]];
        hand.splice(hand.indexOf(accepted.card), 1);
        hands = Object.freeze({ ...hands, [state.turn]: Object.freeze(hand) });
      }
      if (grantPlayerEffect && !playerEffects[state.turn].includes(grantPlayerEffect)) {
        state.rules.playerEffect(grantPlayerEffect);
        playerEffects = Object.freeze({
          ...playerEffects, [state.turn]: Object.freeze([...playerEffects[state.turn], grantPlayerEffect]),
        });
      }
      let { board, castling } = next;
      const effectRemovals: EffectRemoval[] = [];
      if (enPassantCapture) {
        // Only a committed capture can trigger a player effect or consume randomness.
        for (const name of state.playerEffects[state.turn]) {
          const changes = state.rules.playerEffect(name).afterEnPassant(board, state.turn, random);
          const updated = applyChanges(board, changes);
          for (const key of Object.keys(changes)) {
            const square = key as Square;
            const piece = board.at(square);
            if (piece && !updated.squareOf(piece.id)) effectRemovals.push(Object.freeze({ effect: name, square, piece }));
          }
          castling = castlingRights(board, updated, castling);
          board = updated;
        }
      }
      return Object.freeze({
        ...next, board, castling, hands, playerEffects, effectRemovals: Object.freeze(effectRemovals),
        rules: state.rules, turn: opponent(state.turn), ply: state.ply + 1,
      });
    }
  }
  throw new Error('Illegal action for ' + state.turn);
}

export function gameStatus(state: GameState): GameStatus {
  const whiteAlive = state.board.kingSquares('white').length > 0;
  const blackAlive = state.board.kingSquares('black').length > 0;
  if (!whiteAlive && !blackAlive) return { type: 'draw', reason: 'mutualElimination' };
  if (!whiteAlive || !blackAlive) return { type: 'checkmate', winner: whiteAlive ? 'white' : 'black' };
  if (legalPlans(state).next().done) return { type: 'stalemate' };
  return { type: 'playing', inCheck: isInCheck(state) };
}
