import {
  Board, charlieHorseCasters, Pawn, legalPieceMovesFrom, opponent, squareAt, squareCoordinates, starredRookTarget,
  threePawnsInATrenchcoatCard, throughTheLookingGlassCard, topsyTurvyEffect, vowAbstentionEffect,
} from '../src/engine.ts';
import type { GameState, Piece, Square } from '../src/engine.ts';

export const profileRadius = 3;
export const profileCenter: Square = 'd4';
const [centerFile, centerRank] = squareCoordinates(profileCenter);

// A border outside the mini board gives flying jumpers room to land past its edge.
const exampleBoard = Board.empty().withTiles([
  ...Array.from({ length: 9 }, (_, index) => squareAt(-1, index - 1)),
  ...Array.from({ length: 8 }, (_, index) => squareAt(index, -1)),
]);
const noCastling = { white: [], black: [] };

export function pieceProfile(state: GameState, from: Square, piece: Piece, label: (square: Square) => string) {
  const { board, rules, castling } = state;
  const marked = starredRookTarget(board, piece);
  const [file, rank] = squareCoordinates(from);
  const firstPawnMove = piece.kind === 'pawn' && !board.hasTakenTurn(piece.id);
  const doubleStep = firstPawnMove && legalPieceMovesFrom(state, from).some(action =>
    action.type === 'move' && Math.abs(squareCoordinates(action.to)[1] - rank) === 2);

  let example = exampleBoard.withChanges({ [profileCenter]: piece }, doubleStep ? undefined : piece.id);
  const terrain = board.terrainAt(from);
  if (terrain !== 'normal') example = example.withTerrain({ [profileCenter]: terrain });
  const context = rules.context(example, noCastling, null);
  const moves = new Set<Square>();
  const captures = new Set<Square>();
  // Yellow's autonomous moves are generated directly, just as they are in the match.
  const plans = piece.color === 'yellow' ? piece.moves(context, profileCenter) : rules.moves(context, piece, profileCenter);
  for (const { action } of plans) {
    if (action.type === 'move') moves.add(action.to);
  }

  if (marked) {
    const actualContext = rules.context(board, castling, piece.color === state.turn ? state.enPassant : null, state.playerEffects);
    const [targetFile, targetRank] = squareCoordinates(marked);
    const df = targetFile - file;
    const dr = targetRank - rank;
    if (Math.max(Math.abs(df), Math.abs(dr)) <= profileRadius && rules.attacks(actualContext, piece, from, marked)) {
      captures.add(squareAt(centerFile + df, centerRank + dr));
    }
  } else {
    const enemy = piece.capturesByLanding ? null : new Pawn({
      id: piece.id + '-example-target', color: piece.color === 'yellow' ? 'white' : opponent(piece.color),
    });
    for (let y = -profileRadius; y <= profileRadius; y++) {
      for (let x = -profileRadius; x <= profileRadius; x++) {
        if (!x && !y) continue;
        const target = squareAt(centerFile + x, centerRank + y);
        const captureContext = enemy ? rules.context(example.withChanges({ [target]: enemy }), noCastling, null) : context;
        if (rules.attacks(captureContext, piece, profileCenter, target)) captures.add(target);
      }
    }
  }

  const statuses: string[] = [];
  if (piece.kind === 'pawn') {
    if (doubleStep) statuses.push('Double-step available.');
    else if (firstPawnMove) statuses.push('Double-step blocked.');
    else statuses.push('Double-step unavailable after the first move.');
  }
  if (piece.color === 'yellow') {
    statuses.push('Independent king. Cannot be captured. Moves after every other turn of its summoner.');
    if (state.restingYellowKings.includes(piece.id)) statuses.push('Rests on its summoner’s next turn.');
  }
  else if (piece.isKing) statuses.push(piece.kind === 'king' ? 'Royal piece.' : 'Has king status and keeps its own movement.');
  if (piece.isZombie) statuses.push('Zombie. Dies after making a capture.');
  if (piece.effects.some(effect => effect.kind === threePawnsInATrenchcoatCard)) {
    statuses.push('Three Pawns in a Trenchcoat. The pawns spill out when this piece is captured.');
  }
  if (piece.isJailed) statuses.push('Jailed. Cannot move or be captured until released.');
  if (piece.effects.some(effect => effect.kind === topsyTurvyEffect)) statuses.push('Topsy Turvy.');
  if (piece.effects.some(effect => effect.kind === vowAbstentionEffect)) statuses.push('Vow of Absolution. Cannot capture or give check.');
  if (marked) statuses.push('Stars. Only captures the marked piece on ' + label(marked) + ' and takes an orthogonal step after moving.');
  const charlieCasters = charlieHorseCasters(piece);
  if (charlieCasters.length) {
    const turns = charlieCasters.map(color => color[0].toUpperCase() + color.slice(1) + '’s').join(' and ');
    statuses.push('Charlie horse! Makes a random legal move at the start of ' + turns + ' turn.');
  }
  if (piece.color !== 'yellow' && state.playerEffects[piece.color].includes(throughTheLookingGlassCard)) {
    statuses.push('Through the Looking-Glass. Wraps across the left and right edges.');
  }
  return { moves, captures, statuses, materialValue: piece.materialValue };
}
