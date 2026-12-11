import { adjacent, forward, isSquare, opponent, orthogonals, rotateSquare, squareAt, squareCoordinates } from './board.ts';
import type { Board } from './board.ts';
import { chessdleCard } from './chessdle.ts';
import { CrownedJumper, Jumper } from './pieces/jumper.ts';
import { Pawn, promotePawn } from './pieces/pawn.ts';
import { createPiece, pieceMaterialValues } from './pieces/index.ts';
import type { PawnPattern } from './pieces/pawn.ts';
import type { Piece, PieceState } from './pieces/piece.ts';
import { King, Knight, Bishop, Rook } from './pieces/standard.ts';
import { Rules } from './rules.ts';
import type { CardDefinition, CardPlan, PieceEffectRule, PlayerEffectRule, ScheduledEffectRule } from './rules.ts';
import type { GameState } from './match.ts';
import type { BoardChanges, Color, PieceContext, PieceEffect, PieceKind, PiecePlan, ScheduledEffect, Square, Terrain } from './types.ts';
import { bargainPieces, jailedEffect } from './types.ts';
import { returnFutureQueen, timewayAid, timewayAidCard } from './timeway.ts';
import { threePawnsInATrenchcoat, threePawnsInATrenchcoatCard } from './trenchcoat.ts';

export const legacyCardIds = Object.freeze([
  'onslaught', 'polymorph', 'bizarreMutation', 'draught', 'telekinesis', 'topsyTurvy',
] as const);
export const topsyTurvyEffect = 'topsyTurvy';
export const boardRotationCard = 'boardRotation';
export const raiseTileCard = 'raiseTile';
export const lowerTileCard = 'lowerTile';
export const expansionCard = 'expansion';
export const moveTheGoalpostCard = 'moveTheGoalpost';
export const jailCard = 'jail';
export const holyHellCard = 'holyHell';
export const jailSquares: Readonly<Record<Color, Square>> = Object.freeze({ white: squareAt(9, 4), black: squareAt(-2, 3) });
export const matriarchyCard = 'matriarchy';
export const princeAndPauperCard = 'princeAndPauper';
export const secretHandshakeCard = 'secretHandshake';
export const gutsAndGloryCard = 'gutsAndGlory';
export const vowOfAbsolutionCard = 'vowOfAbsolution';
export const ultimatumCard = 'ultimatum';
export const offWithTheirHeadsCard = 'offWithTheirHeads';
export const paintTheRosesCard = 'paintTheRoses';
export const actualZombiesCard = 'actualZombies';
export const graveRobberyCard = 'graveRobbery';
export const preciousSilverCard = 'preciousSilver';
export const starsCard = 'stars';
export const mindControlCard = 'mindControl';
export const darkBargainCard = 'darkBargain';
export const piggybackCard = 'piggyback';
export const ilVaticanoCard = 'ilVaticano';
export const kingMeCard = 'kingMe';
export const suddenlyBishopCard = 'suddenlyBishop';
export const throughTheLookingGlassCard = 'throughTheLookingGlass';
export const charlieHorseCard = 'charlieHorse';

type PieceClass = new (state: PieceState) => Piece;

class TransformCard implements CardDefinition {
  readonly #kinds: readonly PieceKind[];
  readonly #replacement: PieceClass;
  constructor(kinds: readonly PieceKind[], replacement: PieceClass) {
    this.#kinds = kinds;
    this.#replacement = replacement;
  }

  *plans({ board }: GameState): IterableIterator<CardPlan> {
    for (const [target, piece] of board.entries()) {
      if (piece.color === 'yellow' || !this.#kinds.some(kind => kind === piece.kind)) continue;
      yield { target, changes: { [target]: new this.#replacement({ ...piece, color: piece.color }) } };
    }
  }
}

type TargetChanges = Readonly<{ square: Square; changes: BoardChanges }>;

class OnslaughtCard implements CardDefinition {
  readonly unorderedChoices = true;

  *plans({ board, turn, rules, playerEffects }: GameState): IterableIterator<CardPlan> {
    const view = rules.boardFor(board, turn, playerEffects);
    const pawns: TargetChanges[] = [];
    for (const [square, piece] of view.entries()) {
      if (piece.color !== turn || piece.kind !== 'pawn') continue;
      const destination = view.offset(square, 0, forward(turn));
      if (destination && !view.at(destination)) {
        pawns.push({ square, changes: { [square]: null, [destination]: piece } });
      }
    }
    for (const [index, first] of pawns.entries()) {
      yield { choices: [first.square], changes: first.changes };
      for (const second of pawns.slice(index + 1)) {
        if (!view.areAdjacent(first.square, second.square)) continue;
        yield {
          choices: [first.square, second.square],
          changes: { ...first.changes, ...second.changes },
        };
      }
    }
  }
}

class TelekinesisCard implements CardDefinition {
  *plans({ board, turn, rules, playerEffects }: GameState): IterableIterator<CardPlan> {
    const view = rules.boardFor(board, turn, playerEffects);
    for (const [target, piece] of view.entries()) {
      if (piece.color === turn || piece.kind !== 'pawn') continue;
      const seen = new Set<Square>();
      for (const [file, rank] of orthogonals) {
        const destination = view.offset(target, file, rank);
        if (destination && !seen.has(destination) && !view.at(destination)) {
          seen.add(destination);
          yield { target, choices: [destination], changes: { [target]: null, [destination]: piece } };
        }
      }
    }
  }
}

class TopsyTurvyCard implements CardDefinition {
  *plans({ board }: GameState): IterableIterator<CardPlan> {
    for (const [square, piece] of board.entries()) {
      if (piece.kind !== 'pawn' || piece.effects.some(effect => effect.kind === topsyTurvyEffect)) {
        continue;
      }
      yield {
        choices: [square],
        changes: { [square]: piece.withEffects([...piece.effects, { kind: topsyTurvyEffect }]) },
      };
    }
  }
}

const actualZombies: CardDefinition = {
  unorderedChoices: true,
  *plans({ board, turn, graveyards, sequence }) {
    const limit = Math.min(graveyards[turn].pawn ?? 0, 3);
    if (limit === 0) return;
    const rank = turn === 'white' ? 1 : 6;
    const slots: Array<readonly [Square, Pawn]> = [];
    for (const square of board.tiles) {
      if (squareCoordinates(square)[1] !== rank || board.at(square) || !board.canStop(turn, square)) continue;
      let id = `zombie-${sequence + 1}-${square}`;
      while (board.squareOf(id) !== undefined || board.hasMoved(id) || board.hasTakenTurn(id)) id += '-';
      slots.push([square, new Pawn({ id, color: turn, isZombie: true })]);
    }

    function* placements(start: number, chosen: typeof slots): IterableIterator<CardPlan> {
      for (let index = start; index < slots.length; index++) {
        const next = [...chosen, slots[index]];
        yield {
          choices: next.map(([square]) => square), changes: Object.fromEntries(next),
          graveyardSpend: { color: turn, kind: 'pawn', count: next.length },
        };
        if (next.length < limit) yield* placements(index + 1, next);
      }
    }
    yield* placements(0, []);
  },
};

export function graveRobberyPiece({ graveyards, turn }: Pick<GameState, 'graveyards' | 'turn'>): PieceKind | undefined {
  const graveyard = graveyards[opponent(turn)];
  let best: PieceKind | undefined;
  // Equal values keep the first kind in the material table.
  for (const kind of Object.keys(pieceMaterialValues) as PieceKind[]) {
    if ((graveyard[kind] ?? 0) > 0 && (!best || pieceMaterialValues[kind] > pieceMaterialValues[best])) best = kind;
  }
  return best;
}

const graveRobbery: CardDefinition = {
  *plans(state) {
    const { board, turn, sequence } = state;
    const kind = graveRobberyPiece(state);
    if (!kind) return;
    const rank = turn === 'white' ? 0 : 7;
    let id = 'grave-robbery-' + (sequence + 1);
    while (board.squareOf(id) !== undefined || board.hasMoved(id) || board.hasTakenTurn(id)) id += '-';
    const zombie = createPiece(kind, { id, color: turn, isZombie: true });
    for (const target of board.tiles) {
      if (squareCoordinates(target)[1] !== rank || board.at(target) || !board.canStop(turn, target)) continue;
      yield { target, changes: { [target]: zombie }, graveyardSpend: { color: opponent(turn), kind, count: 1 } };
    }
  },
};

const preciousSilver: CardDefinition = {
  *plans({ board, turn, rules, playerEffects }) {
    const view = rules.boardFor(board, turn, playerEffects);
    for (const [source, bishop] of view.entries()) {
      if (bishop.kind !== 'bishop' || bishop.color !== turn) continue;
      const seen = new Set<Square>();
      for (const [dx, dy] of orthogonals) {
        const target = view.offset(source, dx, dy);
        const enemy = target && view.at(target);
        if (!target || seen.has(target) || enemy?.color !== opponent(turn)) continue;
        seen.add(target);
        yield { target: source, choices: [target], changes: { [source]: null, [target]: enemy.withColor(turn) } };
      }
    }
  },
};

function starsTarget(board: Board, piece: Piece, effect: PieceEffect): Square | undefined {
  return piece.kind === 'rook' && typeof effect.data === 'string' ? board.squareOf(effect.data) : undefined;
}

export function starredRookTarget(board: Board, piece: Piece): Square | undefined {
  if (piece.kind !== 'rook') return;
  const effect = piece.effects.find(effect => effect.kind === starsCard);
  return effect && starsTarget(board, piece, effect);
}

const stars: CardDefinition = {
  *plans({ board, turn }) {
    for (const [source, rook] of board.entries()) {
      if (rook.kind !== 'rook' || rook.color !== turn || starredRookTarget(board, rook)) continue;
      for (const [target, enemy] of board.entries()) {
        if (enemy.color !== opponent(turn)) continue;
        const effects = rook.effects.filter(effect => effect.kind !== starsCard);
        yield {
          target: source, choices: [target], changes: { [source]: rook.withEffects([...effects, { kind: starsCard, data: enemy.id }]) },
        };
      }
    }
  },
};

function* starsMoves({ board }: PieceContext, piece: Piece, from: Square, plans: Iterable<PiecePlan>, target: Square): IterableIterator<PiecePlan> {
  for (const plan of plans) {
    const { action } = plan;
    if (action.type !== 'move' || !board.canStop(piece.color, action.to)) continue;
    const occupant = board.at(action.to);
    if (occupant) {
      if (action.to === target && occupant.color !== piece.color) yield plan;
      continue;
    }
    let found = false;
    const seenSteps = new Set<Square>();
    for (const [dx, dy] of orthogonals) {
      const step = board.offset(action.to, dx, dy);
      if (!step || seenSteps.has(step) || !board.canLand(action.to, step) || !board.canStop(piece.color, step)) continue;
      seenSteps.add(step);
      const next = step === from ? null : board.at(step);
      if (next && (step !== target || next.color === piece.color)) continue;
      found = true;
      yield {
        ...plan, action: { ...action, step }, intermediate: plan.changes,
        changes: { ...plan.changes, [action.to]: null, [step]: plan.changes[action.to] ?? piece },
      };
    }
    if (!found) yield plan;
  }
}

const starsEffect: PieceEffectRule = {
  moves(effect, context, piece, from, next) {
    const target = starsTarget(context.board, piece, effect);
    return target ? starsMoves(context, piece, from, next, target) : next;
  },
  attacks(effect, context, piece, from, square, next) {
    const target = starsTarget(context.board, piece, effect);
    if (!target) return next();
    if (square !== target || context.board.at(target)?.color === piece.color) return false;
    if (next()) return true;
    for (const { action } of starsMoves(context, piece, from, piece.moves(context, from), target)) {
      if (action.type === 'move' && action.step === target) return true;
    }
    return false;
  },
};

const mindControl: CardDefinition = {
  *plans({ board, turn, rules, castling, enPassant, playerEffects }) {
    const context = rules.context(board, castling, enPassant, playerEffects);
    for (const [from, enemy] of board.entries()) {
      if (enemy.color !== opponent(turn)) continue;
      for (const controlledMove of rules.moves(context, enemy, from)) {
        yield { changes: controlledMove.changes, controlledMove };
      }
    }
  },
};

const topsyTurvyPattern: PawnPattern = { stepFiles: [-1, 1], captureFiles: [0], enPassant: false };

const darkBargain: CardDefinition = {
  *plans({ board, turn, sequence }) {
    const rank = turn === 'white' ? 0 : 7;
    let id = 'bargain-' + (sequence + 1);
    while ([id, id + '-king'].some(pieceId => board.squareOf(pieceId) || board.hasMoved(pieceId) || board.hasTakenTurn(pieceId))) id += '-';
    for (const target of board.tiles) {
      if (squareCoordinates(target)[1] !== rank || board.at(target) || !board.canStop(turn, target)) continue;
      for (const summon of bargainPieces) {
        const SummonedPiece = summon === 'rook' ? Rook : Bishop;
        yield {
          target, summon, changes: { [target]: new SummonedPiece({ id, color: turn }) }, darkBargainKing: id + '-king',
        };
      }
    }
  },
};

const piggyback: CardDefinition = {
  *plans({ board, turn, rules, playerEffects }) {
    const view = rules.boardFor(board, turn, playerEffects);
    for (const [target, pawn] of view.entries()) {
      if (pawn.color !== turn || pawn.kind !== 'pawn') continue;
      const seen = new Set<Square>();
      for (const [file, rank] of adjacent) {
        const donor = view.offset(target, file, rank);
        if (!donor || seen.has(donor)) continue;
        const piece = view.at(donor);
        if (piece?.color !== turn || piece.kind !== 'pawn') continue;
        seen.add(donor);
        yield { target, choices: [donor], changes: { [target]: promotePawn({ ...pawn, color: turn }, 'knight'), [donor]: null } };
      }
    }
  },
};

const topsyTurvy: PieceEffectRule = {
  moves: (_effect, context, piece, from, next) =>
    piece instanceof Pawn ? piece.movesWithPattern(context, from, topsyTurvyPattern) : next,
  attacks: (_effect, context, piece, from, target, next) =>
    piece instanceof Pawn ? piece.attacksWithPattern(context, from, target, topsyTurvyPattern) : next(),
};

const boardRotation: CardDefinition = {
  *plans({ ply, scheduledEffects, turn }) {
    if (scheduledEffects.some(effect => effect.kind === boardRotationCard)) return;
    yield {
      changes: {},
      schedule: [{ kind: boardRotationCard, afterPly: ply + 6, data: turn }],
    };
  },
};

class TileElevationCard implements CardDefinition {
  readonly #levels: Readonly<Partial<Record<Terrain, Terrain>>>;

  constructor(levels: Readonly<Partial<Record<Terrain, Terrain>>>) {
    this.#levels = levels;
  }

  *plans({ board }: GameState): IterableIterator<CardPlan> {
    for (const target of board.tiles) {
      const next = this.#levels[board.terrainAt(target)];
      if (next) yield { target, changes: {}, terrain: { [target]: next } };
    }
  }
}

const expansion: CardDefinition = {
  *plans({ board }, requested) {
    for (const { tiles, missing } of board.expansionRows()) {
      for (const target of tiles) {
        if (!requested || requested.target === target) yield { target, changes: {}, addTiles: missing };
      }
    }
  },
};

const lowerTileLevels = { raised: 'normal', normal: 'lowered', lowered: 'removed' } as const;

export function lowerTileOnce(board: Board, square: Square): Board {
  const level = lowerTileLevels[board.terrainAt(square)];
  return level === 'removed' ? board.withChanges({ [square]: null }).withoutTiles([square])
    : board.withTerrain({ [square]: level });
}

const lowerTile: CardDefinition = {
  *plans({ board }, requested) {
    const firstTargets = requested?.target ? [requested.target] : board.tiles;
    const second = requested?.choices?.[0];
    const secondTargets = isSquare(second) ? [second] : board.tiles;
    for (const target of firstTargets) {
      if (!board.hasTile(target)) continue;
      const firstLevel = lowerTileLevels[board.terrainAt(target)];
      for (const next of secondTargets) {
        if (!board.hasTile(next) || (next === target && firstLevel === 'removed')) continue;
        const nextLevel = next === target && firstLevel !== 'removed'
          ? lowerTileLevels[firstLevel] : lowerTileLevels[board.terrainAt(next)];
        const terrain: Partial<Record<Square, Terrain>> = {};
        const removeTiles: Square[] = [];
        if (next !== target) {
          if (firstLevel === 'removed') removeTiles.push(target);
          else terrain[target] = firstLevel;
        }
        if (nextLevel === 'removed') removeTiles.push(next);
        else terrain[next] = nextLevel;
        yield { target, choices: [next], changes: {}, terrain, removeTiles };
      }
    }
  },
};

const jail: CardDefinition = {
  *plans({ board, turn, ply }) {
    const destination = rotateSquare(jailSquares[turn], board.orientation);
    if (board.at(destination)) return;
    const addTiles = board.hasTile(destination) ? undefined : [destination];
    for (const [target, piece] of board.entries()) {
      if (piece.isKing || piece.color === 'yellow' || piece.isJailed) continue;
      yield {
        target, addTiles,
        changes: { [target]: null, [destination]: piece.withEffects([...piece.effects, { kind: jailedEffect }]) },
        schedule: [{
          kind: jailCard, afterPly: ply + 7,
          data: { id: piece.id, origin: rotateSquare(target, -board.orientation) },
        }],
      };
    }
  },
};

const releasePrisoner: ScheduledEffectRule = ({ data }, board) => {
  if (!data || typeof data !== 'object' || !('id' in data) || typeof data.id !== 'string'
    || !('origin' in data) || !isSquare(data.origin)) return {};
  const from = board.squareOf(data.id);
  const prisoner = from && board.at(from);
  if (!from || !prisoner || !prisoner.isJailed) return {};
  const origin = rotateSquare(data.origin, board.orientation);
  const available = (square: Square) => board.hasTile(square) && !board.at(square) && board.canStop(prisoner.color, square);
  let to = available(origin) ? origin : undefined;
  if (!to) {
    const jailTiles = new Set(Object.values(jailSquares).map(square => rotateSquare(square, board.orientation)));
    [to] = board.nearestEmptyTiles(origin, prisoner.color, square => !jailTiles.has(square));
  }
  if (!to) return { retry: true };
  return {
    releasedPrisoner: prisoner.id,
    changes: { [from]: null, [to]: prisoner.withEffects(prisoner.effects.filter(effect => effect.kind !== jailedEffect)) },
  };
};

const holyHell: CardDefinition = {
  *plans({ playerEffects, turn }) {
    if (playerEffects[turn].includes(holyHellCard)) return;
    yield { changes: {}, grantPlayerEffect: holyHellCard };
  },
};

const holyHellEffect: PlayerEffectRule = {
  afterEnPassant(board, owner, random) {
    const kings = board.kingSquares(opponent(owner)).filter(square => !board.at(square)?.isJailed);
    if (!kings.length) return {};
    const target = kings[Math.floor(random() * kings.length)];
    return { [target]: null };
  },
};

const princeAndPauper: CardDefinition = {
  *plans({ board, turn }) {
    for (const [target, pawn] of board.entries()) {
      if (pawn.color !== turn || pawn.kind !== 'pawn' || pawn.isKing) continue;
      const prince = new King({ ...pawn, color: turn });
      for (const square of board.kingSquares(turn)) {
        const king = board.at(square)!;
        yield {
          target, choices: [square],
          changes: { [target]: prince, [square]: new Pawn({ ...king, color: turn, isKing: false }) },
        };
      }
    }
  },
};

const secretHandshake: CardDefinition = {
  *plans({ playerEffects, turn }) {
    if (playerEffects[turn].includes(secretHandshakeCard)) return;
    yield { changes: {}, grantPlayerEffect: secretHandshakeCard };
  },
};

const secretHandshakeEffect: PlayerEffectRule = {
  afterCastle(board, rookSquare) {
    return { [rookSquare]: board.at(rookSquare)!.withKingStatus() };
  },
};

const gutsAndGlory: CardDefinition = {
  *plans({ board, turn }) {
    for (const [target, rook] of board.entries()) {
      if (rook.color !== turn || rook.kind !== 'rook' || rook.isKing || !board.hasCaptured(rook.id)) continue;
      yield { target, changes: { [target]: rook.withKingStatus() } };
    }
  },
};

export const vowAbstentionEffect = 'vowAbstention';
const vowOfAbsolution: CardDefinition = {
  *plans({ board, turn }) {
    for (const [target, bishop] of board.entries()) {
      if (bishop.color !== turn || bishop.kind !== 'bishop' || bishop.isKing) continue;
      const king = bishop.withKingStatus().withEffects([...bishop.effects, { kind: vowAbstentionEffect }]);
      yield { target, changes: { [target]: king } };
    }
  },
};

type UltimatumData = Readonly<{ queenId: string; source: Square; orientation: number; ray: readonly Square[] }>;

export function ultimatumRay(board: Board, source: Square, heading: Square): Square[] {
  if (!board.areAdjacent(source, heading) || !board.hasTile(heading)) return [];
  let dx = 0;
  let dy = 0;
  for (const [stepX, stepY] of adjacent) {
    if (board.offset(source, stepX, stepY) === heading) {
      dx = stepX;
      dy = stepY;
      break;
    }
  }
  if (!dx && !dy) return [];
  const ray: Square[] = [heading];
  const visited = new Set<Square>([source, heading]);
  for (let square = board.offset(heading, dx, dy); square && !visited.has(square); square = board.offset(square, dx, dy)) {
    visited.add(square);
    ray.push(square);
  }
  return ray;
}

const ultimatum: CardDefinition = {
  *plans({ board, ply, turn, rules, playerEffects }) {
    const view = rules.boardFor(board, turn, playerEffects);
    for (const [source, queen] of view.entries()) {
      if (queen.kind !== 'queen' || queen.color !== turn || queen.isJailed) continue;
      const seen = new Set<Square>();
      for (const [dx, dy] of adjacent) {
        const heading = view.offset(source, dx, dy);
        if (!heading || seen.has(heading)) continue;
        seen.add(heading);
        const ray = ultimatumRay(view, source, heading);
        const data: UltimatumData = { queenId: queen.id, source, orientation: board.orientation, ray };
        yield {
          target: source, choices: [heading], changes: {},
          schedule: [{ kind: ultimatumCard, afterPly: ply + 3, data }],
        };
      }
    }
  },
};

function activeUltimatum(effect: ScheduledEffect, board: Board) {
  if (effect.kind !== ultimatumCard || !effect.data) return;
  const data = effect.data as UltimatumData;
  const rotation = board.orientation - data.orientation;
  const source = rotateSquare(data.source, rotation);
  const queen = board.at(source);
  if (queen?.id !== data.queenId || queen.kind !== 'queen') return;
  return { source, queen, ray: data.ray.map(square => rotateSquare(square, rotation)) };
}

export function ultimatumSquares(board: Board, effects: readonly ScheduledEffect[]): ReadonlySet<Square> {
  const squares = new Set<Square>();
  for (const effect of effects) {
    const line = activeUltimatum(effect, board);
    if (line) for (const square of line.ray) squares.add(square);
  }
  return squares;
}

export function ultimatumStrikeRay(
  board: Board, effects: readonly ScheduledEffect[], from: Square, to: Square,
): readonly Square[] | undefined {
  for (const effect of effects) {
    const line = activeUltimatum(effect, board);
    if (!line || line.source !== from) continue;
    const index = line.ray.indexOf(to);
    if (index >= 0) return [from, ...line.ray.slice(0, index + 1)];
  }
}

const ultimatumStrike: ScheduledEffectRule = (effect, board, movesFrom) => {
  const line = activeUltimatum(effect, board);
  if (!line) return {};
  const target = line.ray.find(square => board.at(square));
  if (!target || board.at(target)?.color === line.queen.color) return {};
  for (const plan of movesFrom(line.source)) {
    if (plan.action.type === 'move' && plan.action.to === target && board.capturesOpponent(plan.changes, line.queen.color)) {
      return { move: { from: line.source, to: target }, changes: plan.changes };
    }
  }
  return {};
};

const offWithTheirHeads: CardDefinition = {
  *plans({ board, turn, rules, castling, enPassant, playerEffects }: GameState): IterableIterator<CardPlan> {
    const queens: Square[] = [];
    for (const [square, piece] of board.entries()) {
      if (piece.color === turn && piece.kind === 'queen') queens.push(square);
    }
    if (!queens.length) return;

    const context = rules.context(board, castling, enPassant, playerEffects);
    for (const [target, piece] of board.entries()) {
      if (piece.color === turn || piece.isKing) continue;
      if (queens.some(queen => rules.attacks(context, piece, target, queen))) {
        yield { target, changes: { [target]: null } };
      }
    }
  },
};

export function paintedRoseSquares(board: Board): ReadonlySet<Square> {
  return new Set(board.landingRestrictions.flatMap(mark => mark.kind === paintTheRosesCard ? mark.tiles : []));
}

const paintTheRoses: CardDefinition = {
  unorderedChoices: true,
  *plans({ board, turn, rules, playerEffects }) {
    const view = rules.boardFor(board, turn, playerEffects);
    for (const [source, queen] of view.entries()) {
      if (queen.kind !== 'queen' || queen.color !== turn || queen.isJailed) continue;
      const neighbors = [...new Set(adjacent.flatMap(([dx, dy]) => {
        const square = view.offset(source, dx, dy);
        return square ? [square] : [];
      }))];
      const plan = (tiles: readonly Square[]): CardPlan => ({
        target: source, choices: tiles, changes: {},
        landingRestriction: { kind: paintTheRosesCard, source, tiles, blocked: opponent(turn) },
      });
      for (const [index, tile] of neighbors.entries()) {
        yield plan([tile]);
        for (const second of neighbors.slice(index + 1)) yield plan([tile, second]);
      }
    }
  },
};

function* ilVaticanoPaths(view: Board, source: Square, first: Piece) {
  if (first.color === 'yellow' || first.kind !== 'bishop' || view.terrainAt(source) === 'lowered'
    || first.effects.some(effect => effect.kind === vowAbstentionEffect)) return;
  const enemy = opponent(first.color);
  const seen = new Set<Square>();
  for (const [dx, dy] of orthogonals) {
    const mid1 = view.offset(source, dx, dy);
    const mid2 = mid1 && view.offset(mid1, dx, dy);
    const destination = mid2 && view.offset(mid2, dx, dy);
    if (!mid1 || !mid2 || !destination || destination === source || seen.has(destination)) continue;
    const second = view.at(destination);
    if (second?.color !== first.color || second.kind !== 'bishop' || view.terrainAt(destination) === 'lowered'
      || second.effects.some(effect => effect.kind === vowAbstentionEffect)) continue;
    const victim1 = view.at(mid1);
    const victim2 = view.at(mid2);
    if (victim1?.color !== enemy || victim1.isKing || victim2?.color !== enemy || victim2.isKing) continue;
    if ([mid1, mid2, destination].some(tile => view.blocksTravel(source, tile))
      || [mid2, mid1, source].some(tile => view.blocksTravel(destination, tile))) continue;
    seen.add(destination);
    yield { path: [source, mid1, mid2, destination] as const, second };
  }
}

export function ilVaticanoPath(view: Board, source: Square, destination: Square): readonly Square[] | undefined {
  const first = view.at(source);
  if (!first) return;
  for (const { path } of ilVaticanoPaths(view, source, first)) {
    if (path[3] === destination) return path;
  }
}

const ilVaticano: CardDefinition = {
  *plans({ board, turn, rules, playerEffects }) {
    const view = rules.boardFor(board, turn, playerEffects);
    for (const [source, first] of view.entries()) {
      if (first.color !== turn) continue;
      for (const { path: [, mid1, mid2, destination], second } of ilVaticanoPaths(view, source, first)) {
        yield {
          target: source, choices: [destination],
          changes: { [source]: second, [destination]: first, [mid1]: null, [mid2]: null },
          captureParticipants: [source, destination],
        };
      }
    }
  },
};

const kingMe: CardDefinition = {
  *plans({ board, turn }) {
    for (const [target, piece] of board.entries()) {
      if (piece.color !== turn || piece.isKing || (piece.kind !== 'jumper' && piece.kind !== 'crownedJumper')) continue;
      const royalJumper = piece.kind === 'crownedJumper'
        ? piece.withKingStatus()
        : new CrownedJumper({ ...piece, color: turn, isKing: true });
      yield { target, changes: { [target]: royalJumper } };
    }
  },
};

const suddenlyBishop: CardDefinition = {
  *plans({ board, turn, rules, castling, enPassant, playerEffects, sequence }) {
    const context = rules.context(board, castling, enPassant, playerEffects);
    const view = rules.boardFor(board, turn, playerEffects);
    const enemy = opponent(turn);
    let id = `suddenly-bishop-${sequence + 1}`;
    while (board.squareOf(id) !== undefined || board.hasMoved(id) || board.hasTakenTurn(id)) id += '-';
    const summoned = new Bishop({ id, color: turn });
    for (const [target, pawn] of view.entries()) {
      if (pawn.color !== turn || pawn.kind !== 'pawn') continue;
      if (!rules.isSquareAttacked(context, target, enemy) && !rules.isSquareAttacked(context, target, 'yellow')) continue;
      const seen = new Set<Square>();
      for (const [dx, dy] of adjacent) {
        const destination = view.offset(target, dx, dy);
        if (!destination || seen.has(destination) || view.at(destination) || !view.canStop(turn, destination)) continue;
        seen.add(destination);
        yield { target, choices: [destination], changes: { [destination]: summoned } };
      }
    }
  },
};

const throughTheLookingGlass: CardDefinition = {
  *plans({ playerEffects, turn }) {
    if (playerEffects[turn].includes(throughTheLookingGlassCard)) return;
    yield { changes: {}, grantPlayerEffect: throughTheLookingGlassCard };
  },
};

export function charlieHorseCasters(piece: Piece): Color[] {
  if (piece.kind !== 'knight') return [];
  const casters: Color[] = [];
  for (const effect of piece.effects) {
    if (effect.kind === charlieHorseCard && (effect.data === 'white' || effect.data === 'black') && !casters.includes(effect.data)) {
      casters.push(effect.data);
    }
  }
  return casters;
}

const charlieHorse: CardDefinition = {
  *plans({ board, turn }) {
    for (const [target, piece] of board.entries()) {
      if (piece.kind !== 'knight' || piece.color === 'yellow' || charlieHorseCasters(piece).includes(turn)) continue;
      yield {
        target,
        changes: { [target]: piece.withEffects([...piece.effects, { kind: charlieHorseCard, data: turn }]) },
      };
    }
  },
};

const cards = {
  [actualZombiesCard]: actualZombies,
  [graveRobberyCard]: graveRobbery,
  [threePawnsInATrenchcoatCard]: threePawnsInATrenchcoat,
  [preciousSilverCard]: preciousSilver,
  [starsCard]: stars,
  [mindControlCard]: mindControl,
  [darkBargainCard]: darkBargain,
  [piggybackCard]: piggyback,
  [timewayAidCard]: timewayAid,
  [chessdleCard]: {
    *plans({ board, turn }: GameState) {
      for (const [target, piece] of board.entries()) {
        if (piece.color === opponent(turn) && !piece.isJailed) yield { target, changes: {}, chessdleTarget: piece.id };
      }
    },
  },
  [holyHellCard]: holyHell,
  [jailCard]: jail,
  [expansionCard]: expansion,
  [moveTheGoalpostCard]: { *plans() { yield { changes: {}, extendPromotionLine: true }; } },
  [raiseTileCard]: new TileElevationCard({ lowered: 'normal', normal: 'raised' }),
  [lowerTileCard]: lowerTile,
  [boardRotationCard]: boardRotation,
  [matriarchyCard]: {
    *plans({ board, turn }: GameState) {
      for (const [target, piece] of board.entries()) {
        if (piece.color === turn && piece.kind === 'queen' && !piece.isKing && !piece.isJailed) {
          yield { target, changes: { [target]: piece.withKingStatus() } };
        }
      }
    },
  },
  [princeAndPauperCard]: princeAndPauper,
  [secretHandshakeCard]: secretHandshake,
  [gutsAndGloryCard]: gutsAndGlory,
  [vowOfAbsolutionCard]: vowOfAbsolution,
  [ultimatumCard]: ultimatum,
  [offWithTheirHeadsCard]: offWithTheirHeads,
  [paintTheRosesCard]: paintTheRoses,
  [ilVaticanoCard]: ilVaticano,
  [kingMeCard]: kingMe,
  [suddenlyBishopCard]: suddenlyBishop,
  [throughTheLookingGlassCard]: throughTheLookingGlass,
  [charlieHorseCard]: charlieHorse,
  onslaught: new OnslaughtCard(),
  polymorph: new TransformCard(['bishop', 'rook'], Knight),
  bizarreMutation: new TransformCard(['pawn'], Jumper),
  draught: new TransformCard(['rook', 'bishop', 'knight'], Jumper),
  telekinesis: new TelekinesisCard(),
  topsyTurvy: new TopsyTurvyCard(),
} satisfies Record<string, CardDefinition>;

export const standardRules = new Rules({
  cards,
  pieceEffects: {
    [threePawnsInATrenchcoatCard]: {},
    [topsyTurvyEffect]: topsyTurvy,
    [vowAbstentionEffect]: { preventsCapture: true },
    [starsCard]: starsEffect,
    [charlieHorseCard]: {},
  },
  playerEffects: {
    [holyHellCard]: holyHellEffect,
    [secretHandshakeCard]: secretHandshakeEffect,
    [throughTheLookingGlassCard]: { wrapsBoard: true },
  },
  scheduledEffects: {
    [timewayAidCard]: returnFutureQueen,
    [boardRotationCard]: (_effect, board) => ({ clockwiseQuarterTurns: -board.orientation }),
    [jailCard]: releasePrisoner,
    [ultimatumCard]: ultimatumStrike,
  },
});
