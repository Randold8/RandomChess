import { forward, squareAt, squareCoordinates } from './board.ts';
import type { Board } from './board.ts';
import { Queen } from './pieces/standard.ts';
import type { CardDefinition, ScheduledEffectRule } from './rules.ts';
import type { Color, ScheduledEffect, Square } from './types.ts';

export const timewayAidCard = 'timewayAid';
const loanTurns = 5;
type Loan = Readonly<{ queenId: string; owner: Color }>;

export const timewayAid: CardDefinition = {
  *plans({ board, turn, ply, sequence }) {
    const backRank = turn === 'white' ? 0 : 7;
    const pawnRank = backRank + forward(turn);
    let queenId = 'future-queen-' + (sequence + 1);
    while (board.squareOf(queenId) || board.hasTakenTurn(queenId) || board.hasMoved(queenId)) queenId += '-';
    const queen = new Queen({ id: queenId, color: turn });
    for (const target of board.tiles) {
      const [, rank] = squareCoordinates(target);
      if (rank !== backRank && rank !== pawnRank) continue;
      if (board.at(target) || !board.canStop(turn, target)) continue;
      yield {
        target, changes: { [target]: queen },
        schedule: [{ kind: timewayAidCard, afterPly: ply + 1 + loanTurns, data: { queenId, owner: turn } satisfies Loan }],
      };
    }
  },
};

export function timewayDeadline(effects: readonly ScheduledEffect[], queenId: string): number | undefined {
  return effects.find(effect => effect.kind === timewayAidCard && (effect.data as Loan | undefined)?.queenId === queenId)?.afterPly;
}

function paradox(board: Board, owner: Color) {
  const windows = new Map<Square, Square[]>();
  for (const [square, piece] of board.entries()) {
    if (piece.color !== owner || piece.isJailed) continue;
    const [file, rank] = squareCoordinates(square);
    for (let y = -1; y <= 1; y++) {
      for (let x = -1; x <= 1; x++) {
        const center = squareAt(file + x, rank + y);
        const window = windows.get(center);
        if (window) window.push(square);
        else windows.set(center, [square]);
      }
    }
  }
  let best: { center: Square; victims: Square[] } | undefined;
  // Board entries are ordered, so tied windows replay the same way on each client.
  for (const [center, victims] of windows) {
    if (!best || victims.length > best.victims.length
      || (victims.length === best.victims.length && board.hasTile(center) && !board.hasTile(best.center))) {
      best = { center, victims };
    }
  }
  if (!best) return {};
  const { center, victims } = best;
  const kings = board.kingSquares(owner);
  const protectedKing = kings.every(square => victims.includes(square)) ? kings[0] : undefined;
  return { blast: center, changes: Object.fromEntries(victims.filter(square => square !== protectedKing).map(square => [square, null])) };
}

export const returnFutureQueen: ScheduledEffectRule = (effect, board) => {
  if (!effect.data) return {};
  const { queenId, owner } = effect.data as Loan;
  const square = board.squareOf(queenId);
  const queen = square && board.at(square);
  if (square && queen && !queen.isJailed && queen.kind === 'queen' && queen.color === owner
    && (!queen.isKing || board.kingSquares(owner).length > 1)) {
    return { changes: { [square]: null }, returnPiece: true };
  }
  return paradox(board, owner);
};
