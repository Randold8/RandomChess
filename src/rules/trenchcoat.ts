import { adjacent } from './board.ts';
import type { Board } from './board.ts';
import { Pawn } from './pieces/pawn.ts';
import type { Piece } from './pieces/piece.ts';
import { King } from './pieces/standard.ts';
import type { CardDefinition } from './rules.ts';
import type { BoardChanges, Color, PieceColor, PieceEffect, Square } from './types.ts';

export const threePawnsInATrenchcoatCard = 'threePawnsInATrenchcoat';
type FoldedPawn = Readonly<{ id: string; effects: readonly PieceEffect[]; isZombie: boolean; materialValueOverride?: number }>;

export function trenchcoatPawns(piece: Piece): readonly FoldedPawn[] | undefined {
  const data = piece.effects.find(effect => effect.kind === threePawnsInATrenchcoatCard)?.data;
  return Array.isArray(data) ? data as readonly FoldedPawn[] : undefined;
}

function canJoin(piece: Piece | null, color: Color): piece is Piece<Color> {
  return piece?.color === color && piece.kind === 'pawn' && !piece.isKing && !piece.isJailed && !trenchcoatPawns(piece);
}

export const threePawnsInATrenchcoat: CardDefinition = {
  unorderedChoices: true,
  *plans({ board, turn, rules, playerEffects, sequence }, requested) {
    const view = rules.boardFor(board, turn, playerEffects);
    let id = 'trenchcoat-' + (sequence + 1);
    while (board.squareOf(id) !== undefined || board.hasMoved(id) || board.hasTakenTurn(id)) id += '-';
    for (const [target, pawn] of view.entries()) {
      if ((requested && requested.target !== target) || !canJoin(pawn, turn)) continue;
      const neighbors = new Map<Square, Piece<Color>>();
      for (const [dx, dy] of adjacent) {
        const square = view.offset(target, dx, dy);
        const donor = square ? view.at(square) : null;
        if (square && square !== target && canJoin(donor, turn)) neighbors.set(square, donor);
      }
      const donors = [...neighbors];
      for (const [index, [firstSquare, first]] of donors.entries()) {
        for (const [secondSquare, second] of donors.slice(index + 1)) {
          const pawns = [pawn, first, second].map(({ id, effects, isZombie, materialValueOverride }): FoldedPawn => ({
            id, effects, isZombie, ...(materialValueOverride !== undefined ? { materialValueOverride } : {}),
          }));
          const disguise = new King({ id, color: turn, effects: [{ kind: threePawnsInATrenchcoatCard, data: pawns }] });
          yield {
            target, choices: [firstSquare, secondSquare],
            changes: { [target]: disguise, [firstSquare]: null, [secondSquare]: null },
            mergedPawnIds: pawns.map(piece => piece.id),
          };
        }
      }
    }
  },
};

export function spillCapturedPawns(before: Board, after: Board, changes: BoardChanges, capturer: PieceColor): Board {
  for (const key of Object.keys(changes)) {
    const square = key as Square;
    const victim = before.at(square);
    if (!victim || victim.color === capturer || victim.color === 'yellow' || after.squareOf(victim.id) !== undefined) continue;
    const pawns = trenchcoatPawns(victim);
    if (!pawns) continue;
    const destinations = after.nearestEmptyTiles(square, victim.color).slice(0, pawns.length);
    const color = victim.color;
    after = after.withChanges(Object.fromEntries(destinations.map((to, index) => [to, new Pawn({ ...pawns[index], color })])));
  }
  return after;
}
