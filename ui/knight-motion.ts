import { charlieHorseCard, squareAt, squareCoordinates } from '../src/engine.ts';
import type { Action, Board, Color, GameState, Square } from '../src/engine.ts';

const quarterTurn = Math.PI / 2;
const knightSteps = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2],
  [1, -2], [1, 2], [2, -1], [2, 1],
] as const;
export const knightMoveDuration = 560;
export const knightTurnStart = 0.55;
export const knightTurnEnd = 0.72;

type KnightAppearance = Readonly<{ birthPly?: number; heading?: number }>;
export type KnightAppearances = ReadonlyMap<string, KnightAppearance>;

export type KnightRoute = Readonly<{
  path: readonly [from: Square, corner: Square, to: Square];
  firstYaw: number;
  lastYaw: number;
  blockers?: readonly Square[];
  step?: readonly [dx: number, dr: number];
}>;

export function knightRoute(from: Square, to: Square, board?: Board): KnightRoute | undefined {
  const [file, rank] = squareCoordinates(from);
  const [targetFile, targetRank] = squareCoordinates(to);
  const rawDx = targetFile - file;
  const rawDr = targetRank - rank;
  if (Math.abs(rawDx * rawDr) === 2) {
    const horizontalFirst = Math.abs(rawDx) === 2;
    const fileYaw = rawDx > 0 ? 0 : Math.PI;
    const rankYaw = rawDr > 0 ? -quarterTurn : quarterTurn;
    const corner = horizontalFirst ? squareAt(targetFile, rank) : squareAt(file, targetRank);
    const midway = squareAt((file + squareCoordinates(corner)[0]) / 2, (rank + squareCoordinates(corner)[1]) / 2);
    return {
      path: [from, corner, to],
      firstYaw: horizontalFirst ? fileYaw : rankYaw,
      lastYaw: horizontalFirst ? rankYaw : fileYaw,
      blockers: [midway, corner],
      step: [rawDx, rawDr],
    };
  }
  if (!board?.wraps) return;
  for (const [dx, dr] of knightSteps) {
    if (board.offset(from, dx, dr) !== to) continue;
    const horizontalFirst = Math.abs(dx) === 2;
    const fileYaw = dx > 0 ? 0 : Math.PI;
    const rankYaw = dr > 0 ? -quarterTurn : quarterTurn;
    const corner = horizontalFirst ? squareAt(targetFile, rank) : squareAt(file, targetRank);
    const midway = horizontalFirst ? board.offset(from, Math.sign(dx), 0) : board.offset(from, 0, Math.sign(dr));
    return {
      path: [from, corner, to],
      firstYaw: horizontalFirst ? fileYaw : rankYaw,
      lastYaw: horizontalFirst ? rankYaw : fileYaw,
      blockers: midway ? [midway, corner] : [corner],
      step: [dx, dr],
    };
  }
}

export function knightLastYaw(board: Board, from: Square, to: Square): number | undefined {
  return knightRoute(from, to, board.withWrap())?.lastYaw;
}

export function knightYaw(color: Color, orientation: number, heading?: number): number {
  return (heading ?? (color === 'white' ? -quarterTurn : quarterTurn)) + orientation * quarterTurn;
}

export function advanceKnightMove(
  appearances: KnightAppearances, board: Board, from: Square, to: Square,
): KnightAppearances {
  const piece = board.at(from);
  const lastYaw = piece?.kind === 'knight' ? knightLastYaw(board, from, to) : undefined;
  if (!piece || lastYaw === undefined) return appearances;
  const updated = new Map(appearances);
  // Store the heading relative to the board so it follows the piece through a circus rotation.
  updated.set(piece.id, { ...updated.get(piece.id), heading: lastYaw - board.orientation * quarterTurn });
  return updated;
}

export function advanceKnightAppearances(
  appearances: KnightAppearances, previous: Board, action: Action, next: GameState,
  includeCharlieHorses = true,
): KnightAppearances {
  const afterMove = action.type === 'move' ? advanceKnightMove(appearances, previous, action.from, action.to) : appearances;
  const updated = new Map(afterMove);
  for (const [, piece] of next.board.entries()) {
    if (piece.kind !== 'knight') continue;
    const oldSquare = previous.squareOf(piece.id);
    if (!oldSquare || previous.at(oldSquare)?.kind !== 'knight') {
      updated.set(piece.id, { birthPly: next.ply });
    }
  }
  let result: KnightAppearances = updated;
  if (includeCharlieHorses) {
    for (const move of next.effectMoves) {
      if (move.effect === charlieHorseCard) result = advanceKnightMove(result, move.before, move.from, move.to);
    }
  }
  return result;
}

function smooth(value: number): number {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

export function turnToward(from: number, to: number, progress: number): number {
  const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + delta * smooth(progress);
}

export function knightMotion(progress: number, startYaw: number, route: KnightRoute) {
  const firstLeg = progress < knightTurnStart;
  const cursor = firstLeg
    ? smooth(progress / knightTurnStart)
    : 1 + smooth((progress - knightTurnEnd) / (1 - knightTurnEnd));
  const yaw = firstLeg
    ? turnToward(startYaw, route.firstYaw, progress / 0.22)
    : turnToward(route.firstYaw, route.lastYaw, (progress - knightTurnStart) / (knightTurnEnd - knightTurnStart));
  const lift = Math.min(smooth(progress / 0.28), smooth((1 - progress) / 0.25));
  return { cursor, yaw, lift };
}
