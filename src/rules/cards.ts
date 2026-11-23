import { areAdjacent, forward, opponent, orthogonals, squareAt } from './board.ts';
import { Jumper } from './pieces/jumper.ts';
import { Pawn } from './pieces/pawn.ts';
import type { PawnPattern } from './pieces/pawn.ts';
import type { Piece, PieceState } from './pieces/piece.ts';
import { King, Knight } from './pieces/standard.ts';
import { Rules } from './rules.ts';
import type { CardDefinition, CardPlan, PieceEffectRule, PlayerEffectRule } from './rules.ts';
import type { GameState } from './match.ts';
import type { BoardChanges, Color, PieceKind, Square, Terrain } from './types.ts';

export const legacyCardIds = Object.freeze([
  'onslaught', 'polymorph', 'bizarreMutation', 'draught', 'telekinesis', 'topsyTurvy',
] as const);
export const topsyTurvyEffect = 'topsyTurvy';
export const boardRotationCard = 'boardRotation';
export const raiseTileCard = 'raiseTile';
export const lowerTileCard = 'lowerTile';
export const expansionCard = 'expansion';
export const jailCard = 'jail';
export const holyHellCard = 'holyHell';
export const jailSquares: Readonly<Record<Color, Square>> = Object.freeze({ white: squareAt(9, 4), black: squareAt(-2, 3) });
export const matriarchyCard = 'matriarchy';

type PieceClass = new (state: PieceState) => Piece;

class TransformCard implements CardDefinition {
  readonly #kinds: readonly PieceKind[];
  readonly #replacement: PieceClass;
  readonly #ownOnly: boolean;

  constructor(kinds: readonly PieceKind[], replacement: PieceClass, ownOnly = false) {
    this.#kinds = kinds;
    this.#replacement = replacement;
    this.#ownOnly = ownOnly;
  }

  *plans({ board, turn }: GameState): IterableIterator<CardPlan> {
    for (const [target, piece] of board.entries()) {
      if (!this.#kinds.some(kind => kind === piece.kind) || (this.#ownOnly && piece.color !== turn)) continue;
      yield { target, changes: { [target]: new this.#replacement(piece) } };
    }
  }
}

type TargetChanges = Readonly<{ square: Square; changes: BoardChanges }>;

class OnslaughtCard implements CardDefinition {
  readonly unorderedChoices = true;

  *plans({ board, turn }: GameState): IterableIterator<CardPlan> {
    const pawns: TargetChanges[] = [];
    for (const [square, piece] of board.entries()) {
      if (piece.color !== turn || piece.kind !== 'pawn') continue;
      const destination = board.offset(square, 0, forward(turn));
      if (destination && !board.at(destination)) {
        pawns.push({ square, changes: { [square]: null, [destination]: piece } });
      }
    }
    for (const [index, first] of pawns.entries()) {
      yield { choices: [first.square], changes: first.changes };
      for (const second of pawns.slice(index + 1)) {
        if (!areAdjacent(first.square, second.square)) continue;
        yield {
          choices: [first.square, second.square],
          changes: { ...first.changes, ...second.changes },
        };
      }
    }
  }
}

class TelekinesisCard implements CardDefinition {
  *plans({ board, turn }: GameState): IterableIterator<CardPlan> {
    for (const [target, piece] of board.entries()) {
      if (piece.color === turn || piece.kind !== 'pawn') continue;
      for (const [file, rank] of orthogonals) {
        const destination = board.offset(target, file, rank);
        if (destination && !board.at(destination)) {
          yield { target, choices: [destination], changes: { [target]: null, [destination]: piece } };
        }
      }
    }
  }
}

class TopsyTurvyCard implements CardDefinition {
  *plans({ board, turn }: GameState): IterableIterator<CardPlan> {
    for (const [square, piece] of board.entries()) {
      if (piece.color !== turn || piece.kind !== 'pawn' || piece.effects.some(effect => effect.kind === topsyTurvyEffect)) {
        continue;
      }
      yield {
        choices: [square],
        changes: { [square]: piece.withEffects([...piece.effects, { kind: topsyTurvyEffect }]) },
      };
    }
  }
}

const topsyTurvyPattern: PawnPattern = { stepFiles: [-1, 1], captureFiles: [0], enPassant: false };

const topsyTurvy: PieceEffectRule = {
  moves: (_effect, context, piece, from, next) =>
    piece instanceof Pawn ? piece.movesWithPattern(context, from, topsyTurvyPattern) : next,
  attacks: (_effect, _context, piece, from, target, next) =>
    piece instanceof Pawn ? piece.attacksWithPattern(from, target, topsyTurvyPattern) : next(),
};

const boardRotation: CardDefinition = {
  *plans({ ply, scheduledEffects }) {
    if (scheduledEffects.some(effect => effect.kind === boardRotationCard)) return;
    yield {
      changes: {},
      schedule: Array.from({ length: 4 }, (_, step) => ({
        kind: boardRotationCard, afterPly: ply + step + 1,
      })),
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
  *plans({ board }) {
    for (const target of board.expansionTargets()) yield { target, changes: {}, addTiles: [target] };
  },
};

const jail: CardDefinition = {
  *plans({ board, turn }) {
    const destination = jailSquares[turn];
    if (board.at(destination)) return;
    const addTiles = board.hasTile(destination) ? undefined : [destination];
    for (const [target, piece] of board.entries()) {
      yield { target, changes: { [target]: null, [destination]: piece }, addTiles };
    }
  },
};

const holyHell: CardDefinition = {
  *plans({ playerEffects, turn }) {
    if (playerEffects[turn].includes(holyHellCard)) return;
    yield { changes: {}, grantPlayerEffect: holyHellCard };
  },
};

const holyHellEffect: PlayerEffectRule = {
  afterEnPassant(board, owner, random) {
    const kings = board.kingSquares(opponent(owner));
    if (!kings.length) return {};
    const target = kings[Math.floor(random() * kings.length)];
    return { [target]: null };
  },
};

const cards = {
  [holyHellCard]: holyHell,
  [jailCard]: jail,
  [expansionCard]: expansion,
  [raiseTileCard]: new TileElevationCard({ lowered: 'normal', normal: 'raised' }),
  [lowerTileCard]: new TileElevationCard({ raised: 'normal', normal: 'lowered' }),
  [boardRotationCard]: boardRotation,
  [matriarchyCard]: new TransformCard(['queen'], King, true),
  onslaught: new OnslaughtCard(),
  polymorph: new TransformCard(['bishop', 'rook'], Knight),
  bizarreMutation: new TransformCard(['pawn'], Jumper),
  draught: new TransformCard(['rook', 'bishop', 'knight'], Jumper),
  telekinesis: new TelekinesisCard(),
  topsyTurvy: new TopsyTurvyCard(),
  jumper: new TransformCard(['pawn'], Jumper, true),
} satisfies Record<typeof legacyCardIds[number] | 'jumper' | typeof boardRotationCard | typeof raiseTileCard | typeof lowerTileCard | typeof matriarchyCard | typeof expansionCard | typeof jailCard | typeof holyHellCard, CardDefinition>;

export const standardRules = new Rules({
  cards,
  pieceEffects: { [topsyTurvyEffect]: topsyTurvy },
  playerEffects: { [holyHellCard]: holyHellEffect },
  scheduledEffects: { [boardRotationCard]: () => ({ clockwiseQuarterTurns: 1 }) },
});
