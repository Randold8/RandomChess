import { Board, castleLayout, copyRuleData, forward, opponent, rotateSquare, squareCoordinates, squares } from './board.ts';
import { boardRotationCard, charlieHorseCard, charlieHorseCasters, darkBargainCard, standardRules } from './cards.ts';
import { timewayAidCard } from './timeway.ts';
import { chessdleCard } from './chessdle.ts';
import { createPiece, Piece, YellowKing } from './pieces/index.ts';
import type { PieceState } from './pieces/index.ts';
import { promotePawn, promotionKinds } from './pieces/pawn.ts';
import type { CardPlan, Rules } from './rules.ts';
import { spillCapturedPawns, trenchcoatPawns } from './trenchcoat.ts';
import type {
  Action, BoardChanges, CardAction, CastleSide, CastlingRights, Color, EffectBurst, EffectMove, EffectRemoval, GameStatus, GraveyardSpend, Graveyards, Hands, PassAction, PieceColor, PieceKind, PiecePlan, PromoteAction,
  Movement, Promotion, ResolveChessdleAction, RotationDirection, ScheduledEffect, Square, StartRotationAction, TerrainChanges,
} from './types.ts';

export type PendingChessdle = Readonly<{ sequence: number; targetId: string }>;
type PendingYellowKing = Readonly<{ id: string; caster: Color }>;

export interface GameState {
  readonly board: Board;
  readonly turn: Color;
  readonly ply: number;
  readonly sequence: number;
  readonly pendingPromotions: readonly string[];
  readonly chessdle: PendingChessdle | null;
  readonly pendingCharlieHorses?: Readonly<{ yellowCheckmateIfStuck: boolean }>;
  readonly pendingYellowKings: readonly PendingYellowKing[];
  readonly restingYellowKings: readonly string[];
  readonly yellowWon: boolean;
  readonly checkmateWinner: PieceColor | null;
  readonly cardEscape: boolean;
  readonly hands: Hands;
  readonly graveyards: Graveyards;
  readonly playerEffects: Readonly<Record<Color, readonly string[]>>;
  readonly effectRemovals: readonly EffectRemoval[];
  readonly effectMoves: readonly EffectMove[];
  readonly effectBursts: readonly EffectBurst[];
  readonly castling: CastlingRights;
  readonly enPassant: Square | null;
  readonly scheduledEffects: readonly ScheduledEffect[];
  readonly rotationStartedPly?: number;
  readonly rules: Rules;
}

export type PieceSetup = Readonly<Omit<PieceState, 'id'> & { kind: PieceKind; id?: string }>;
type InitialPieces = Readonly<Partial<Record<Square, Piece | PieceSetup>>>;
type PositionOptions = {
  turn?: Color;
  hands?: Partial<Hands>;
  playerEffects?: Partial<Record<Color, readonly string[]>>;
  castling?: Partial<CastlingRights>;
  rules?: Rules;
  terrain?: TerrainChanges;
  extraTiles?: readonly Square[];
};

const castleSides = ['kingSide', 'queenSide'] as const;
const backRank = ['rook', 'knight', 'bishop', 'queen', 'king', 'bishop', 'knight', 'rook'] as const;
const emptyGraveyard = Object.freeze(Object.create(null));
const emptyGraveyards: Graveyards = Object.freeze({ white: emptyGraveyard, black: emptyGraveyard });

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
  const playerEffects = {
    white: Object.freeze([...(options.playerEffects?.white ?? [])]),
    black: Object.freeze([...(options.playerEffects?.black ?? [])]),
  };
  for (const effect of [...playerEffects.white, ...playerEffects.black]) rules.playerEffect(effect);
  return Object.freeze({
    board,
    turn: options.turn ?? 'white',
    ply: 0,
    sequence: 0,
    pendingPromotions: Object.freeze([]),
    chessdle: null,
    pendingYellowKings: Object.freeze([]),
    restingYellowKings: Object.freeze([]),
    yellowWon: false,
    checkmateWinner: null,
    cardEscape: false,
    enPassant: null,
    hands: Object.freeze(hands),
    graveyards: emptyGraveyards,
    playerEffects: Object.freeze(playerEffects),
    effectRemovals: Object.freeze([]),
    effectMoves: Object.freeze([]),
    effectBursts: Object.freeze([]),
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
  return state.rules.checkedKingSquares(state.rules.context(state.board, state.castling, state.enPassant, state.playerEffects), color);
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

type TurnAction = Exclude<Action, PromoteAction | ResolveChessdleAction | StartRotationAction>;
type Plan = PiecePlan | (Omit<CardPlan, 'target' | 'choices' | 'summon'> & { action: CardAction })
  | { action: PassAction; changes: BoardChanges };

function* piecePlans(state: GameState, from?: Square): IterableIterator<PiecePlan> {
  const { board, turn, rules, castling, enPassant, playerEffects } = state;
  const context = rules.context(board, castling, enPassant, playerEffects);
  if (from) {
    const piece = board.at(from);
    if (piece?.color === turn) yield* rules.moves(context, piece, from);
    return;
  }
  for (const [square, piece] of board.entries()) {
    if (piece.color === turn) yield* rules.moves(context, piece, square);
  }
}

function* candidatePlans(state: GameState, requested?: Exclude<TurnAction, PassAction>): IterableIterator<Plan> {
  const { turn, rules } = state;
  if (requested?.type !== 'playCard') yield* piecePlans(state, requested?.from);
  if (!requested || requested.type === 'playCard') {
    for (const card of new Set(state.hands[turn])) {
      if (requested && requested.card !== card) continue;
      for (const { target, choices, summon, ...plan } of rules.card(card).plans(state, requested)) {
        const action: CardAction = {
          type: 'playCard', card, ...(target ? { target } : {}), ...(choices ? { choices } : {}),
          ...(summon ? { summon } : {}),
          ...(plan.controlledMove ? { move: plan.controlledMove.action } : {}),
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

function sameAction(expected: TurnAction, actual: TurnAction, rules: Rules): boolean {
  if (expected.endRotation !== actual.endRotation) return false;
  switch (expected.type) {
    case 'pass':
      return actual.type === 'pass';
    case 'move':
    case 'jump':
      return (actual.type === 'move' || actual.type === 'jump') && sameMovement(expected, actual);
    case 'playCard':
      return actual.type === 'playCard' && expected.card === actual.card && expected.target === actual.target
        && expected.summon === actual.summon && sameCardChoices(expected, actual, rules) && sameMovement(expected.move, actual.move);
  }
}

const rotationDirections = [-1, 1] as const;

function ownsCircus(state: GameState): boolean {
  return state.scheduledEffects.some(effect => effect.kind === boardRotationCard && effect.data === state.turn
    && effect.afterPly > state.ply);
}

function needsStartRotation(state: GameState): boolean {
  return state.rotationStartedPly !== state.ply && ownsCircus(state);
}

function afterStartRotation(state: GameState, direction: RotationDirection): GameState {
  return {
    ...state,
    board: state.board.rotated(direction),
    enPassant: null,
    rotationStartedPly: state.ply,
  };
}

function* endRotationPlans(state: GameState, plan: Plan): IterableIterator<Plan> {
  if (!ownsCircus(state) && !(plan.action.type === 'playCard' && plan.action.card === boardRotationCard)) {
    yield plan;
    return;
  }
  for (const endRotation of rotationDirections) {
    // The plan retains its original coordinates until the selected turn is complete.
    yield { ...plan, action: { ...plan.action, endRotation } } as Plan;
  }
}

export function endRotationChoices(state: GameState, actions: readonly Action[], selected: TurnAction): RotationDirection[] {
  return actions.flatMap(action => {
    if (!('endRotation' in action) || action.endRotation === undefined) return [];
    return sameAction(action, { ...selected, endRotation: action.endRotation }, state.rules) ? [action.endRotation] : [];
  });
}

function sameMovement(expected: Movement | undefined, actual: Movement | undefined): boolean {
  if (!expected) return actual === undefined;
  if (!actual || actual.from !== expected.from || actual.endRotation !== expected.endRotation) return false;
  if (expected.type === 'jump') return actual.type === 'jump' && sameList(expected.path, actual.path);
  return actual.type === 'move' && expected.to === actual.to && expected.step === actual.step && expected.promotion === actual.promotion;
}

type BoardTransition = readonly [before: Board, after: Board, mergedPawnIds?: readonly string[]];
type ResolvedPlan = Pick<GameState, 'board' | 'castling' | 'enPassant' | 'scheduledEffects' | 'effectMoves' | 'effectRemovals' | 'effectBursts'> & {
  action: TurnAction;
  transitions: BoardTransition[];
  chessdleTarget?: string;
  darkBargainKing?: string;
  graveyardSpend?: GraveyardSpend;
  enPassantCapture: boolean;
  moverColor: Color;
  grantPlayerEffect?: string;
  spentPlayerEffects?: readonly string[];
};

function applyChanges(board: Board, changes: BoardChanges, turnPieceId?: string): Board {
  return turnPieceId !== undefined || Object.keys(changes).length
    ? board.withChanges(changes, turnPieceId)
    : board;
}

function applyEffect(board: Board, changes: BoardChanges, effect: string, removals: EffectRemoval[], turnPieceId?: string, mergedPawnIds?: readonly string[]): Board {
  const updated = applyChanges(board, changes, turnPieceId);
  for (const key of Object.keys(changes)) {
    const square = key as Square;
    const piece = board.at(square);
    if (piece && !mergedPawnIds?.includes(piece.id) && !updated.squareOf(piece.id)) removals.push({ effect, square, piece });
  }
  return updated;
}

function dieOnCapture(before: Board, after: Board, mover: Piece | null, changes: BoardChanges, removals: EffectRemoval[]): Board {
  if (!mover?.isZombie || !before.capturesOpponent(changes, mover.color)) return after;
  const square = after.squareOf(mover.id);
  return square === undefined ? after : applyEffect(after, { [square]: null }, 'zombieCapture', removals);
}

function updateGraveyards(state: GameState, transitions: readonly BoardTransition[], spend?: GraveyardSpend): Graveyards {
  const changed: Partial<Record<Color, Record<string, number>>> = {};
  const tally = (color: Color): Record<string, number> => changed[color] ??= Object.assign(Object.create(null), state.graveyards[color]);
  if (spend) {
    const counts = tally(spend.color);
    counts[spend.kind] -= spend.count;
    if (counts[spend.kind] === 0) delete counts[spend.kind];
  }
  for (const [before, after, mergedPawnIds] of transitions) {
    for (const [, piece] of before.entries()) {
      if (piece.color === 'yellow' || after.squareOf(piece.id) !== undefined || mergedPawnIds?.includes(piece.id)) continue;
      const pawns = trenchcoatPawns(piece);
      const count = pawns ? pawns.filter(pawn => after.squareOf(pawn.id) === undefined).length : 1;
      if (!count) continue;
      const kind = pawns ? 'pawn' : piece.kind;
      const counts = tally(piece.color);
      counts[kind] = (counts[kind] ?? 0) + count;
    }
  }
  if (!changed.white && !changed.black) return state.graveyards;
  return Object.freeze({
    white: changed.white ? Object.freeze(changed.white) : state.graveyards.white,
    black: changed.black ? Object.freeze(changed.black) : state.graveyards.black,
  });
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

function hasDueNonRotationEffect(effects: readonly ScheduledEffect[], maxAfterPly: number): boolean {
  return effects.some(effect => effect.afterPly <= maxAfterPly && effect.kind !== boardRotationCard);
}

function nextTurnPromotion(state: GameState) {
  const { board, turn } = state;
  if (!bothPlayersHaveKings(board)) return;
  for (const id of state.pendingPromotions) {
    const square = board.squareOf(id);
    const pawn = square === undefined ? null : board.at(square);
    if (square !== undefined && pawn?.kind === 'pawn' && pawn.color === turn && !pawn.isJailed) return { square, pawn };
  }
}

function hasPendingPromotionFor(board: Board, pendingPromotions: readonly string[], color: Color): boolean {
  return pendingPromotions.some(id => {
    const square = board.squareOf(id);
    const pawn = square === undefined ? null : board.at(square);
    return pawn?.kind === 'pawn' && pawn.color === color && !pawn.isJailed;
  });
}

const threatPromotions: readonly Promotion[] = ['queen', 'knight', 'crownedJumper', 'king'];

function* expandTurnPromotions(state: GameState, kinds: readonly Promotion[] = threatPromotions): IterableIterator<GameState> {
  const pending = nextTurnPromotion(state);
  if (!pending) {
    yield state;
    return;
  }
  const remaining = Object.freeze(state.pendingPromotions.filter(id => id !== pending.pawn.id));
  for (const promotion of kinds) {
    yield* expandTurnPromotions({
      ...state,
      board: state.board.withChanges({ [pending.square]: promotePawn({ ...pending.pawn, color: state.turn }, promotion) }),
      pendingPromotions: remaining,
    }, kinds);
  }
}

function* opponentNonCardOutcomes(state: GameState): IterableIterator<Board> {
  if (needsStartRotation(state)) {
    for (const direction of rotationDirections) yield* opponentNonCardOutcomes(afterStartRotation(state, direction));
    return;
  }
  let hasMove = false;
  for (const piecePlan of piecePlans(state)) for (const plan of endRotationPlans(state, piecePlan)) {
    const resolved = resolve(state, plan, false, false);
    if (!resolved || !resolved.board.kingSquares(state.turn).length) continue;
    hasMove = true;
    yield resolved.board;
  }
  if (!hasMove && hasDueNonRotationEffect(state.scheduledEffects, state.ply + 1)) {
    for (const plan of endRotationPlans(state, { action: { type: 'pass' }, changes: {} })) {
      const passed = resolve(state, plan, false, false);
      if (passed && passed.board.kingSquares(state.turn).length) yield passed.board;
    }
  }
}

function hasSafeKingAfterTurn(
  state: GameState,
  board: Board,
  castling: CastlingRights,
  enPassant: Square | null,
  scheduledEffects: readonly ScheduledEffect[],
  checkFutureThreats: boolean,
): boolean {
  const color = state.turn;
  const context = state.rules.context(board, castling, enPassant, state.playerEffects);
  const checked = new Set(state.rules.checkedKingSquares(context, color));
  const safeSquares = board.kingSquares(color).filter(square => !checked.has(square));
  if (!safeSquares.length) return false;
  const attacker = opponent(color);
  const nextPly = state.ply + 1;
  if (!checkFutureThreats || !hasDueNonRotationEffect(scheduledEffects, nextPly + 1)) {
    return true;
  }
  const survivingIds = new Set(safeSquares.map(square => board.at(square)!.id));
  const nextState: GameState = {
    ...state,
    board,
    castling,
    enPassant,
    scheduledEffects,
    turn: attacker,
    ply: nextPly,
  };
  for (const afterAttacker of opponentNonCardOutcomes(nextState)) {
    for (const id of [...survivingIds]) {
      if (afterAttacker.squareOf(id) === undefined) survivingIds.delete(id);
    }
    if (!survivingIds.size) return false;
  }
  return survivingIds.size > 0;
}

function resolve(
  state: GameState, plan: Plan, trackTransitions: boolean, checkFutureThreats = true, includeDeadlines = trackTransitions,
): ResolvedPlan | undefined {
  const graveyardSpend = 'graveyardSpend' in plan ? plan.graveyardSpend : undefined;
  if (graveyardSpend && (!Number.isSafeInteger(graveyardSpend.count) || graveyardSpend.count <= 0
    || graveyardSpend.count > (state.graveyards[graveyardSpend.color][graveyardSpend.kind] ?? 0))) return;
  const layout = 'addTiles' in plan && plan.addTiles ? state.board.withTiles(plan.addTiles) : state.board;
  const movement = 'controlledMove' in plan ? plan.controlledMove : 'from' in plan.action ? plan as PiecePlan : undefined;
  const mover = movement ? state.board.at(movement.action.from) : null;
  if (mover?.color === 'yellow') return;
  const moverColor = mover?.color ?? state.turn;
  const effectRemovals: EffectRemoval[] = [];
  const transitions: BoardTransition[] = [];
  const track = (before: Board, after: Board, mergedPawnIds?: readonly string[]) => {
    if (trackTransitions && before !== after) transitions.push([before, after, mergedPawnIds]);
    return after;
  };
  const removed = 'removeTiles' in plan ? plan.removeTiles : undefined;
  const changes: BoardChanges = removed?.length
    ? { ...plan.changes, ...Object.fromEntries(removed.map(square => [square, null])) }
    : plan.changes;
  if (plan.action.type === 'playCard' && !layout.allowsLandings(changes)) return;
  if (movement?.intermediate && !layout.allowsLandings(movement.intermediate)) return;
  const intermediate = movement?.intermediate ? applyChanges(layout, movement.intermediate, mover?.id) : layout;
  const mergedPawnIds = 'mergedPawnIds' in plan ? plan.mergedPawnIds : undefined;
  let board = plan.action.type === 'playCard'
    ? applyEffect(intermediate, changes, plan.action.card, effectRemovals, mover?.id, mergedPawnIds)
    : applyChanges(intermediate, changes, mover?.id);
  const captureParticipants = 'captureParticipants' in plan ? plan.captureParticipants : undefined;
  if (movement || captureParticipants?.length) board = spillCapturedPawns(intermediate, board, changes, moverColor);
  if ('terrain' in plan && plan.terrain) board = board.withTerrain(plan.terrain);
  if (removed?.length) board = board.withoutTiles(removed);
  if ('landingRestriction' in plan && plan.landingRestriction) board = board.withLandingRestriction(plan.landingRestriction);
  if ('extendPromotionLine' in plan && plan.extendPromotionLine) board = board.withExtendedPromotionLine(state.turn);
  const spentPlayerEffects: string[] = [];
  if (movement?.castleRookTo) {
    for (const name of state.playerEffects[moverColor]) {
      const effect = state.rules.playerEffect(name);
      if (!effect.afterCastle) continue;
      const changes = effect.afterCastle(board, movement.castleRookTo);
      if (!board.allowsLandings(changes)) continue;
      board = applyChanges(board, changes);
      // Castling hooks are spent only when the whole turn is accepted.
      spentPlayerEffects.push(name);
    }
  }
  if (intermediate !== layout) track(state.board, intermediate);
  track(intermediate !== layout ? intermediate : state.board, board, mergedPawnIds);
  board = track(board, dieOnCapture(state.board, board, mover, changes, effectRemovals));
  if (captureParticipants) {
    for (const square of captureParticipants) {
      board = track(board, dieOnCapture(state.board, board, state.board.at(square), changes, effectRemovals));
    }
  }
  const rights = intermediate === layout ? state.castling : castlingRights(state.board, intermediate, state.castling);
  let castling = castlingRights(state.board, board, rights);
  let enPassant = movement?.enPassant ?? null;
  let rotation = plan.action.endRotation ?? 0;
  let scheduledEffects = state.scheduledEffects;
  const effectMoves: EffectMove[] = [];
  const effectBursts: EffectBurst[] = [];
  const timewayDeadlines: ScheduledEffect[] = [];
  const retriedEffects: ScheduledEffect[] = [];

  function completeEffect(effect: ScheduledEffect) {
    const result = state.rules.scheduledEffect(effect.kind)(effect, board, square => {
      const piece = board.at(square);
      return piece ? state.rules.moves(state.rules.context(board, castling, enPassant, state.playerEffects), piece, square) : [];
    });
    if ('clockwiseQuarterTurns' in result) {
      rotation += result.clockwiseQuarterTurns;
      return;
    }
    if ('retry' in result) {
      retriedEffects.push(Object.freeze({ ...effect, afterPly: state.ply + 2 }));
      return;
    }
    const changes = 'changes' in result ? result.changes : result;
    if (!board.allowsLandings(changes, 'releasedPrisoner' in result ? result.releasedPrisoner : undefined)) return;
    if ('move' in result) effectMoves.push(Object.freeze({ ...result.move, effect: effect.kind, before: board }));
    const striker = 'move' in result ? board.at(result.move.from) : null;
    const updated = applyEffect(board, changes, effect.kind, effectRemovals);
    const moved = striker ? spillCapturedPawns(board, updated, changes, striker.color) : updated;
    if (!('returnPiece' in result)) track(board, moved);
    if ('blast' in result) effectBursts.push(Object.freeze({ effect: effect.kind, center: result.blast, before: board, after: moved }));
    const nextBoard = track(moved, dieOnCapture(board, moved, striker, changes, effectRemovals));
    castling = castlingRights(board, nextBoard, castling);
    board = nextBoard;
  }

  const added = 'schedule' in plan ? plan.schedule : undefined;
  if (added?.length) scheduledEffects = [...scheduledEffects, ...added.map(effect => schedule(state, effect))];
  if (scheduledEffects.length) {
    const remaining: ScheduledEffect[] = [];
    for (const effect of scheduledEffects) {
      if (effect.afterPly > state.ply + 1) remaining.push(effect);
      else if (effect.kind === timewayAidCard) timewayDeadlines.push(effect);
      else completeEffect(effect);
    }
    scheduledEffects = Object.freeze([...remaining, ...retriedEffects]);
  }

  const beforeRotationRemovals = effectRemovals.length;
  if (rotation) {
    board = board.rotated(rotation);
    enPassant = null;
  }
  if ('from' in plan.action) {
    if (!board.kingSquares(state.turn).length) return;
    // A defeated opponent has no turn in which to capture an exposed king.
    if (board.kingSquares(opponent(state.turn)).length
      && !hasSafeKingAfterTurn(state, board, castling, enPassant, scheduledEffects, checkFutureThreats)) return;
  }
  // The deadline follows the move. An explosion cannot invalidate the move that reached it.
  if (includeDeadlines && bothPlayersHaveKings(board)) for (const effect of timewayDeadlines) completeEffect(effect);
  return {
    board, castling, enPassant, scheduledEffects, action: plan.action, transitions,
    effectMoves: Object.freeze(effectMoves),
    effectBursts: Object.freeze(effectBursts),
    effectRemovals: rotation ? effectRemovals.map((event, index) => index < beforeRotationRemovals
      ? { ...event, square: rotateSquare(event.square, rotation) } : event) : effectRemovals,
    enPassantCapture: movement?.enPassantCapture === true, moverColor,
    ...(spentPlayerEffects.length ? { spentPlayerEffects } : {}),
    ...('grantPlayerEffect' in plan ? { grantPlayerEffect: plan.grantPlayerEffect } : {}),
    ...('chessdleTarget' in plan ? { chessdleTarget: plan.chessdleTarget } : {}),
    ...('darkBargainKing' in plan ? { darkBargainKing: plan.darkBargainKing } : {}),
    ...(graveyardSpend ? { graveyardSpend } : {}),
  };
}

function bothPlayersHaveKings(board: Board): boolean {
  return board.kingSquares('white').length > 0 && board.kingSquares('black').length > 0;
}

function* legalPlans(state: GameState, requested?: TurnAction): IterableIterator<ResolvedPlan> {
  if (gameStatus(state).type !== 'playing') return;
  const requestedPlay = requested?.type === 'pass' ? undefined : requested;
  let found = false;
  for (const base of candidatePlans(state, requestedPlay)) for (const plan of endRotationPlans(state, base)) {
    if (requestedPlay && !sameAction(plan.action, requestedPlay, state.rules)) continue;
    const resolved = resolve(state, plan, requestedPlay !== undefined);
    if (!resolved) continue;
    if (requested?.type === 'pass') return;
    found = true;
    yield resolved;
  }
  if (found || requestedPlay || state.cardEscape) return;
  for (const plan of endRotationPlans(state, { action: { type: 'pass' }, changes: {} })) {
    if (requested && !sameAction(plan.action, requested, state.rules)) continue;
    const pass = resolve(state, plan, requested !== undefined);
    if (pass) yield pass;
  }
}

function promotionQueue(board: Board, previous: readonly string[], transitions: readonly BoardTransition[]): readonly string[] {
  if (!previous.length && !transitions.length) return previous;
  const eligible = new Set(previous);
  // A pawn keeps an earned promotion if a later effect moves it again before its turn.
  for (const [before, after] of transitions) {
    for (const [square, piece] of after.entries()) {
      if (piece.kind !== 'pawn' || piece.color === 'yellow' || piece.isJailed || !after.isPromotionTile(square, piece.color)) continue;
      const from = before.squareOf(piece.id);
      if (from !== undefined && (from !== square || before.at(from)?.color !== piece.color || !before.isPromotionTile(square, piece.color))) eligible.add(piece.id);
    }
  }
  return Object.freeze([...eligible].filter(id => {
    const square = board.squareOf(id);
    return square !== undefined && board.at(square)?.kind === 'pawn';
  }));
}

function nextPromotion(state: GameState) {
  if (gameStatus(state).type !== 'playing') return;
  return nextTurnPromotion(state);
}

export function legalActions(state: GameState): Action[] {
  if (state.chessdle) return [];
  if (needsStartRotation(state) && gameStatus(state).type === 'playing') {
    return rotationDirections.map(direction => ({ type: 'rotateBoard', direction }));
  }
  const pending = nextPromotion(state);
  if (pending) return promotionKinds.map(promotion => ({ type: 'promote', square: pending.square, promotion }));
  return Array.from(legalPlans(state), plan => plan.action);
}

export function legalPieceMovesFrom(state: GameState, from: Square): Movement[] {
  const piece = state.board.at(from);
  if (!piece || piece.color === 'yellow' || gameStatus(state).type !== 'playing') return [];
  const position = piece.color === state.turn ? state : { ...state, turn: piece.color, enPassant: null };
  return Array.from(piecePlans(position, from)).flatMap(plan =>
    Array.from(endRotationPlans(position, plan)).some(choice => resolve(position, choice, false)) ? [plan.action] : []);
}

function legalPieceMoveCount(state: GameState): number {
  let count = 0;
  for (const plan of piecePlans(state)) {
    if (Array.from(endRotationPlans(state, plan)).some(choice => resolve(state, choice, false))) count++;
  }
  return count;
}

function yellowTarget(board: Board, caster: Color): Color | undefined {
  const material = { white: 0, black: 0 };
  const baseKingSeen = { white: false, black: false };
  for (const [, piece] of board.entries()) {
    const { color, kind } = piece;
    if (color === 'yellow') continue;
    // The first king is part of either side's baseline. Extra kings still count as material.
    if (kind === 'king' && !baseKingSeen[color]) {
      baseKingSeen[color] = true;
      continue;
    }
    material[color] += piece.materialValue;
  }
  if (material.white <= 10 && material.black <= 10) return;
  const other = opponent(caster);
  return material[other] - material[caster] >= 5 ? other : caster;
}

function hasNoPublicPieceEscape(state: GameState, turn: Color): boolean {
  const enPassant = turn === state.turn ? state.enPassant : null;
  const checked = !state.rules.hasSafeKing(state.rules.context(state.board, state.castling, enPassant, state.playerEffects), turn);
  return checked && legalPieceMoveCount({ ...state, turn, enPassant }) === 0;
}

function yellowMove(state: GameState, king: YellowKing, from: Square) {
  let best: { to: Square; board: Board; castling: CastlingRights; matePriority: number; score: number } | undefined;
  const target = yellowTarget(state.board, king.caster);
  const context = state.rules.context(state.board, state.castling, state.enPassant, state.playerEffects);
  const alreadyTrapped = {
    white: hasNoPublicPieceEscape(state, 'white'),
    black: hasNoPublicPieceEscape(state, 'black'),
  };
  for (const { action, changes } of king.moves(context, from)) {
    if (action.type !== 'move' || state.board.at(action.to)?.isJailed) continue;
    const moved = state.board.withChanges(changes, king.id);
    const board = spillCapturedPawns(state.board, moved, changes, king.color);
    const castling = castlingRights(state.board, board, state.castling);
    const captured = state.board.at(action.to);
    let matePriority = 0;
    let score = 0;
    if (captured?.isKing && captured.color !== 'yellow' && !board.kingSquares(captured.color).length) {
      matePriority = captured.color === target ? 2 : 1;
    } else {
      // Only public piece moves are scored, so each client can replay the same choice.
      for (const turn of ['white', 'black'] as const) {
        const enPassant = turn === state.turn ? state.enPassant : null;
        const scored = target === undefined || turn === target;
        const checked = !state.rules.hasSafeKing(state.rules.context(board, castling, enPassant, state.playerEffects), turn);
        if (!scored && !checked) continue;
        const moves = legalPieceMoveCount({ ...state, board, castling, enPassant, turn });
        if (scored) score += moves;
        if (!alreadyTrapped[turn] && checked && moves === 0) {
          matePriority = Math.max(matePriority, turn === target ? 2 : 1);
        }
      }
    }
    if (!best || matePriority > best.matePriority || (matePriority === best.matePriority && score < best.score)) {
      best = { to: action.to, board, castling, matePriority, score };
    }
  }
  return best;
}

function yellowSpawnSquare(board: Board, caster: Color): Square | undefined {
  const direction = forward(caster);
  // Prefer the central rank just inside enemy territory, then its outermost files.
  return board.tiles.filter(square => !board.at(square)).map(square => {
    const [file, rank] = squareCoordinates(square);
    return { square, distance: Math.abs(rank - 3.5), depth: rank * direction, edge: Math.abs(file - 3.5), side: file * direction };
  }).sort((a, b) => a.distance - b.distance || b.depth - a.depth || b.edge - a.edge || b.side - a.side)[0]?.square;
}

function advanceYellowKings(state: GameState, caster: Color, transitions: BoardTransition[], removals: EffectRemoval[]) {
  let { board, castling } = state;
  let capturedLastKing = false;
  let acted = false;
  const effectMoves = [...state.effectMoves];
  const restingYellowKings = new Set(state.restingYellowKings);
  for (const from of board.kingSquares('yellow')) {
    if (!bothPlayersHaveKings(board)) break;
    const king = board.at(from);
    if (!(king instanceof YellowKing) || king.caster !== caster) continue;
    if (restingYellowKings.delete(king.id)) continue;
    restingYellowKings.add(king.id);
    const move = yellowMove({ ...state, board, castling }, king, from);
    if (!move) continue;
    acted = true;
    const capture = board.at(move.to);
    if (capture) removals.push({ effect: darkBargainCard, square: move.to, piece: capture });
    transitions.push([board, move.board]);
    effectMoves.push(Object.freeze({ effect: darkBargainCard, from, to: move.to, before: board }));
    ({ board, castling } = move);
    if (!bothPlayersHaveKings(board)) {
      capturedLastKing = true;
      break;
    }
  }

  const pendingYellowKings: PendingYellowKing[] = [];
  for (const arrival of state.pendingYellowKings) {
    const square = arrival.caster === state.turn && !capturedLastKing && bothPlayersHaveKings(board)
      ? yellowSpawnSquare(board, arrival.caster) : undefined;
    if (!square) {
      pendingYellowKings.push(arrival);
      continue;
    }
    acted = true;
    board = board.withChanges({ [square]: new YellowKing(arrival.id, arrival.caster) });
  }
  return {
    board, castling, capturedLastKing, acted, pendingYellowKings: Object.freeze(pendingYellowKings),
    restingYellowKings: Object.freeze([...restingYellowKings]), effectMoves: Object.freeze(effectMoves),
  };
}

function canOpponentEliminateAllKings(state: GameState, victim: Color): boolean {
  const victimKings = state.board.kingSquares(victim);
  if (!victimKings.length) return true;
  const attacker = opponent(victim);
  const attackerState = state.turn === attacker ? state : { ...state, turn: attacker, enPassant: null };
  const attackerKings = attackerState.board.kingSquares(attacker);
  if (!attackerKings.length) return false;
  if (victimKings.length === 1
    && !ownsCircus(attackerState)
    && !attackerState.scheduledEffects.some(effect => effect.afterPly <= attackerState.ply + 1)
    && !(attackerKings.length === 1 && attackerState.board.at(attackerKings[0])?.isZombie)) {
    return attackerState.rules.isSquareAttacked(
      attackerState.rules.context(attackerState.board, attackerState.castling, attackerState.enPassant, attackerState.playerEffects),
      victimKings[0],
      attacker,
    );
  }
  for (const afterBoard of opponentNonCardOutcomes(attackerState)) {
    if (!afterBoard.kingSquares(victim).length) return true;
  }
  return false;
}

function isExposedToYellowAfterOwnTurn(
  state: GameState,
  actor: Color,
  stationaryYellowSquares: ReadonlySet<Square>,
): boolean {
  const kings = state.board.kingSquares(actor);
  if (kings.length !== 1) return false;
  const [kingSquare] = kings;
  const context = state.rules.context(state.board, state.castling, state.enPassant, state.playerEffects);
  return state.board.kingSquares('yellow').some(from => {
    if (!stationaryYellowSquares.has(from)) return false;
    const yellow = state.board.at(from);
    return yellow !== null && state.rules.attacks(context, yellow, from, kingSquare);
  });
}

function legalCharlieHorsePlans(state: GameState, knight: Piece<Color>, from: Square): PiecePlan[] {
  const knightColor = knight.color;
  const context = state.rules.context(state.board, state.castling, null, state.playerEffects);
  const plans: PiecePlan[] = [];
  for (const plan of state.rules.moves(context, knight, from)) {
    if (plan.action.type !== 'move') continue;
    const updated = applyChanges(state.board, plan.changes, knight.id);
    const moved = spillCapturedPawns(state.board, updated, plan.changes, knight.color);
    const afterMove = dieOnCapture(state.board, moved, knight, plan.changes, []);
    if (!afterMove.kingSquares(knightColor).length) continue;
    if (afterMove.kingSquares(opponent(knightColor)).length > 0) {
      const nextCastling = castlingRights(state.board, afterMove, state.castling);
      const checkPly = knightColor === state.turn ? state.ply : state.ply - 1;
      if (!hasSafeKingAfterTurn(
        { ...state, turn: knightColor, ply: checkPly },
        afterMove,
        nextCastling,
        null,
        state.scheduledEffects,
        true,
      )) continue;
    }
    plans.push(plan);
  }
  return plans;
}

function advanceCharlieHorses(state: GameState, random: () => number): GameState {
  const knightIds: string[] = [];
  for (const [, piece] of state.board.entries()) {
    if (charlieHorseCasters(piece).includes(state.turn)) knightIds.push(piece.id);
  }
  if (!knightIds.length) return state;

  let { board, castling } = state;
  const effectMoves = [...state.effectMoves];
  const effectRemovals = [...state.effectRemovals];
  const transitions: BoardTransition[] = [];
  for (const id of knightIds) {
    if (!bothPlayersHaveKings(board)) break;
    const from = board.squareOf(id);
    const knight = from !== undefined ? board.at(from) : null;
    if (!from || !knight || knight.kind !== 'knight' || knight.color === 'yellow') continue;
    const candidates = legalCharlieHorsePlans({ ...state, board, castling }, knight as Piece<Color>, from);
    if (!candidates.length) continue;
    const chosen = candidates[Math.floor(random() * candidates.length)];
    if (chosen.action.type !== 'move') continue;
    effectMoves.push(Object.freeze({ effect: charlieHorseCard, from, to: chosen.action.to, before: board }));
    const updated = applyEffect(board, chosen.changes, charlieHorseCard, effectRemovals, knight.id);
    const moved = spillCapturedPawns(board, updated, chosen.changes, knight.color);
    if (moved !== board) transitions.push([board, moved]);
    const afterZombie = dieOnCapture(board, moved, knight, chosen.changes, effectRemovals);
    if (afterZombie !== moved) transitions.push([moved, afterZombie]);
    castling = castlingRights(board, afterZombie, castling);
    board = afterZombie;
  }
  if (board === state.board) return state;
  return Object.freeze({
    ...state,
    board,
    castling,
    effectMoves: Object.freeze(effectMoves),
    effectRemovals: Object.freeze(effectRemovals.map(event => Object.freeze(event))),
    pendingPromotions: promotionQueue(board, state.pendingPromotions, transitions),
    graveyards: updateGraveyards(state, transitions),
  });
}

function startTurn(state: GameState, random: () => number, beforeYellow?: GameState): GameState {
  if (state.chessdle || state.checkmateWinner || state.yellowWon || !bothPlayersHaveKings(state.board)) return state;
  const yellowCheckmateIfStuck = () => Boolean(state.pendingCharlieHorses?.yellowCheckmateIfStuck
    || (beforeYellow && !hasSurvivingTurn(state) && hasSurvivingTurn(beforeYellow)));
  if (needsStartRotation(state)) {
    return yellowCheckmateIfStuck()
      ? Object.freeze({ ...state, pendingCharlieHorses: Object.freeze({ yellowCheckmateIfStuck: true }) }) : state;
  }
  if (nextTurnPromotion(state)) {
    for (const [, piece] of state.board.entries()) {
      if (charlieHorseCasters(piece).includes(state.turn)) {
        return Object.freeze({
          ...state,
          pendingCharlieHorses: Object.freeze({ yellowCheckmateIfStuck: yellowCheckmateIfStuck() }),
        });
      }
    }
    return state;
  }

  // The automatic moves must agree across views with different private hands.
  const started = advanceCharlieHorses(state, random);
  if ((state.pendingCharlieHorses?.yellowCheckmateIfStuck || beforeYellow)
    && bothPlayersHaveKings(started.board) && !hasSurvivingTurn(started)
    && yellowCheckmateIfStuck()) {
    return Object.freeze({ ...started, pendingCharlieHorses: undefined, yellowWon: true, checkmateWinner: 'yellow' });
  }
  return started.pendingCharlieHorses ? Object.freeze({ ...started, pendingCharlieHorses: undefined }) : started;
}

function stationaryYellowBetween(before: Board, after: Board): Set<Square> {
  return new Set(before.kingSquares('yellow').filter(square => after.at(square)?.id === before.at(square)?.id));
}

function planSurvives(state: GameState, base: Plan, checkYellowSelfMate: boolean): boolean {
  for (const plan of endRotationPlans(state, base)) {
    if (resolvedPlanSurvives(state, plan, checkYellowSelfMate)) return true;
  }
  return false;
}

function resolvedPlanSurvives(state: GameState, plan: Plan, checkYellowSelfMate: boolean): boolean {
  const player = state.turn;
  const other = opponent(player);
  const track = plan.action.type === 'playCard';
  const resolved = resolve(state, plan, track, true, true);
  if (!resolved) return false;
  const {
    action: accepted, enPassantCapture, moverColor, grantPlayerEffect, spentPlayerEffects, transitions, chessdleTarget,
    graveyardSpend, darkBargainKing, ...next
  } = resolved;
  let hands = state.hands;
  let playerEffects = state.playerEffects;
  if (accepted.type === 'playCard') {
    const hand = [...state.hands[player]];
    hand.splice(hand.indexOf(accepted.card), 1);
    hands = Object.freeze({ ...hands, [player]: Object.freeze(hand) });
  }
  if (spentPlayerEffects) {
    playerEffects = Object.freeze({
      ...playerEffects, [moverColor]: Object.freeze(playerEffects[moverColor].filter(name => !spentPlayerEffects.includes(name))),
    });
  }
  if (grantPlayerEffect && !playerEffects[player].includes(grantPlayerEffect)) {
    state.rules.playerEffect(grantPlayerEffect);
    playerEffects = Object.freeze({
      ...playerEffects, [player]: Object.freeze([...playerEffects[player], grantPlayerEffect]),
    });
  }
  let { board, castling } = next;
  const effectRemovals = [...next.effectRemovals];
  if (enPassantCapture) {
    for (const name of state.playerEffects[moverColor]) {
      const changes = state.rules.playerEffect(name).afterEnPassant?.(board, moverColor, () => 0);
      if (!changes || !board.allowsLandings(changes)) continue;
      const updated = applyEffect(board, changes, name, effectRemovals);
      castling = castlingRights(board, updated, castling);
      if (track && board !== updated) transitions.push([board, updated]);
      board = updated;
    }
  }
  if (!board.kingSquares(player).length) return false;
  if (!board.kingSquares(other).length) return true;

  const pendingYellowKings = darkBargainKing
    ? [...state.pendingYellowKings, Object.freeze({ caster: player, id: darkBargainKing })] : state.pendingYellowKings;
  const finishedTurn: GameState = {
    ...state, ...next, board, castling, hands, playerEffects, pendingYellowKings,
    yellowWon: false, checkmateWinner: null, cardEscape: false,
    turn: other, ply: state.ply + 1, sequence: state.sequence + 1,
  };
  const boardBeforeYellow = board;
  const yellow = pendingYellowKings.length || board.kingSquares('yellow').length
    ? advanceYellowKings(finishedTurn, player, [], []) : undefined;
  board = yellow?.board ?? board;
  if (!board.kingSquares(player).length) return false;
  if (!board.kingSquares(other).length) return true;

  const stationaryYellow = stationaryYellowBetween(boardBeforeYellow, board);
  let settled: GameState = {
    ...finishedTurn,
    ...(yellow ? {
      board: yellow.board,
      castling: yellow.castling,
      pendingYellowKings: yellow.pendingYellowKings,
      restingYellowKings: yellow.restingYellowKings,
      effectMoves: yellow.effectMoves,
    } : {}),
    pendingPromotions: track ? promotionQueue(board, state.pendingPromotions, transitions) : state.pendingPromotions,
    graveyards: track ? updateGraveyards(state, transitions, graveyardSpend) : state.graveyards,
  };

  if (chessdleTarget) {
    const targetSquare = board.squareOf(chessdleTarget);
    if (targetSquare !== undefined) {
      const removed = board.withChanges({ [targetSquare]: null });
      if (!removed.kingSquares(player).length) return false;
      if (!removed.kingSquares(other).length) return true;
      settled = { ...settled, board: removed, castling: castlingRights(board, removed, settled.castling) };
    }
  }

  if (canOpponentEliminateAllKings(settled, player) || isExposedToYellowAfterOwnTurn(settled, player, stationaryYellow)) {
    return false;
  }
  if (checkYellowSelfMate && yellow?.acted && isInCheck(settled, player)) {
    return hasSurvivingTurn({ ...settled, turn: player, enPassant: null }, false);
  }
  return true;
}

function hasSurvivingTurn(state: GameState, checkYellowSelfMate = true): boolean {
  const player = state.turn;
  if (!state.board.kingSquares(player).length) return false;
  if (!state.board.kingSquares(opponent(player)).length) return true;
  if (needsStartRotation(state)) {
    return rotationDirections.some(direction => hasSurvivingTurn(afterStartRotation(state, direction), checkYellowSelfMate));
  }
  if (hasPendingPromotionFor(state.board, state.pendingPromotions, player)) {
    for (const promoted of expandTurnPromotions(state, promotionKinds)) {
      if (hasSurvivingTurn(promoted, checkYellowSelfMate)) return true;
    }
    return false;
  }
  if (planSurvives(state, { action: { type: 'pass' }, changes: {} }, checkYellowSelfMate)) return true;
  for (const plan of piecePlans(state)) {
    if (planSurvives(state, plan, checkYellowSelfMate)) return true;
  }
  for (const card of new Set(state.hands[player])) {
    for (const { target, choices, summon, ...plan } of state.rules.card(card).plans(state)) {
      const action: CardAction = {
        type: 'playCard', card, ...(target ? { target } : {}), ...(choices ? { choices } : {}),
        ...(summon ? { summon } : {}),
        ...(plan.controlledMove ? { move: plan.controlledMove.action } : {}),
      };
      if (planSurvives(state, { ...plan, action }, checkYellowSelfMate)) return true;
    }
  }
  return false;
}

export function applyAction(state: GameState, action: Action, random: () => number = Math.random): GameState {
  if (state.chessdle) {
    if (action?.type !== 'resolveChessdle' || typeof action.won !== 'boolean') throw new Error('Illegal action for ' + state.turn);
    const square = state.board.squareOf(state.chessdle.targetId);
    const removals: EffectRemoval[] = [];
    const board = !action.won && square !== undefined ? applyEffect(state.board, { [square]: null }, chessdleCard, removals) : state.board;
    const settled: GameState = {
      ...state, board, chessdle: null, cardEscape: false, sequence: state.sequence + 1,
      castling: castlingRights(state.board, board, state.castling),
      graveyards: updateGraveyards(state, board === state.board ? [] : [[state.board, board]]),
      pendingPromotions: promotionQueue(board, state.pendingPromotions, []),
      effectRemovals: Object.freeze(removals.map(event => Object.freeze(event))), effectMoves: Object.freeze([]), effectBursts: Object.freeze([]),
    };
    const actor = opponent(state.turn);
    const stationaryYellow = new Set(board.kingSquares('yellow'));
    const actorExposed = bothPlayersHaveKings(board)
      && (canOpponentEliminateAllKings(settled, actor) || isExposedToYellowAfterOwnTurn(settled, actor, stationaryYellow));
    const resolvedChessdle = Object.freeze({
      ...settled,
      checkmateWinner: actorExposed ? state.turn : settled.checkmateWinner,
    });
    return startTurn(resolvedChessdle, random);
  }
  if (needsStartRotation(state) && gameStatus(state).type === 'playing'
    && action?.type === 'rotateBoard' && rotationDirections.includes(action.direction)) {
    return startTurn(Object.freeze({
      ...afterStartRotation(state, action.direction),
      sequence: state.sequence + 1,
      cardEscape: false,
      effectRemovals: Object.freeze([]),
      effectMoves: Object.freeze([]),
      effectBursts: Object.freeze([]),
    }), random);
  }
  if (needsStartRotation(state) || action?.type === 'rotateBoard') throw new Error('Illegal action for ' + state.turn);
  const pending = nextPromotion(state);
  if (pending && action?.type === 'promote' && action.square === pending.square && promotionKinds.includes(action.promotion)) {
    const promoted = Object.freeze({
      ...state,
      cardEscape: false,
      board: state.board.withChanges({ [pending.square]: promotePawn({ ...pending.pawn, color: state.turn }, action.promotion) }),
      sequence: state.sequence + 1,
      pendingPromotions: Object.freeze(state.pendingPromotions.filter(id => id !== pending.pawn.id)),
      effectRemovals: Object.freeze([]),
      effectMoves: Object.freeze([]),
      effectBursts: Object.freeze([]),
    });
    return promoted.pendingCharlieHorses && !nextTurnPromotion(promoted) ? startTurn(promoted, random) : promoted;
  }
  if (!pending && action && action.type !== 'promote' && action.type !== 'resolveChessdle') {
    for (const {
      action: accepted, enPassantCapture, moverColor, grantPlayerEffect, spentPlayerEffects, transitions, chessdleTarget,
      graveyardSpend, darkBargainKing, ...next
    } of legalPlans(state, action)) {
      const actor = state.turn;
      const other = opponent(actor);
      let hands = state.hands;
      let playerEffects = state.playerEffects;
      if (accepted.type === 'playCard') {
        const hand = [...state.hands[actor]];
        hand.splice(hand.indexOf(accepted.card), 1);
        hands = Object.freeze({ ...hands, [actor]: Object.freeze(hand) });
      }
      if (spentPlayerEffects) {
        playerEffects = Object.freeze({
          ...playerEffects, [moverColor]: Object.freeze(playerEffects[moverColor].filter(name => !spentPlayerEffects.includes(name))),
        });
      }
      if (grantPlayerEffect && !playerEffects[actor].includes(grantPlayerEffect)) {
        state.rules.playerEffect(grantPlayerEffect);
        playerEffects = Object.freeze({
          ...playerEffects, [actor]: Object.freeze([...playerEffects[actor], grantPlayerEffect]),
        });
      }
      let { board, castling } = next;
      const effectRemovals = [...next.effectRemovals];
      if (enPassantCapture) {
        // Only a committed capture can trigger a player effect or consume randomness.
        for (const name of state.playerEffects[moverColor]) {
          const changes = state.rules.playerEffect(name).afterEnPassant?.(board, moverColor, random);
          if (!changes || !board.allowsLandings(changes)) continue;
          const updated = applyEffect(board, changes, name, effectRemovals);
          castling = castlingRights(board, updated, castling);
          if (board !== updated) transitions.push([board, updated]);
          board = updated;
        }
      }
      const pendingYellowKings = darkBargainKing
        ? [...state.pendingYellowKings, Object.freeze({ caster: actor, id: darkBargainKing })] : state.pendingYellowKings;
      const beforeYellowTransitions = [...transitions];
      const beforeYellow: GameState = {
        ...state, ...next, board, castling, hands, playerEffects, pendingYellowKings,
        yellowWon: false, checkmateWinner: null, cardEscape: false, chessdle: null, pendingCharlieHorses: undefined,
        pendingPromotions: promotionQueue(board, state.pendingPromotions, beforeYellowTransitions),
        graveyards: updateGraveyards(state, beforeYellowTransitions, graveyardSpend),
        turn: other, ply: state.ply + 1, sequence: state.sequence + 1,
      };
      const boardBeforeYellow = board;
      const stationaryBeforeYellow = new Set(boardBeforeYellow.kingSquares('yellow'));
      const actorExposedBeforeYellow = bothPlayersHaveKings(boardBeforeYellow)
        && (canOpponentEliminateAllKings(beforeYellow, actor)
          || isExposedToYellowAfterOwnTurn(beforeYellow, actor, stationaryBeforeYellow));

      const yellow = pendingYellowKings.length || board.kingSquares('yellow').length
        ? advanceYellowKings(beforeYellow, actor, transitions, effectRemovals) : undefined;
      board = yellow?.board ?? board;
      const pendingChessdle = chessdleTarget && !yellow?.capturedLastKing && board.squareOf(chessdleTarget) !== undefined && bothPlayersHaveKings(board)
        ? Object.freeze({ sequence: state.sequence + 1, targetId: chessdleTarget }) : null;

      let yellowWon = Boolean(yellow?.capturedLastKing) && (board.kingSquares('white').length > 0 || board.kingSquares('black').length > 0);
      let checkmateWinner: PieceColor | null = yellowWon ? 'yellow' : null;
      const settledBase: GameState = {
        ...beforeYellow,
        ...(yellow ? {
          board: yellow.board,
          castling: yellow.castling,
          pendingYellowKings: yellow.pendingYellowKings,
          restingYellowKings: yellow.restingYellowKings,
          effectMoves: yellow.effectMoves,
        } : {}),
        effectRemovals: Object.freeze(effectRemovals.map(event => Object.freeze(event))),
        chessdle: pendingChessdle,
        pendingPromotions: promotionQueue(board, state.pendingPromotions, transitions),
        graveyards: updateGraveyards(state, transitions, graveyardSpend),
      };

      if (!pendingChessdle && bothPlayersHaveKings(board)) {
        const stationaryYellow = stationaryYellowBetween(boardBeforeYellow, board);
        const actorExposedNow = canOpponentEliminateAllKings(settledBase, actor)
          || isExposedToYellowAfterOwnTurn(settledBase, actor, stationaryYellow);
        if (actorExposedNow) {
          if (actorExposedBeforeYellow || !yellow?.acted) {
            checkmateWinner = other;
          } else {
            yellowWon = true;
            checkmateWinner = 'yellow';
          }
        }
      }

      const completedTurn = Object.freeze({
        ...settledBase,
        yellowWon,
        checkmateWinner,
      });
      const started = startTurn(completedTurn, random, yellow?.acted ? beforeYellow : undefined);
      if (!pendingChessdle && yellow?.acted && !started.checkmateWinner && bothPlayersHaveKings(started.board)
        && (isInCheck(settledBase, actor) || hasDueNonRotationEffect(settledBase.scheduledEffects, settledBase.ply + 2))
        && !hasSurvivingTurn({ ...settledBase, turn: actor, enPassant: null })
        && hasSurvivingTurn({ ...beforeYellow, turn: actor, enPassant: null })
        && (started.pendingCharlieHorses || hasSurvivingTurn(started))) {
        return Object.freeze({ ...started, yellowWon: true, checkmateWinner: 'yellow', pendingCharlieHorses: undefined });
      }
      return started;
    }
  }
  throw new Error('Illegal action for ' + state.turn);
}

const statusCache = new WeakMap<GameState, GameStatus>();
const emptyHands: Hands = Object.freeze({ white: Object.freeze([]), black: Object.freeze([]) });

function computeGameStatus(state: GameState): GameStatus {
  const whiteAlive = state.board.kingSquares('white').length > 0;
  const blackAlive = state.board.kingSquares('black').length > 0;
  if (!whiteAlive && !blackAlive) return { type: 'draw', reason: 'mutualElimination' };
  if (state.yellowWon || state.checkmateWinner === 'yellow') return { type: 'checkmate', winner: 'yellow' };
  if (!whiteAlive || !blackAlive) return { type: 'checkmate', winner: whiteAlive ? 'white' : 'black' };
  if (state.checkmateWinner) return { type: 'checkmate', winner: state.checkmateWinner };
  if (!state.chessdle && !state.pendingCharlieHorses && !state.cardEscape && !hasSurvivingTurn(state)) {
    return { type: 'checkmate', winner: opponent(state.turn) };
  }
  return { type: 'playing', inCheck: isInCheck(state) };
}

export function gameStatus(state: GameState): GameStatus {
  const cached = statusCache.get(state);
  if (cached) return cached;
  const computed = computeGameStatus(state);
  statusCache.set(state, computed);
  return computed;
}

export function publicGameStatus(state: GameState): GameStatus {
  return gameStatus(Object.freeze({
    ...state,
    hands: emptyHands,
    yellowWon: false,
    checkmateWinner: state.checkmateWinner === 'yellow' ? null : state.checkmateWinner,
    cardEscape: false,
  }));
}

export function withTurnOutcome(state: GameState, outcome: 'playing' | 'yellow'): GameState {
  return outcome === 'yellow'
    ? Object.freeze({ ...state, yellowWon: true, checkmateWinner: 'yellow', cardEscape: false })
    : Object.freeze({ ...state, yellowWon: false, checkmateWinner: null, cardEscape: true });
}
